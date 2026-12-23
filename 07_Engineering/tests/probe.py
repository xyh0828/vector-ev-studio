"""Independent MCP observer for the running test copy only."""
import sys,pathlib,asyncio
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client
base=pathlib.Path(__file__).resolve().parents[1]
async def run():
    param=StdioServerParameters(command=sys.executable,args=['-m','blender_mcp','--host','127.0.0.1','--port','9877'],env={'BLENDER_MCP_DISABLE_TELEMETRY':'1','PYTHONUTF8':'1'})
    with (base/'work/probe.log').open('a',encoding='utf8') as log:
        async with stdio_client(param,errlog=log) as (r,w),ClientSession(r,w) as c:
            await c.initialize()
            prog=f"""import bpy,os,runpy,pathlib
assert os.getpid()=={int((base/'runtime/mcp_ready').read_text())}
assert pathlib.Path(bpy.data.filepath)==pathlib.Path({str(base/'projects/EV_Live.blend')!r})
runpy.run_path({str(base/'tests/actions.py')!r},init_globals={{'action':{sys.argv[1]!r}}})
print('EV_PROBE_OK')"""
            result=await c.call_tool('execute_blender_code',{'code':prog})
            txt=result.content[0].text
            print(txt)
            if result.isError or 'EV_PROBE_OK' not in txt:raise RuntimeError('MCP probe failed')
asyncio.run(run())
