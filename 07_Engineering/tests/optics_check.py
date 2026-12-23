"""Cross-check camera projection in Blender 5.2. Driven by tests/optics_check.mjs."""
import bpy
import sys
from pathlib import Path
from mathutils import Vector, Quaternion
import math
import json

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base/'blender'))
import optics

scene = bpy.context.scene
cam = scene.camera
area = max((a for a in bpy.context.screen.areas if a.type=='VIEW_3D'), key=lambda a:a.width*a.height)
space = area.spaces.active
region = next(r for r in area.regions if r.type=='WINDOW')
rv = space.region_3d
source = json.loads((base/'work/optics_web.json').read_text())
point = Vector((.92, .65, .32, 1))
cases = []
original = (space.lock_camera, rv.view_camera_zoom, cam.data.clip_start)

def project():
    px = cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=1920, y=1080)
    p = px @ cam.matrix_world.inverted() @ point
    return [p.x/p.w, p.y/p.w]

def check():
    optics.start()
    for web in source:
        optics.apply(web['pose'])
        assert optics.read() is None, 'echo of browser pose'
        assert space.lock_camera and rv.view_perspective=='CAMERA'
        sx = web['pose']['shift'][0]
        target = [(web['xy'][0]+2*sx)*web['pose']['aspect']/(16/9)-2*sx,web['xy'][1]]
        got = project()
        error = max(abs(a-b) for a,b in zip(target,got))
        print(web['name'],target,got,error)
        assert error < .00001
        cases.append(dict(name=web['name'],error=error,ndc=got))
    if not bpy.app.background:
        yield .3
        assert optics.read() is None, 'echo after viewport redraw'
        pivot = rv.view_location.copy()
        for op in ('orbit','zoom','zoom'):
            before = rv.view_distance
            with bpy.context.temp_override(area=area,region=region):
                if op=='orbit':
                    assert bpy.ops.view3d.view_orbit(type='ORBITLEFT',angle=.21)=={'FINISHED'}
                else:
                    assert bpy.ops.view3d.zoom(delta=1)=={'FINISHED'}
            yield .42
            moved = optics.read()
            assert moved and moved['distance']==rv.view_distance
            assert (rv.view_location-pivot).length < .00001
            if op=='zoom': assert rv.view_distance < before
            cases.append(dict(name='locked_'+op,pose=moved,pivot_error=(rv.view_location-pivot).length))
            assert optics.read() is None
    cam.data.type='PERSP'
    cam.location=(6.15, -4.7, 3.7)
    cam.rotation_euler=((Vector((.1,.3,.66))-cam.location).to_track_quat('-Z','Y') @ Quaternion((0,0,1),math.radians(16))).to_euler()
    cam.data.lens = 46
    cam.data.shift_x = .054
    cam.data.shift_y = -.017
    def capture(label):
        bpy.context.view_layer.update()
        packet = optics.read()
        assert packet
        assert optics.read() is None
        cases.append(dict(name=label,pose=packet,ndc=project()))
    capture('camera_roll')
    cam.data.type='ORTHO'
    cam.data.ortho_scale=6.8
    capture('camera_ortho')
    for mode in ['PERSP','ORTHO']:
        rv.view_perspective=mode
        rv.view_rotation = Quaternion((0,0,1),.51) @ Quaternion((1,0,0),1.03)
        rv.view_location = Vector((-.302,0.,.71))
        rv.view_distance=6.5 if mode=='PERSP' else 5.
        space.lens=53.
        if not bpy.app.background:
            yield .4
        capture('free_'+mode)
        if not bpy.app.background:
            p = rv.window_matrix @ rv.view_matrix @ point
            xy = [p.x/p.w,p.y/p.w]
            actual = cases[-1]['ndc']
            err = max(abs(xy[0]*(region.width/region.height)/(16/9)-actual[0]),abs(xy[1]-actual[1]))
            cases[-1]['free_view_error'] = err
            print('free projection',xy,actual,err)
            assert err < .00001
    optics.apply(source[0]['pose'])
    assert space.lock_camera and rv.view_perspective=='CAMERA'
    if not bpy.app.background:
        yield .4
        assert optics.read() is None, 'echo after free -> camera'
    optics.stop()
    assert original == (space.lock_camera, rv.view_camera_zoom, cam.data.clip_start)
    assert optics.read() is None
    (base/('work/optics_blender' + ('' if bpy.app.background else '_gui') + '.json')).write_text(json.dumps(cases,indent=2))
    print('OPTICS_OK',len(cases))

if bpy.app.background:
    list(check())
else:
    test = check()
    def step():
        try:
            return next(test)
        except StopIteration:
            bpy.ops.wm.quit_blender()
        except Exception:
            bpy.ops.wm.quit_blender()
            raise
    bpy.app.timers.register(step,first_interval=.6)
