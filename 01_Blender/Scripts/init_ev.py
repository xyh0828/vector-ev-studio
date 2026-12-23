import bpy, pathlib
base=pathlib.Path(__file__).resolve().parents[2]
s=bpy.context.scene
assert not bpy.data.filepath and not bpy.data.is_dirty and set(s.objects.keys())=={'Camera','Cube','Light'}
for o in list(s.objects): bpy.data.objects.remove(o,do_unlink=True)
s.name='EV 01'
s.unit_settings.system='METRIC'
s.unit_settings.scale_length=1
s.render.filepath=str(base/'05_Render/Exterior/EV.png')
s.render.engine='CYCLES'
s.cycles.samples=36
s.cycles.max_bounces=6
s.cycles.use_denoising=True
s.render.resolution_x=1920
s.render.resolution_y=1080
s.render.resolution_percentage=100
assert bpy.ops.wm.save_as_mainfile(filepath=str(base/'work/EV_Build.blend'))=={'FINISHED'}
print('Ready',s.name)
