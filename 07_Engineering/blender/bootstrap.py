"""Run only in the dedicated interactive Blender instance."""
import os,sys,bpy,pathlib
import importlib.util
base=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'blender'))
port=int(os.environ['EV_MCP_PORT'])
# Load the matching wheel's bridge in this factory-startup process only.
spec=importlib.util.spec_from_file_location('blender_mcp',os.environ['EV_MCP_ADDON'])
blender_mcp=importlib.util.module_from_spec(spec)
sys.modules[spec.name]=blender_mcp
spec.loader.exec_module(blender_mcp)
server=blender_mcp.BlenderMCPServer(host='127.0.0.1',port=port)
bpy.types.blendermcp_server=server
server.start()
if not server.running:
    raise RuntimeError(f'Blender MCP could not bind {port}')
(base/'runtime'/'mcp_ready').write_text(str(os.getpid()),'ascii')
