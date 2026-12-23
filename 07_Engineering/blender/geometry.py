"""Apply engineering design parameters inside the Blender main thread.

The local Node worker runs the same mechanical model used for the GLB viewer.
Only changed channels are applied, so hand-edited surfaces and other components
are independent from button clicks and from unrelated parameter changes.
"""
import json
import math
from pathlib import Path
import shutil
import subprocess

import bpy
from mathutils import Quaternion

HERE = Path(__file__).resolve().parent
DEFAULTS = json.loads((HERE.parents[1] / '04_Simulation/Parameters/defaults.json').read_text('utf8')) | {'open': 0}
STATE = '_geometry_state'
SOURCE = '_ev_original'
HIDDEN = '_ev_visibility'
_worker = None


def initialize():
    global _worker
    if _worker and _worker.poll() is None:
        return
    node = shutil.which('node.exe')
    if not node:
        raise RuntimeError('找不到 Node.js，无法加载与浏览器共用的运动学模型')
    with (HERE.parent / 'runtime/geometry.log').open('ab') as log:
        _worker = subprocess.Popen(
            [node, str(HERE / 'pose.mjs')], cwd=HERE.parent, creationflags=subprocess.CREATE_NO_WINDOW,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True, encoding='utf8')
    if _read().get('ready') != 965:
        close()
        raise RuntimeError('基准模型的部件数与预期不符')


def _read():
    line = _worker.stdout.readline()
    if not line:
        raise RuntimeError('运动学进程退出，请查看 runtime/geometry.log')
    response = json.loads(line)
    if 'error' in response:
        raise RuntimeError(response['error'])
    return response


def close():
    global _worker
    if _worker:
        _worker.stdin.close()
        try:
            _worker.wait(timeout=2)
        except subprocess.TimeoutExpired:
            _worker.kill()
            _worker.wait()
        _worker.stdout.close()
        _worker = None


def _index():
    root = bpy.context.scene.objects.get('EV_ROOT')
    if root is None:
        raise ValueError('当前场景中没有 EV_ROOT')
    result = {}
    for o in root.children_recursive:
        key = o.get('part_id', o.name)
        if key in result:
            raise ValueError('零件 ID 重复，无法更新 '+key)
        result[key] = o
    return root, result


def _mesh(o, row, shapes):
    """Build a changed shape from its persistent source, not the previous frame."""
    base = o.get(SOURCE, o.data)
    if 'deform' in row and row['deform'] is not None:
        # Native and GLB vertex coordinates have identical float32 values, even
        # though GLB has extra split normals. Keep original polygon connectivity.
        edits = {tuple(a): b for a, b in row['deform']}
        moved = [(v.index, edits[tuple(v.co)]) for v in base.vertices if tuple(v.co) in edits]
        if len({tuple(base.vertices[i].co) for i, _ in moved}) != len(edits):
            raise ValueError(f'{o.name} 的基准网格已改变，线束或悬架端点不匹配')
        data = base.copy()
        for i, co in moved:
            data.vertices[i].co = co
    elif row.get('align') is not None:
        data = base.copy()
        data.transform(Quaternion(row['align']).inverted().to_matrix().to_4x4())
    elif row.get('mesh') is not None:
        shape = shapes[str(row['mesh'])]
        data = bpy.data.meshes.new('EV · '+o.name)
        data.from_pydata(shape['points'], [], shape['faces'])
    else:
        return base
    data.materials.clear()
    for mat in o.data.materials:
        data.materials.append(mat)
    data.update()
    return data


def _replace(o, data):
    old = o.data
    if old == data:
        return
    if SOURCE not in o:
        # An ID pointer keeps the original native mesh in the saved .blend,
        # including material and topology information. No duplicate scene objects.
        o[SOURCE] = old
    if data == o[SOURCE]:
        if tuple(data.materials) != tuple(old.materials):
            data.materials.clear()
            for mat in old.materials:
                data.materials.append(mat)
        del o[SOURCE]
    o.data = data
    if old.users == 0:
        bpy.data.meshes.remove(old)


def _omit(module, omitted):
    for o in [module, *module.children_recursive]:
        if omitted:
            o[HIDDEN] = int(o.hide_viewport) + 2*int(o.hide_render)
            o.hide_viewport = o.hide_render = True
        elif HIDDEN in o:
            hidden = o[HIDDEN]
            o.hide_viewport, o.hide_render = bool(hidden & 1), bool(hidden & 2)
            del o[HIDDEN]


def _apply_row(o, row):
    for channel, field in (('location', 'pos'), ('scale', 'scale')):
        if field in row:
            target = getattr(o, channel)
            for i, value in enumerate(row[field]):
                if value is not None:
                    target[i] = value
    if 'rot' in row:
        q = Quaternion(row['rot'])
        if o.rotation_mode == 'QUATERNION':
            o.rotation_quaternion = q
        elif o.rotation_mode == 'AXIS_ANGLE':
            axis, angle = q.to_axis_angle()
            o.rotation_axis_angle = (angle, *axis)
        else:
            o.rotation_euler = q.to_euler(o.rotation_mode)
    if 'omit' in row:
        _omit(o, row['omit'])
    if 'path' in row:
        o['path'] = row['path']


def apply(p):
    initialize()
    root, objects = _index()
    prev = json.loads(root[STATE]) if STATE in root else DEFAULTS
    p = {k:p[k] for k in DEFAULTS}
    _worker.stdin.write(json.dumps([prev, p], allow_nan=False) + '\n')
    _worker.stdin.flush()
    delta = _read()
    changes = delta['changes']
    missing = changes.keys() - objects.keys()
    if missing:
        raise ValueError('缺少需要调整的零件 '+', '.join(sorted(missing)))
    if bpy.context.mode != 'OBJECT':
        raise RuntimeError('切换到物体模式后再同步设计')
    # Validate deformable geometry first, before applying any object motion.
    prepared = {}
    try:
        for key, row in changes.items():
            if row.keys() & {'align', 'deform', 'mesh'}:
                prepared[key] = _mesh(objects[key], row, delta['shapes'])
    except Exception:
        for data in prepared.values():
            if data.users == 0:
                bpy.data.meshes.remove(data)
        raise
    for key, row in changes.items():
        o = objects[key]
        if key in prepared:
            _replace(o, prepared[key])
        _apply_row(o, row)
    changed = list(changes)
    for end, channel in (('F', 'front'), ('R', 'rear')):
        unit = channel.title()+'_Drive_Unit'
        if objects[unit].get('peak_kw') != p[channel]:
            objects[unit]['peak_kw'] = float(p[channel])
            changed.append(unit)
        if prev['ratio'] != p['ratio']:
            small = {7.8:20, 9:18, 10.5:16}[p['ratio']]
            large = 72 - small
            spin = objects[end+'_Motor_Spin']
            spin['spin'] = float(p['ratio'])
            changed.append(end+'_Motor_Spin')
            for index, teeth in ((1,small),(2,large)):
                gear = objects[f'{end}_Gear_{index}']
                gear['teeth'] = teeth
                gear['zh'] = gear['zh'].split(' · ')[0]+f' · {teeth} 齿'
                gear['desc'] = f'模数 4 mm，压力角 20°。一级齿数 {small}/{large}，二级 18/54，总减速比 {p["ratio"]:g}。'
    pack = objects['Battery_System']
    for k in ('modules','layout','capacity'):
        if pack.get(k) != p[k]:
            pack[k] = p[k]
            if 'Battery_System' not in changed:
                changed.append('Battery_System')
    if STATE not in root or prev != p:
        root[STATE] = json.dumps(p, allow_nan=False)
    bpy.context.view_layer.update()
    return _measure(objects) | {'changed':changed}


def _measure(objects):
    def xyz(id):
        return objects[id].matrix_world.translation
    fl, fr, rl, rr = (xyz('Wheel_'+id) for id in ('FL','FR','RL','RR'))
    shield = objects['Battery_Shield']
    clearance = min((shield.matrix_world @ v.co).z for v in shield.data.vertices)
    teeth = [objects['F_Gear_'+str(i)]['teeth'] for i in range(1,5)]
    modules = [o for id,o in objects.items() if id.startswith('Battery_Module_') and not o.hide_render]
    cells = [o for key,o in objects.items() if key.startswith('Battery_Cell_') and not o.hide_render]
    return dict(wheelbase=round(fl.x-rl.x,6),trackF=round(fl.y-fr.y,6),trackR=round(rl.y-rr.y,6),
                radius=round(fl.z,6),clearance=round(clearance,6),modules=len(modules),cells=len(cells),
                ratio=teeth[1]*teeth[3]/(teeth[0]*teeth[2]),teeth=teeth,
                front=objects['Front_Drive_Unit'].get('peak_kw',DEFAULTS['front']),
                rear=objects['Rear_Drive_Unit'].get('peak_kw',DEFAULTS['rear']),
                layout=objects['Battery_System'].get('layout',DEFAULTS['layout']),
                doorAngle=round(math.degrees(objects['Door_FL'].matrix_basis.to_euler().z),5),
                wheelAngle=round(math.degrees(objects['Wheel_FL'].matrix_basis.to_euler().z),5))


def inspect():
    bpy.context.view_layer.update()
    return _measure(_index()[1]) | {'changed':[]}
