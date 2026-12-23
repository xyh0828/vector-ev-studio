"""Render the saved main camera from the active EV project, over MCP."""
import bpy,pathlib
base=pathlib.Path(__file__).resolve().parents[2]
s=bpy.context.scene
assert pathlib.Path(bpy.data.filepath)==base/'01_Blender/EV_Complete.blend'
assert not bpy.data.is_dirty
assert pathlib.Path(s.render.filepath)==base/'05_Render/Exterior/EV.png'
assert bpy.ops.render.render(write_still=True)=={'FINISHED'}
print(s.render.filepath)
