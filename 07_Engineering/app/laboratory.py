"""Local experiment jobs are independent of the Blender process and its WebSocket."""
import asyncio
import csv
import hashlib
import json
import math
import shutil
import subprocess
import traceback
from datetime import datetime
from pathlib import Path
from time import perf_counter
from aiohttp import web
from optimize import constraints, geometry, search

BASE = Path(__file__).resolve().parents[1]
SRC = BASE.parent / '03_Web/Source'
SOLVER = BASE.parent / '04_Simulation/solver.mjs'
OUT = BASE / 'experiments'
FILES = [SRC / (name+'.mjs') for name in ('pack','runs','control','sim','motor-map','mg2-data','cycle-data','cycles')]
FILES += [SOLVER, Path(__file__), BASE / 'app/optimize.py']


def encode(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False, separators=(',', ':'))


def validate_request(req, validate):
    if not isinstance(req, dict) or req.get('kind') not in ('control','cell','winter','optimize','verify'):
        raise ValueError('未知实验')
    validate(req.get('p'))
    geometry(req['p'])
    if req.get('key') not in ('WLTC','CLTC','CSV'):
        raise ValueError('未提供有效工况')
    if req['key'] == 'CSV' and (not isinstance(req.get('csv'), str) or not req['csv'].strip()):
        raise ValueError('请选择非空时间车速文件')
    o = req.get('options')
    if not isinstance(o, dict):
        raise ValueError('缺少实验参数')
    def bounded(data, name, lo, hi, integer=False):
        x = data.get(name)
        if type(x) not in ((int,) if integer else (int, float)) or not lo <= x <= hi:
            raise ValueError(f'{name} 须在 {lo} 至 {hi} 范围内'+('且为整数' if integer else ''))
    bounded(o, 'order', 0, 2, True)
    bounded(o, 'soh', 60, 100)
    bounded(o, 'grid', 2, 40, True)
    bounded(o, 'rate', 1, 2000)
    bounded(o, 'penalty', 0, 50)
    bounded(o, 'horizon', 1, 30, True)
    bounded(o, 'cabin', 16, 26)
    bounded(o, 'warm', 1, 60, True)
    bounded(o, 'heater', 0, 8)
    bounded(o, 'reserve', 1, 50)
    if o.get('step') not in (.025,.05,.1,.2) or type(o.get('repeat')) is not bool:
        raise ValueError('积分步长或循环开关无效')
    if o['repeat'] and req['kind'] != 'winter':
        raise ValueError('完整循环续航仅限低温对照')
    if req['kind'] in ('optimize','verify','winter') and o['reserve'] >= req['p']['soc']:
        raise ValueError('截止 SOC 必须低于初始 SOC')
    if req['kind'] in ('optimize','verify'):
        a = req.get('search')
        if not isinstance(a, dict):
            raise ValueError('缺少搜索设置')
        bounded(a, 'size', 4, 40, True)
        bounded(a, 'generations', 2, 30, True)
        bounded(a, 'accel', 2, 20)
        bounded(a, 'temperature', 1, 65)
        bounded(a, 'mass', 1500, 3000)
        seeds = a.get('seeds')
        if not (isinstance(seeds, list) and 2 <= len(seeds) <= 5 and
                all(type(x) is int and 0 <= x <= 2147483647 for x in seeds) and len(set(seeds)) == len(seeds)):
            raise ValueError('请输入 2–5 个不同的非负 32 位有符号整数种子')


def audit(row):
    checks = {
        '电驱': ('netKWh', ['wheel', 'gearLoss', 'loss', 'aux']),
        '电池': ('source', ['netKWh', 'heat', 'polar']),
        '电池传热': ('thermalIn', ['thermalStored', 'thermalOut']),
        '产热': ('thermalIn', ['heat', 'heater']),
        '驻车': ('netKWh', ['parkedKWh', 'driveKWh'])
    }
    residual = {}
    for k, (lhs, rhs) in checks.items():
        r = row[lhs] - math.fsum(row[x] for x in rhs)
        if not math.isfinite(r) or abs(r) > 1e-8:
            raise ArithmeticError(f'{row.get("id", "候选")} {k}能量不平衡 {r} kWh')
        residual[k] = r
    return residual


def archive(record):
    OUT.mkdir(exist_ok=True)
    stem = OUT / record['id']
    data = record['result']
    stem.with_suffix('.json').write_text(encode(record), 'utf8')
    rows = data['rows']
    with stem.with_suffix('.csv').open('w', newline='', encoding='utf-8-sig') as out:
        writer = csv.DictWriter(out, fieldnames=rows[0])
        writer.writeheader()
        for row in rows:
            writer.writerow({k:encode(v) if isinstance(v, (dict, list)) else v for k, v in row.items()})


async def compute(req, progress):
    exe = shutil.which('node.exe')
    if not exe:
        raise FileNotFoundError('未找到项目所用的 Node.js，无法启动仿真')
    with (BASE / 'runtime/solver.log').open('ab') as err:
        worker = await asyncio.create_subprocess_exec(exe, str(SOLVER), stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE, stderr=err, limit=128*1024*1024, creationflags=subprocess.CREATE_NO_WINDOW)
    async def send(packet):
        worker.stdin.write((encode(packet)+'\n').encode())
        await worker.stdin.drain()
        while True:
            line = await worker.stdout.readline()
            if not line:
                raise RuntimeError('仿真进程提前退出，请查看 runtime/solver.log')
            response = json.loads(line)
            if 'error' in response:
                print(response['details'], flush=True)
                raise ValueError(response['error'])
            if 'result' in response:
                return response['result']
            progress(**response['progress'])

    async def evaluate(design):
        metrics = await send(dict(op='evaluate', design=design))
        metrics['checkKWh'] = audit(metrics)
        return metrics
    try:
        kind = req['kind']
        initial = req | {'kind':'optimize'} if kind == 'verify' else req
        data = await send(dict(op='init', request=initial))
        if kind == 'optimize':
            data = await search(req, evaluate, progress)
        elif kind == 'verify':
            row = await evaluate({})
            data = dict(rows=[dict(id='verified', geometry=geometry(req['p']), **row, **constraints(row, req['search']))])
            progress('独立复算', 1, 1)
        else:
            for row in data['rows']:
                row['checkKWh'] = audit(row)
            if 'gridCheck' in data:
                data['gridCheck']['checkKWh'] = audit(data['gridCheck'])
        worker.stdin.close()
        code = await worker.wait()
        if code:
            raise RuntimeError(f'计算进程退出码 {code}，请查看 runtime/solver.log')
        return data
    finally:
        if worker.returncode is None:
            worker.terminate()
            await worker.wait()


class Laboratory:
    def __init__(self, token, validate):
        self.token = token
        self.validate = validate
        self.task = self.state = self.result = None

    def authorize(self, request):
        if request.headers.get('X-EV-Session') != self.token:
            raise web.HTTPForbidden()

    def busy(self):
        return self.task is not None and not self.task.done()

    async def submit(self, request):
        self.authorize(request)
        try:
            req = await request.json()
            validate_request(req, self.validate)
            raw = encode(req)
        except (ValueError, TypeError) as error:
            return web.json_response({'error':str(error)}, status=400)
        if self.busy():
            return web.json_response({'error':'本机有一项实验正在运行，请等待完成或先取消。'}, status=409)
        stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')
        self.state = dict(id=stamp+'_'+req['kind'], kind=req['kind'], state='running', label='初始化', done=0, total=0)
        self.result = None
        self.task = asyncio.create_task(self.run(req, raw))
        return web.json_response(self.state)

    def progress(self, label, done, total):
        self.state.update(label=label, done=done, total=total)

    async def run(self, req, raw):
        start = perf_counter()
        try:
            hashes = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in FILES}
            data = await compute(req, self.progress)
            record = dict(id=self.state['id'], request=req, result=data, seconds=perf_counter()-start,
                          hashes=hashes, inputSHA256=hashlib.sha256(raw.encode()).hexdigest())
            self.state.update(state='saving', label='保存与复核')
            await asyncio.to_thread(archive, record)
            self.result = record
            self.state.update(state='done', seconds=record['seconds'])
        except asyncio.CancelledError:
            self.state.update(state='cancelled')
            raise
        except Exception as error:
            traceback.print_exc()
            self.state.update(state='error', error=str(error))

    async def status(self, request):
        self.authorize(request)
        if self.state is None:
            return web.json_response(dict(state='idle'))
        if request.query.get('id') and request.query['id'] != self.state['id']:
            stamp = request.query['id']
            if all(c in '0123456789_abcdefghijklmnopqrstuvwxyz' for c in stamp) and len(stamp) < 50:
                path = OUT / (stamp+'.json')
                if path.is_file():
                    return web.json_response(dict(id=stamp, state='done', report=json.loads(path.read_text('utf8'))), dumps=encode)
            return web.json_response({'error':'任务编号不匹配，请检查本机 experiments 记录。'}, status=404)
        return web.json_response(self.state | ({'report':self.result} if self.result and request.query.get('id') else {}), dumps=encode)

    async def cancel(self, request):
        self.authorize(request)
        if self.busy() and self.state['state']=='running' and request.match_info['id'] == self.state['id']:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            self.state.update(state='cancelled')
            return web.json_response(self.state)
        return web.json_response({'error':'该任务已结束或编号不匹配。'}, status=409)
