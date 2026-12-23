"""Run developer build scripts in a separate Blender with its loopback MCP add-on on 9876."""
import pathlib,sys,asyncio,json
from datetime import timedelta
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client
base=pathlib.Path(__file__).resolve().parents[2]
async def run():
    params=StdioServerParameters(command=sys.executable,args=['-m','blender_mcp','--host','127.0.0.1','--port','9876'],env={'BLENDER_MCP_DISABLE_TELEMETRY':'1','PYTHONUTF8':'1'})
    async with stdio_client(params) as (r,w),ClientSession(r,w) as client:
        await client.initialize()
        status=await client.call_tool("get_addon_status",{})
        info=json.loads(status.content[0].text)
        print("MCP",info['blender_version'],info['addon_version'],info['protocol_version'])
        assert info['up_to_date'] and info['telemetry_consent'] is False
        for job in sys.argv[1:]:
            if job=='status':
                program="import bpy; print(bpy.data.filepath, bpy.data.is_dirty, bpy.context.scene.name,len(bpy.context.scene.objects),bpy.app.binary_path)"
            elif job=='scene':
                x=await client.call_tool('get_scene_info',{'limit':5})
                print(x.content[0].text)
                continue
            else:
                file=pathlib.Path(__file__).parent/(job+'.py')
                program=f"import runpy; runpy.run_path({str(file)!r},run_name='__main__')"
            result=await client.call_tool('execute_blender_code',{'code':program+"\nprint('EV_JOB_COMPLETED')"},read_timeout_seconds=timedelta(minutes=5))
            msg=result.content[0].text
            print(msg,flush=True)
            if result.isError or 'EV_JOB_COMPLETED' not in msg: raise RuntimeError(job)
asyncio.run(run())
