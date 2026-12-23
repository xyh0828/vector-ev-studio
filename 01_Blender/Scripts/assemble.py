"""Rebuild only the dedicated EV working scene, via mcp_run.py assemble."""
import bpy,sys,math,pathlib,json,runpy
from mathutils import Vector
base=pathlib.Path(__file__).resolve().parents[2]
sc=base/'01_Blender/Scripts'
sys.path.insert(0,str(sc))
s=bpy.context.scene
assert pathlib.Path(bpy.data.filepath) in [base/'work/EV_Build.blend',base/'01_Blender/EV_Complete.blend'] and s.name=='EV 01'
assert not bpy.data.is_dirty, 'Save your manual edits before rebuilding'
for o in list(s.objects): bpy.data.objects.remove(o,do_unlink=True)
bpy.data.orphans_purge(do_recursive=True)
for script in ['body','chassis']:
    runpy.run_path(str(sc/(script+'.py')))['build']()
    print(script, len(s.objects))
bpy.context.view_layer.update()
roots=[o for o in s.objects if not o.parent]
required=set('Exterior Body_Structure Interior Wheels Battery_System Front_Drive_Unit Rear_Drive_Unit Front_Suspension Rear_Suspension Steering_System Brake_System Thermal_System Electrical_System'.split())
assert required=={o.name for o in roots},[o.name for o in roots]
root=bpy.data.objects.new('EV_ROOT',None)
s.collection.objects.link(root)
root['zh']='双电机纯电轿车'
for obj in roots: obj.parent=root
for obj in list(s.objects):
    obj['part_id']=obj.name
    assert obj.get('zh'),obj.name
bpy.context.view_layer.update()
def orient(o,at): o.rotation_euler=(Vector(at)-o.location).to_track_quat('-Z','Y').to_euler()
def panel(name,xyz,power,width,height,color=(1,1,1)):
    data=bpy.data.lights.new(name,'AREA')
    light=bpy.data.objects.new(name,data)
    s.collection.objects.link(light)
    light.location=xyz
    orient(light,(0,0,.65))
    data.shape='RECTANGLE'
    data.size=width
    data.size_y=height
    data.energy=power
    data.color=color
panel('Key',(0,3.5,5.4),660,6,1.4,(.86,.94,1))
panel('Rim',(-1,-3.4,4.2),850,6,1.2)
panel('Ribbon',(0,0,6),500,6,1.1)
panel('Nose',(5,-.5,2.1),400,3.6,2.5,(.95,.98,1))
panel('Rear',(-5,1,3),290,3,2.1)
s.world.node_tree.nodes['Background'].inputs[0].default_value=(.38,.44,.55,1)
s.world.node_tree.nodes['Background'].inputs[1].default_value=.65
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.006))
floor=bpy.context.object
floor.name='Studio Floor'
mat=bpy.data.materials.new('Studio Finish')
shader=mat.node_tree.nodes.get('Principled BSDF')
shader.inputs['Base Color'].default_value=(.255,.305,.38,1)
shader.inputs['Roughness'].default_value=.49
floor.data.materials.append(mat)
cam=bpy.data.objects.new('Camera',bpy.data.cameras.new('EV 01'))
s.collection.objects.link(cam)
s.camera=cam
cam.location=(6.9,8.7,3.85)
cam.data.lens=65
orient(cam,(0,0,.74))
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active=root
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        v=area.spaces.active
        v.region_3d.view_perspective='CAMERA'
        v.overlay.show_overlays=False
        v.shading.color_type='MATERIAL'
        v.region_3d.view_camera_zoom=10
s.render.filepath=str(base/'05_Render/Exterior/EV.png')
bpy.context.view_layer.update()
assert bpy.ops.wm.save_as_mainfile(filepath=str(base/'01_Blender/EV_Complete.blend'),compress=True)=={'FINISHED'}
print('EV complete',len(s.objects))
