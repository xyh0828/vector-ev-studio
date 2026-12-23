"""EV Live. One local web endpoint and a serialized MCP session for a dedicated Blender."""
import sys,os,pathlib,json,shutil,subprocess,socket,traceback,tomllib,secrets,re,asyncio
from datetime import datetime,timedelta
from importlib.metadata import distribution
BASE=pathlib.Path(__file__).resolve().parents[1]
RUN=BASE/'runtime'
WORK=BASE/'work'
APP=BASE/'app'
OUT=BASE/'renders'
LIVE=BASE/'projects/EV_Live.blend'
STOCK=BASE.parent/'01_Blender/EV_Complete.blend'
HOST='127.0.0.1'
TOKEN=secrets.token_urlsafe(30)
for folder in (RUN,WORK,OUT,LIVE.parent):folder.mkdir(exist_ok=True)
os.environ.update(TMP=str(WORK),TEMP=str(WORK),PYTHONUTF8='1',NODE_COMPILE_CACHE=str(WORK/'nodecache'))
if sys.stdout is None:
    sys.stdout=sys.stderr=open(RUN/'server.log','a',encoding='utf8',buffering=1)
    sys.stdin=open(os.devnull)
config=tomllib.loads((BASE.parent/'ev.local.toml').read_text('utf-8-sig'))
BLENDER=pathlib.Path(config['blender'])
PORT=config['port']
if type(PORT) is not int or not 1<=PORT<=65535:raise ValueError('ev.local.toml 的 port 应为 1 到 65535 间的整数')
URL=f'http://{HOST}:{PORT}'
from aiohttp import web
from streams import Streams
from laboratory import Laboratory
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client

streams=Streams()
peers=set()
lock=asyncio.Lock()
session=None
proc=None
mode='idle'
notice='本地科研计算可用，按需启动 Blender'
engine_task=None
stop=asyncio.Event()
job=None
mcp_port=9877
render_task=None
bounds={'wheelbase':(2.89,3.01),'radius':(.33,.36),'trackF':(1.59,1.65),'trackR':(1.60,1.66),
        'clearance':(.12,.17),'front':(105,185),'rear':(165,260),'steering':(-540,540),'open':(0,1),
        'target':(0,200),'grade':(-20,20),'load':(0,500),'throttle':(0,100),'brake':(0,100),
        'ambient':(-20,50),'soc':(0,100),'split':(0,100),'regen':(0,100),'fan':(0,100),'flow':(0,30),
        'charge':(0,250),'capacity':(46,110)}
choices={'modules':[8,10,12],'layout':['single','dual'],'ratio':[7.8,9,10.5],'mode':['speed','drive','charge']}
def validate(p):
    if not isinstance(p,dict) or p.keys()!=set(bounds)|set(choices)|{'pump'}:raise ValueError('缺少或多出设计参数')
    for k,(lo,hi) in bounds.items():
        if type(p[k]) not in (int,float) or not lo<=p[k]<=hi:raise ValueError(f'{k} 不在允许范围内')
    for k,allowed in choices.items():
        if p[k] not in allowed:raise ValueError(f'{k} 配置无效')
    if type(p['pump']) is not bool:raise ValueError('水泵开关无效')
    if not (round(70*p['modules']/12,3)<=round(p['capacity'],3)<=round(110*p['modules']/12,3)):raise ValueError('电池容量与模组数不匹配')
lab=Laboratory(TOKEN,validate)
def open_page(existing=False):
    url=URL+('#research' if '--research' in sys.argv else '#connect' if existing else '#engine')
    chrome=pathlib.Path(os.environ['ProgramFiles'])/'Google/Chrome/Application/chrome.exe'
    if chrome.exists():subprocess.Popen([str(chrome),'--new-window',url])
    else:os.startfile(url)
def log(*a):print(datetime.now().isoformat(timespec='seconds'),*a,flush=True)
def status():return {'type':'link','status':mode,'message':notice,'port':mcp_port,'pid':proc.pid if proc else None,'job':job}
async def tell(message):
    for ws in list(peers):
        try:await ws.send_json(message)
        except (ConnectionError,RuntimeError):peers.discard(ws)
async def setmode(m,text):
    global mode,notice
    mode=m;notice=text;log(m,text)
    await tell(status())
async def execute(code):
    result=await session.call_tool('execute_blender_code',{'code':code+"\nprint('EV_COMMAND_DONE')"},read_timeout_seconds=timedelta(seconds=90))
    result_text=result.content[0].text
    if result.isError or 'EV_COMMAND_DONE' not in result_text:
        log('MCP Error',result_text)
        raise RuntimeError(result_text[-650:])
    return result_text
async def dispatch(req):
    # Fixed entry point. Browser text never becomes an executable program.
    payload=json.dumps(req,allow_nan=False,separators=(',',':'))
    await execute(f'import json, ev_live\nev_live.command(json.loads({payload!r}))')
async def events():
    for f in sorted(RUN.glob('event-*.json')):
        data=json.loads(f.read_text('utf8'))
        await tell(data)
        f.unlink()
async def render(op,snap,target,camera):
    global job
    child=None
    try:
        env=dict(os.environ,PYTHONUNBUFFERED='1',EV_RENDER_DEVICE=config['render_device'])
        if op=='movie':
            import imageio_ffmpeg
            env['EV_FFMPEG']=imageio_ffmpeg.get_ffmpeg_exe()
        child=await asyncio.create_subprocess_exec(str(BLENDER),'--background','--factory-startup','--disable-autoexec',str(snap),'--python-exit-code','1','--python',str(BASE/'blender/render_job.py'),'--','camera' if camera else op,str(target),
            cwd=BASE,env=env,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
        with (RUN/(target.stem+'.log')).open('wb') as out:
            async for line in child.stdout:
                out.write(line);out.flush()
                m=re.search(rb'EV_PROGRESS (\d+) (\d+)',line)
                if m:
                    job.update(done=int(m[1]),total=int(m[2]))
                    await tell(job)
        code=await child.wait()
        if code or not target.is_file() or not target.stat().st_size:
            raise RuntimeError(f'渲染未完成，退出码 {code}。请检查 runtime/{target.stem}.log')
        job.update(status='done',done=job['total'],href='/renders/'+target.name,bytes=target.stat().st_size)
        log('RENDERED',job)
    except Exception as e:
        traceback.print_exc()
        job.update(status='failed',message=str(e))
    finally:await tell(job)
async def handle(ws,request):
    global job,render_task
    op=request.get('op')
    if op=='connect':
        start_engine()
        return
    if op=='shutdown':
        if lab.busy() or (engine_task and not engine_task.done()) or (render_task and not render_task.done()):
            raise RuntimeError('请等待任务结束并关闭 Blender 后再退出本地服务')
        stop.set()
        return
    if mode!='ready':raise RuntimeError(notice)
    if op not in ('push','pull','save','variant','still','movie'):raise ValueError('命令未授权')
    packet={'op':op,'rev':request.get('rev')}
    if op!='pull' and type(packet['rev']) is not int:raise ValueError('缺少模型版本')
    if op=='push':
        validate(request.get('values'))
        packet['values']=request['values']
    stamp=datetime.now().strftime('%Y%m%d_%H%M%S_%f')
    if op in ('still','movie'):
        if render_task and not render_task.done():raise RuntimeError('请等待当前渲染结束')
        path=RUN/('render_'+stamp+'.blend')
        path_out=OUT/('EV_'+stamp+('.mp4' if op=='movie' else '.png'))
        packet['file']=str(path)
    elif op in ('save','variant'):
        path=LIVE if op=='save' else BASE/'projects'/('EV_'+stamp+'.blend')
        packet['file']=str(path)
    await dispatch(packet)
    await events()
    if op in ('still','movie'):
        job=dict(type='job',op=op,status='running',done=0,total=96 if op=='movie' else 1,file=path_out.name)
        render_task=asyncio.create_task(render(op,path,path_out,op=='still' and streams.owners.get('camera') is ws))
        await tell(job)
    if op in ('save','variant'):
        await tell(dict(type='saved',op=op,file=str(path)))
    await ws.send_json(dict(type='ack',op=op))
async def socket_page(request):
    if request.headers.get('Origin')!=URL or request.query.get('k')!=TOKEN:raise web.HTTPForbidden()
    ws=web.WebSocketResponse(heartbeat=25,max_msg_size=16384)
    await ws.prepare(request);peers.add(ws)
    try:
        await ws.send_json(status())
        async for msg in ws:
            if msg.type!=web.WSMsgType.TEXT:break
            try:
                data=json.loads(msg.data)
                if not isinstance(data,dict):raise ValueError('消息格式错误')
                if data.get('op')=='stream':
                    try:streams.send(ws,data)
                    except (KeyError,ValueError,RuntimeError) as exc:
                        await ws.send_json(dict(type='stream',channel=data.get('channel'),error=str(exc)))
                else:
                    async with lock:await handle(ws,data)
            except Exception as e:
                log('request failed',e)
                await ws.send_json(dict(type='error',message=str(e)))
    finally:
        streams.release(ws)
        peers.discard(ws)
    return ws
async def index(request):
    html=(APP/'index.html').read_text('utf8').replace('EV_SESSION_TOKEN',TOKEN).replace('EV_WS_PORT',str(PORT))
    return web.Response(text=html,content_type='text/html',headers={'Cache-Control':'no-store','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'})
async def media(request):
    name=request.match_info['name']
    if not re.fullmatch(r'EV_\d{8}_\d{6}_\d{6}\.(png|mp4)',name) or not (OUT/name).is_file():raise web.HTTPNotFound()
    return web.FileResponse(OUT/name)
@web.middleware
async def local(request,handler):
    if request.host!=f'{HOST}:{PORT}':raise web.HTTPForbidden()
    return await handler(request)
async def engine(port):
    global mcp_port,proc,session
    if not BLENDER.is_file():
        raise FileNotFoundError('请在 ev.local.toml 中设置正确的 blender.exe 路径并重启本地服务。当前路径 '+str(BLENDER))
    if not LIVE.exists():shutil.copy2(STOCK,LIVE)
    for f in RUN.glob('event-*.json'):f.unlink()
    flag=RUN/'mcp_ready'
    flag.unlink(missing_ok=True)
    with socket.socket() as sock:
        if sock.connect_ex((HOST,mcp_port))==0:raise RuntimeError(f'工程专用端口 {mcp_port} 已占用，请关闭上次的工程窗口')
    addon=distribution('mcp-for-blender').locate_file('blender_mcp/bundled/addon.py')
    if not addon.is_file():raise FileNotFoundError(addon)
    env=dict(os.environ,EV_MCP_PORT=str(mcp_port),EV_STREAM_PORT=str(port),EV_STREAM_KEY=streams.secret,
             EV_MCP_ADDON=str(addon),BLENDERMCP_NO_UPDATE_CHECK='1')
    with (RUN/'blender.log').open('wb') as out:
        proc=subprocess.Popen([str(BLENDER),'--factory-startup','--disable-autoexec',str(LIVE),'--python-exit-code','1','--python',str(BASE/'blender/bootstrap.py')],cwd=BASE,env=env,stdout=out,stderr=subprocess.STDOUT)
    for i in range(300):
        if flag.exists() and flag.read_text('ascii')==str(proc.pid):break
        if proc.poll() is not None:raise RuntimeError('Blender 启动失败，请查看 runtime/blender.log')
        await asyncio.sleep(.2)
    else:raise TimeoutError('Blender MCP 启动超时')
    await setmode('starting','正在核对工程与 Blender 连接')
    params=StdioServerParameters(command=str(pathlib.Path(sys.executable).with_name('python.exe')),
        args=['-m','blender_mcp','--host',HOST,'--port',str(mcp_port)],env={'BLENDER_MCP_DISABLE_TELEMETRY':'1','PYTHONUTF8':'1'})
    with (RUN/'mcp.log').open('a',encoding='utf8') as err:
        async with stdio_client(params,errlog=err) as (r,w),ClientSession(r,w) as client:
            session=client
            await client.initialize()
            res=await client.call_tool('get_addon_status',{})
            status_info=json.loads(res.content[0].text)
            log('MCP',status_info['blender_version'],status_info['addon_version'])
            await execute(f"import os, bpy\nassert os.getpid()=={proc.pid}\nimport ev_live\nev_live.start()")
            await asyncio.wait_for(streams.ready.wait(),timeout=5)
            await setmode('ready','Blender 已连接')
            while proc.poll() is None:
                async with lock:await events()
                await asyncio.sleep(.08)

def start_engine():
    global engine_task
    if engine_task and not engine_task.done():return
    engine_task=asyncio.create_task(run_engine())

async def run_engine():
    global streams,proc,session
    streams=Streams()
    await setmode('starting','正在启动 Blender 与 MCP')
    try:
        async with await asyncio.start_server(streams.attach,HOST,0) as bridge:
            await engine(bridge.sockets[0].getsockname()[1])
    except Exception as error:
        traceback.print_exc()
        while isinstance(error,BaseExceptionGroup):error=error.exceptions[0]
        await setmode('error',str(error))
    else:
        proc=None
        await setmode('closed','Blender 已关闭，本地科研计算继续运行')
    finally:
        session=None
async def endpoint_status(_):
    return web.json_response({'name':'EV01','status':mode})
async def main():
    app=web.Application(middlewares=[local],client_max_size=4*1024**2)
    app.add_routes([web.get('/',index),web.get('/live',socket_page),web.get('/renders/{name}',media),
        web.get('/ev-status',endpoint_status),web.post('/research/jobs',lab.submit),
        web.get('/research/job',lab.status),web.post('/research/cancel/{id}',lab.cancel)])
    runner=web.AppRunner(app,access_log=None);await runner.setup()
    try:
        await web.TCPSite(runner,HOST,PORT).start()
    except OSError:
        import urllib.request
        with urllib.request.urlopen(URL+'/ev-status',timeout=3) as resp:
            if json.load(resp).get('name')!='EV01':raise
        if '--test' not in sys.argv:open_page(existing=True)
        return
    (RUN/'service.pid').write_text(str(os.getpid()),'ascii')
    try:
        if '--research' not in sys.argv:start_engine()
        if '--test' not in sys.argv:open_page()
        await stop.wait()
    finally:
        if render_task:await render_task
        for ws in list(peers):await ws.close()
        await runner.cleanup()
        (RUN/'service.pid').unlink(missing_ok=True)
if __name__=='__main__':asyncio.run(main())
