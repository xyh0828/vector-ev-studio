import json,runpy,bpy,math
from mathutils import Vector
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sc=bpy.context.scene
cam=sc.camera
win=bpy.context.window_manager.windows[0]
area=next(a for a in win.screen.areas if a.type=='VIEW_3D')
v=area.spaces.active
rv=v.region_3d
if action in ('install','change','restore'):
    runpy.run_path(str(root/'tests/surface_demo.py'),init_globals={'action':action})
elif action=='prepare_streams':
    sc.frame_set(138)
elif action=='reverse':
    pos=Vector((5.0,-5.2,3.88))
    cam.data.type='PERSP'
    cam.data.lens=41
    cam.data.shift_x=cam.data.shift_y=0
    cam.location=pos
    cam.rotation_euler=(Vector((0,0,.66))-pos).to_track_quat('-Z','Y').to_euler()
elif action=='free':
    rv.view_perspective='ORTHO'
    rv.view_rotation=Vector((0,-2,-2)).to_track_quat('-Z','Y')
    rv.view_distance=5.45
    rv.view_location=(0,0,.66)
elif action=='record':
    import motion,time
    target=root/'work'/'pairs'
    target.mkdir(exist_ok=True)
    last=0
    nextShot=None
    expiry=time.monotonic()+150
    def take():
        global last,nextShot
        if time.monotonic()>expiry:return None
        if motion._last and motion._last['playing'] and sc.frame_current!=last:
            if nextShot is None:
                nextShot=time.monotonic()+.075
            elif time.monotonic()>=nextShot:
                last=sc.frame_current
                nextShot=None
                path=target/('b%03d.png'%last)
                with bpy.context.temp_override(window=win,area=area):
                    assert 'FINISHED' in bpy.ops.screen.screenshot(filepath=str(path))
                marker=path.with_suffix('.tmp')
                marker.write_text(str(motion._last['seq']))
                marker.replace(path.with_suffix('.ok'))
                if last>=97:return None
        return .015
    bpy.app.timers.register(take)
elif action=='lookdev':
    v.shading.type='MATERIAL'
    v.shading.use_scene_world=False
    v.shading.use_scene_lights=False
    v.shading.studiolight_background_alpha=0
elif action=='solid':
    v.shading.type='SOLID'
    v.shading.color_type='MATERIAL'
elif action.startswith('shot_'):
    with bpy.context.temp_override(window=win,area=area):
        assert 'FINISHED' in bpy.ops.screen.screenshot(filepath=str(root/'evidence'/(action+'.png')))
elif action in ('close','close_clean'):
    if action=='close_clean':assert not bpy.data.is_dirty
    def quit_test():
        bpy.ops.wm.quit_blender()
    bpy.app.timers.register(quit_test,first_interval=.8)
elif action!='read':raise ValueError(action)
bpy.context.view_layer.update()
items=['Wheel_FL','Wheel_FR','F_Motor_Spin','F_Layshaft_Spin','R_Motor_Spin']
report=dict(frame=sc.frame_current,fps=sc.render.fps,frameEnd=sc.frame_end,
    eye=list(cam.matrix_world.translation),lens=cam.data.lens,ortho=cam.data.type=='ORTHO',
    scale=cam.data.ortho_scale,locked=v.lock_camera,perspective=rv.view_perspective,
    rot={name:list(sc.objects[name].matrix_basis.to_quaternion()) for name in items},
    materials={name:sc.objects[name].active_material.name for name in ('Bonnet','Deck')},
    file=bpy.data.filepath,dirty=bpy.data.is_dirty)
(root/'work'/('live_'+action+'.json')).write_text(json.dumps(report,ensure_ascii=False),'utf8')
