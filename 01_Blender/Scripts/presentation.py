"""Offline studio photography and exploded EV demonstration.

Use Blender --background 01_Blender/EV_Complete.blend --python-exit-code 1
--python 01_Blender/Scripts/presentation.py -- photos|animate|movie
"""
import bpy
import math
import pathlib
import sys
import tomllib
from mathutils import Vector

base = pathlib.Path(__file__).resolve().parents[2]
s = bpy.context.scene
assert pathlib.Path(bpy.data.filepath)==base/'01_Blender/EV_Complete.blend'
cam = s.camera
objs = s.objects
r = s.render
root = objs['EV_ROOT']
render = base/'05_Render'
work = base/'work'
work.mkdir(exist_ok=True)
assert set(['Exterior','Body_Structure','Interior','Wheels','Battery_System','Front_Drive_Unit',
            'Rear_Drive_Unit','Front_Suspension','Rear_Suspension','Brake_System','Steering_System',
            'Electrical_System','Thermal_System'])==set(o.name for o in root.children)
device=tomllib.loads((base/'ev.local.toml').read_text('utf-8-sig'))['render_device']
if device not in ('CPU','OPTIX'):raise ValueError('render_device must be CPU or OPTIX')
if device=='OPTIX':
    gpu=bpy.context.preferences.addons['cycles'].preferences
    gpu.compute_device_type='OPTIX'
    gpu.refresh_devices()
    for dev in gpu.devices:
        dev.use=dev.type=='OPTIX'
    assert any(d.use for d in gpu.devices)
r.engine='CYCLES'
s.cycles.device='GPU' if device=='OPTIX' else 'CPU'
s.cycles.max_bounces=5
s.cycles.diffuse_bounces=2
s.cycles.glossy_bounces=3
s.cycles.use_adaptive_sampling=False
s.cycles.use_animated_seed=False
s.cycles.use_denoising=True
s.cycles.denoising_use_gpu=device=='OPTIX'
s.cycles.denoiser='OPENIMAGEDENOISE'
r.resolution_percentage=100
r.image_settings.media_type='IMAGE'
r.image_settings.file_format='PNG'
r.image_settings.color_mode='RGB'
r.image_settings.compression=16
r.use_persistent_data=True
r.use_file_extension=True
s.world.node_tree.nodes['Background'].inputs[1].default_value=.38
cam.data.clip_start=.01
cam.data.clip_end=100
cam.data.sensor_width=36
cam.data.lens=56
for o in [o for o in s.objects if o.type=='LIGHT']:
    o.data.energy*=.72
    o.data.use_shadow=True
# Keep a cool neutral ground behind the vehicle.
floor=objs['Studio Floor']
floor.scale.x *= 4
floor.scale.y *= 4
floor.active_material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(.105,.135,.17,1)

def image(path):
    r.filepath=str(path)
    assert bpy.ops.render.render(write_still=True)=={'FINISHED'}
    print('Saved',r.filepath,flush=True)

def orient(loc,at):
    cam.location=loc
    cam.rotation_euler=(Vector(at)-Vector(loc)).to_track_quat('-Z','Y').to_euler()

def show(keys,hide=()):
    groups=set(keys.split())
    for layer in root.children:
        suppress=layer.name not in groups and '*' not in groups
        for child in layer.children_recursive:
            child.hide_render=suppress
    for name in hide:
        for ob in [objs[name],*objs[name].children_recursive]:
            ob.hide_render=True

def stills(quick=False):
    s.cycles.samples=10 if quick else 40
    r.resolution_x,r.resolution_y=(960,540) if quick else (2560,1440)
    def photo(path,loc,at=(.12,0,.68),ortho=0):
        cam.data.type='ORTHO' if ortho else 'PERSP'
        if ortho:
            cam.data.ortho_scale=ortho
        orient(loc,at)
        image((work/('body_test_'+path.split('/')[-1]) if quick else render/path))
    photo('Exterior/EV_Hero.png',(6.85,7.1,3.36))
    photo('Exterior/EV_Rear.png',(-5.85,7.4,3.03),(-.16,0,.68))
    for name,xyz,span,target in [
        ('Front',(8,0,.75),3.68,(0,0,.75)),
        ('RearView',(-8,0,.75),3.68,(0,0,.75)),
        ('Left',(0,8,.735),5.64,(0,0,.735)),
        ('Right',(0,-8,.735),5.64,(0,0,.735)),
        ('Top',(0,0,10),5.72,(0,0,.735)),
        ('Bottom',(0,0,-10),5.72,(0,0,.735)),
        ('Isometric',(7,7,7),7.35,(0,0,.69))]:
        floor.hide_render=name=='Bottom'
        if floor.hide_render:
            underside=bpy.data.lights.new('Underside softbox','AREA')
            underside.energy=230
            underside.shape='RECTANGLE'
            underside.size=3.0
            underside.size_y=1.0
            lamp=bpy.data.objects.new(underside.name,underside)
            s.collection.objects.link(lamp)
            lamp.location=(.0,1.2,-2.2)
            lamp.rotation_euler=(-lamp.location).to_track_quat('-Z','Y').to_euler()
        photo('Exterior/'+name+'.png',xyz,target,span)
        if floor.hide_render:
            bpy.data.objects.remove(lamp,do_unlink=True)
            bpy.data.lights.remove(underside)
    show('Body_Structure')
    photo('Interior/Structure.png',(5.8,6.5,4.7))
    show('Interior')
    photo('Interior/Cabin.png',(3.94,-4.20,5.42),(-.093,0,.64))
    show('Battery_System Front_Drive_Unit Rear_Drive_Unit Front_Suspension Rear_Suspension Wheels Brake_System Thermal_System Steering_System Electrical_System',
         hide=['Battery_Lid'])
    photo('Interior/Chassis.png',(4.1,6.86,6.81),(.04,0,.345))
    show('Battery_System',hide=['Battery_Lid'])
    photo('Interior/Cells.png',(.36,1.42,5.46),(0,0,.212))
    show('Front_Drive_Unit',hide=['F_Gear_Case','F_Motor_Case','Shaft_FL','Shaft_FR'])
    photo('Interior/Motor.png',(2.19,1.67,1.07),(1.326,0,.375))
    show('*')
    snapshot={o.name:o.location.copy() for o in s.objects}
    for ob in [objs['Exterior'],objs['Interior'],objs['Body_Structure']]:
        ob.location.z+={'Exterior':2.71,'Body_Structure':1.07,'Interior':1.07}[ob.name]
    for key in ['FL','FR','RL','RR']:
        objs['Wheel_'+key].location.y+=.64*(1 if key[-1]=='L' else -1)
    for key in ['L','R']:
        for typ in ['F','R']:
            objs['Door_'+typ+key].rotation_euler.z=math.radians(-25 if key=='L' else 25)
    objs['Battery_Lid'].location.z+=.48
    photo('Exploded/EV_Layers.png',(6.8,14.66,5.72),(.0,0,1.88))
    for name,p in snapshot.items():
        objs[name].location=p
    show('Battery_System')
    objs['Battery_Lid'].location.z+=.88
    for i in range(12):
        m=objs['Battery_Module_'+str(i+1).zfill(2)]
        m.location.z+=.234
        m.location.x+=(i//2-2.5)*.046
        m.location.y+=.092*(1 if i%2==0 else -1)
    photo('Exploded/EV_Pack.png',(3.14,4.74,2.48),(0,0,.568))



def timeline():
    """Orbit, separate the layers, inspect isolated systems and reassemble."""
    r.fps,r.fps_base=24,1
    s.frame_start,s.frame_end=1,624
    r.resolution_x,r.resolution_y=1920,1080
    s.cycles.samples=24
    r.image_settings.media_type='VIDEO'
    r.image_settings.file_format='FFMPEG'
    r.ffmpeg.format='MPEG4'
    r.ffmpeg.codec='H264'
    r.ffmpeg.constant_rate_factor='PERC_LOSSLESS'
    r.ffmpeg.audio_codec='NONE'
    r.use_file_extension=False
    r.filepath='//../05_Render/Animation/EV_Edit.mp4'
    s['演示说明']='慢动作示意。齿轮按 18:54、18:54 两级啮合，非实时时速。时间线中文标记可定位各镜头。'
    for frame,label in [(1,'01 整车环绕'),(121,'02 车身分解'),(229,'03 驾驶舱'),(301,'04 双电机底盘'),
                        (373,'05 动力电池分层'),(445,'06 电驱减速慢动作 9:1'),(529,'07 整车复原')]:
        s.timeline_markers.new(label,frame=frame)
    groups={layer.name:{o for o in layer.children_recursive if o.type=='MESH'} for layer in root.children}
    # Visibility flags in Blender apply to individual meshes, not their children.
    for frame,visible,excluded in [
        (1,set(groups),()),
        (229,{'Interior'},()),
        (301,set(groups)-{'Body_Structure','Interior','Exterior'},('Battery_Lid',)),
        (373,{'Battery_System'},()),
        (445,{'Front_Drive_Unit'},('F_Gear_Case','F_Motor_Case','Shaft_FL','Shaft_FR')),
        (529,set(groups),())]:
        hidden=set()
        for key in excluded:
            hidden.update([objs[key],*objs[key].children_recursive])
        for layer,meshes in groups.items():
            for ob in meshes:
                off=layer not in visible or ob in hidden
                if frame==1 or ob.hide_render!=off:
                    ob.hide_render=ob.hide_viewport=off
                    ob.keyframe_insert('hide_render',frame=frame)
                    ob.keyframe_insert('hide_viewport',frame=frame)

    def channel(ob,prop,index,keys,linear=False):
        array=getattr(ob,prop)
        initial=array[index]
        for frame,offset in keys:
            array[index]=initial+offset
            ob.keyframe_insert(prop,index=index,frame=frame)
        if linear:
            curve=ob.animation_data.action.fcurve_ensure_for_datablock(ob,prop,index=index)
            for k in curve.keyframe_points:
                k.interpolation='LINEAR'
    def lift(name,distance,index=2,prop='location'):
        channel(objs[name],prop,index,[(125,0),(206,distance),(228,distance),
                                       (229,0),(528,0),(529,distance),(584,0)])
    lift('Exterior',2.71)
    lift('Body_Structure',1.07)
    lift('Interior',1.07)
    channel(objs['Battery_Lid'],'location',2,[(125,0),(206,.48),(228,.48),(229,0),
            (373,0),(415,.88),(528,.88),(529,.48),(584,0)])
    for i in range(12):
        m=objs['Battery_Module_'+str(i+1).zfill(2)]
        for index,distance in enumerate([.046*(i//2-2.5),.092*(-1 if i%2 else 1),.234]):
            channel(m,'location',index,[(392,0),(433,distance),(528,distance),(529,0)])
    for corner in ['FL','FR','RL','RR']:
        sign=1 if corner[1]=='L' else -1
        lift('Wheel_'+corner,sign*.64,1)
        lift('Door_'+corner,-sign*math.radians(25),2,'rotation_euler')

    # One complete wheel revolution per loop. Freeze disconnected wheels.
    # Peak pinion motion is 8.36 degrees/frame, below half the 18T tooth pitch.
    turns=[(1,0),(121,120),(301,120),(529,348),(585,348),(625,388)]
    for ob in s.objects:
        spin=1 if ob.name in ('Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR') else ob.get('spin')
        if spin:
            channel(ob,'rotation_euler',1,[(f,t/388*math.tau*spin) for f,t in turns],linear=True)

    def smooth(t):
        return t*t*(3-2*t)
    def view(frame,az,rad,height,focus,x=.0,y=.0):
        a=math.radians(az)
        loc=(x+rad*math.cos(a),y+rad*math.sin(a),height)
        previous=cam.rotation_euler.copy()
        cam.location=loc
        cam.rotation_euler=(Vector((x,y,focus))-cam.location).to_track_quat('-Z','Y').to_euler('XYZ',previous)
        for property_name in ('location','rotation_euler'):
            cam.keyframe_insert(property_name,frame=frame)
    def orbit(frame,az,z,explode=0):
        a=math.radians(az)
        rad=9.82
        view(frame,az,rad+(16.3-rad)*explode,z+(6.04-z)*explode,.57+1.31*explode,
             .2*math.cos(a)*(1-explode))
    for frame in range(1,626):
        if frame<=120:
            t=(frame-1)/120
            orbit(frame,45+140*(1.5*t*t-.5*t**3),3.36-.44*smooth(t))
        elif frame<=228:
            t=(frame-121)/107
            orbit(frame,185+67*(1-(1-t)**2.5),2.92,smooth(min(1,t*1.24)))
        elif frame<=300:
            t=(frame-229)/71
            view(frame,320-69*t,5.74,5.62-.81*t,.64,-.093)
        elif frame<=372:
            t=(frame-301)/71
            view(frame,45+58*t,8.18,6.02+.55*math.sin(t*math.pi),.348,.028)
        elif frame<=444:
            t=(frame-373)/71
            view(frame,28+44*t,5.92,3.44-1.05*smooth(t),.27+.315*smooth(min(1,t*1.5)))
        elif frame<=528:
            t=(frame-445)/83
            view(frame,46+56*t,1.91-.40*smooth(t),1.045-.265*t,.383-.002*t,
                 1.326+.018*t,.04+.065*t)
        else:
            t=(frame-529)/96
            orbit(frame,252+153*smooth(t),2.93+.43*smooth(t),1-smooth(min(1,t*1.76)))
    s.frame_set(1)
    for frame in [1,121,228,302,485,584,624]:
        s.frame_set(frame)
        wheel=objs['Wheel_FL'].rotation_euler.y
        for group,ratio in [('F_Motor_Spin',9),('F_Layshaft_Spin',-3),('F_Output_Spin',1)]:
            assert math.isclose(objs[group].rotation_euler.y,wheel*ratio,abs_tol=1e-5), (frame,group,wheel)
    s.frame_set(1)

def animation(mode):
    timeline()
    if mode=='check_motion':
        s.cycles.samples=6
        r.resolution_x,r.resolution_y=704,396
        r.image_settings.media_type='IMAGE'
        r.image_settings.file_format='PNG'
        for f in [1,32,64,95,120,136,154,178,205,228,229,264,300,301,336,372,373,395,415,
                  444,445,467,485,503,528,529,550,573,585,597,608,624]:
            s.frame_set(f)
            image(work/f'body_key_{f}.png')
        return
    assert bpy.ops.wm.save_as_mainfile(filepath=str(base/'01_Blender/EV_Assembly.blend'),compress=True)=={'FINISHED'}
    if mode=='movie':
        r.image_settings.media_type='IMAGE'
        r.image_settings.file_format='PNG'
        r.image_settings.color_mode='RGB'
        r.image_settings.compression=6
        r.filepath=str(work/'body_frames/EV_')
        r.use_file_extension=True
        assert bpy.ops.render.render(animation=True)=={'FINISHED'}


mode=sys.argv[-1]
if mode in ('check','photos'):
    stills(mode=='check')
elif mode in ('check_motion','animate','movie'):
    animation(mode)
else:
    raise ValueError('Unknown mode: '+mode)

