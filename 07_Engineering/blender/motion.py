"""24 Hz absolute poses from EV Live. No keyframes or edits to the base design."""
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Quaternion, Vector

import geometry

_corners = ('FL', 'FR', 'RL', 'RR')
_axles = ('Motor', 'Layshaft', 'Output')
_spins = tuple(f'{part}_{c}' for c in _corners for part in ('Wheel','Rotor','Shaft'))
_spins += tuple(f'{a}_{p}_Spin' for a in 'FR' for p in _axles)
_suspension = ('Rack','RackBellows') + tuple(
    f'{part}_{c}' for c in _corners
    for part in ('Shaft','Damper','ShockMount','Strut','Spring','LowerA','LowerB','UpperA','UpperB')
    + (('TieRod','Arm') if c.startswith('F') else ('ToeLink',)))
_joints = tuple(f'{part}_{c}' for c in _corners for part in ('Caliper','Knuckle','Bushings'))
_shell = ('Exterior','Body_Structure','Interior')
_parts = {}
_basis = {}
_timeline = None
_last = None
_resuming = None
writing = False


def reference(o):
    """Capture design matrices, ignoring temporary animation channels."""
    return _basis.get(o.session_uid)


def _coords(mesh):
    points = np.empty((len(mesh.vertices),3), dtype=np.float32)
    mesh.vertices.foreach_get('co',points.reshape(-1))
    return points


def _put(mesh,points):
    mesh.vertices.foreach_set('co',points.reshape(-1))
    mesh.update()


class _Pose:
    def __init__(self,o,bump):
        if o.constraints or o.animation_data:
            raise ValueError(o.name+' 已设置约束或动画，不能同时接受网页驱动')
        self.o = o
        self.uid = o.session_uid
        self.bump = bump
        self.location = o.location.copy()
        self.scale = o.scale.copy()
        mode = o.rotation_mode
        self.field = {'QUATERNION':'rotation_quaternion','AXIS_ANGLE':'rotation_axis_angle'}.get(mode,'rotation_euler')
        self.original = tuple(getattr(o,self.field))
        self.q = o.matrix_basis.to_quaternion()
        self.vertices = None
        _basis[o.session_uid] = o.matrix_basis.copy()

    def rotate(self,q):
        if self.field == 'rotation_euler':
            self.o.rotation_euler = q.to_euler(self.o.rotation_mode)
        elif self.field == 'rotation_quaternion':
            self.o.rotation_quaternion = q
        else:
            axis,angle = q.to_axis_angle()
            self.o.rotation_axis_angle = (angle,*axis)

    def prepare(self,id):
        o = self.o
        if not (o.get('inner') or id.startswith(('Strut_','Bushings_'))):
            return
        if o.data.users != 1 or o.data.shape_keys:
            raise ValueError(id+' 需要单用户悬架网格，不能有形态键')
        self.vertices = _coords(o.data)
        if o.get('inner'):
            # The static design solver has already aligned modified links to -Y.
            if geometry.SOURCE not in o:
                x,y,z = Vector(o['outer'])-Vector(o['inner'])
                axis = Vector((x,-z,y)).normalized()
                rot = axis.rotation_difference(Vector((0,-1,0)))
                o.data.transform(rot.to_matrix().to_4x4())
        else:
            base = _coords(o.get(geometry.SOURCE,o.data))
            if len(base)!=len(self.vertices):
                raise ValueError(id+' 减振器或衬套的顶点数量已改变')
            if id.startswith('Bushings_'):
                self.moving = abs(base[:,1]+self.location.y)>.58
            else:
                self.moving = base[:,2]+.4975<.35

    def shift(self,dz):
        points = self.vertices.copy()
        points[self.moving,2] += dz
        _put(self.o.data,points)

    def reset(self):
        o = self.o
        if self.bump:
            o.location = self.location
            o.scale = self.scale
        setattr(o,self.field,self.original)
        if self.vertices is not None:
            _put(o.data,self.vertices)


def _bind(bump):
    global _timeline
    scene = bpy.context.scene
    names = set(_spins)
    if bump:
        names.update(_suspension,_joints,_shell)
    _,objects = geometry._index()
    missing = names-objects.keys()
    if missing:
        raise ValueError('缺少仿真部件 '+', '.join(sorted(missing)))
    _timeline = (scene.frame_current,scene.frame_subframe,scene.frame_end,scene.render.fps,scene.render.fps_base)
    scene.render.fps = 24
    scene.render.fps_base = 1
    for name in names:
        pose = _parts[name] = _Pose(objects[name],bump)
        if bump:
            pose.prepare(name)


def _articulate(data):
    # Position, quaternion and two variable scale axes in Blender coordinates.
    for name,row in data['items'].items():
        p = _parts[name]
        p.o.location = row[:3]
        p.rotate(Quaternion(row[3:7]))
        p.o.scale.z = row[7]
        p.o.scale.y = row[8]
    for c,height in zip(_corners,data['height'],strict=True):
        dz = height-_parts['Wheel_'+c].location.z
        for part in ('Wheel','Rotor','Caliper','Knuckle'):
            p = _parts[part+'_'+c]
            p.o.location.z = p.location.z+dz
        _parts['Bushings_'+c].shift(dz)
        spring = _parts['Spring_'+c]
        _parts['Strut_'+c].shift(.31*(spring.scale.z-spring.o.scale.z))
    for name in _shell:
        p = _parts[name]
        p.rotate(p.q @ Quaternion((1,0,0),data['roll']))


def _spin(name,angle):
    p = _parts[name]
    half = angle/2
    p.rotate(p.q @ Quaternion((math.cos(half),0,math.sin(half),0)))


def _validate(d):
    if type(d.get('seq')) is not int or type(d.get('frame')) is not int or type(d.get('playing')) is not bool:
        raise ValueError('仿真帧缺少序号、帧号或播放状态')
    if len(d['rot'])!=4:
        raise ValueError('仿真帧需要四个车轮角')
    values = [d[k] for k in ('t','distance','speed','soc','rpm','power')]+d['rot']
    b = d['suspension']
    if b is not None:
        if b['items'].keys()!=set(_suspension) or len(b['height'])!=4:
            raise ValueError('悬架仿真缺少部件或轮心高度')
        values.extend([b['roll'],*b['height']])
        for row in b['items'].values():
            if len(row)!=9:
                raise ValueError('悬架关节变换需要九个数值')
            values.extend(row)
    if not all(type(x) in (int,float) and math.isfinite(x) for x in values):
        raise ValueError('仿真帧必须为有限数值')
    if d['t']<0 or d['frame']!=1+math.floor(d['t']*24+.5) or d['frame']>1048574:
        raise ValueError('仿真时间与 Blender 帧号不符或超出时间轴范围')


def apply(data):
    global writing,_last
    _validate(data)
    if bpy.context.mode!='OBJECT':
        raise RuntimeError('请先返回 Blender 物体模式，再启动逐帧仿真')
    if bpy.context.screen and bpy.context.screen.is_animation_playing:
        raise RuntimeError('请先暂停 Blender 自身的动画播放，再启动网页逐帧仿真')
    scene = bpy.context.scene
    bump = data['suspension'] is not None
    if _parts and bump!=('Rack' in _parts):
        restore()
    bpy.context.view_layer.update()
    writing = True
    try:
        if not _parts:
            _bind(bump)
        frame = data['frame']
        if frame>scene.frame_end:
            scene.frame_end = frame
        scene.frame_set(frame)
        if bump:
            _articulate(data['suspension'])
        for c,angle in zip(_corners,data['rot'],strict=True):
            _spin('Wheel_'+c,angle)
            _spin('Rotor_'+c,angle)
            if not bump:
                _spin('Shaft_'+c,angle)
        for i,axle in ((0,'F'),(2,'R')):
            angle = (data['rot'][i]+data['rot'][i+1])/2
            for part in _axles:
                name = f'{axle}_{part}_Spin'
                _spin(name,angle*_parts[name].o['spin'])
        bpy.context.view_layer.update()
        _last = data
        ack = {k:v for k,v in data.items() if k!='suspension'}
        ack['frame'] = scene.frame_current
        ack['actual'] = {k:list(_parts[k].o.matrix_basis.to_quaternion()) for k in _spins}
        return ack
    except Exception:
        restore()
        raise
    finally:
        writing = False


def restore():
    global writing,_last,_timeline
    if _timeline is None:
        return
    scene = bpy.context.scene
    writing = True
    try:
        frame,subframe,end,fps,base = _timeline
        scene.frame_end = end
        scene.render.fps = fps
        scene.render.fps_base = base
        scene.frame_set(frame,subframe=subframe)
        alive = {o.session_uid for o in scene.objects}
        removed = [name for name,p in _parts.items() if p.uid not in alive]
        for p in _parts.values():
            if p.uid in alive:
                p.reset()
        bpy.context.view_layer.update()
        _parts.clear()
        _basis.clear()
        _last = _timeline = None
        if removed:
            raise ValueError('仿真过程中已移除部件，请在 Blender 中撤销删除：'+', '.join(removed))
    finally:
        writing = False


def _before_save(filepath):
    global _resuming
    if _last is None:
        return
    path = Path(filepath)
    if path.parent == Path(__file__).resolve().parents[1]/'runtime' and path.name.startswith('render_'):
        return
    data = _last
    restore()
    _resuming = data


def _after_save(filepath):
    global _resuming
    if _resuming is not None:
        data,_resuming = _resuming,None
        apply(data)


def start():
    h = bpy.app.handlers
    for events,callback in ((h.save_pre,_before_save),(h.save_post,_after_save),(h.save_post_fail,_after_save)):
        if callback not in events:
            events.insert(0,callback)
