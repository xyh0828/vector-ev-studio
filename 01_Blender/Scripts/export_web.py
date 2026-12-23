import bpy,pathlib,json
base=pathlib.Path(__file__).resolve().parents[2]
s=bpy.context.scene
assert pathlib.Path(bpy.data.filepath)==base/'01_Blender/EV_Complete.blend'
root=s.objects["EV_ROOT"]
bpy.ops.object.select_all(action='DESELECT')
objects=[root]+list(root.children_recursive)
for obj in objects: obj.select_set(True)
assert bpy.ops.export_scene.gltf(filepath=str(base/'02_Models/EV_Complete.glb'),use_selection=True,export_format='GLB',export_yup=True,export_extras=True,export_animations=False,export_apply=True,export_texcoords=False)=={'FINISHED'}
bpy.ops.object.select_all(action='DESELECT')
print('Nodes',len(objects))
