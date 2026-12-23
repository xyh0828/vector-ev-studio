"""Inspect the actual running EV test window through an independent Blender MCP session."""
import asyncio,sys
from pathlib import Path
from mcp import ClientSession,StdioServerParameters
from mcp.client.stdio import stdio_client

root=Path(__file__).resolve().parents[1]
action=sys.argv[1]
if root.name!='07_StreamCheck' and action not in ('read','close_clean'):
    raise RuntimeError('Only run edits on the isolated copy')
async def run():
    target=StdioServerParameters(command=sys.executable,args=['-m','blender_mcp','--host','127.0.0.1','--port','9877'],env={'BLENDER_MCP_DISABLE_TELEMETRY':'1','PYTHONUTF8':'1'})
    cmd=f"""
from pathlib import Path
import bpy,os,runpy
assert os.getpid()=={int((root/'runtime/mcp_ready').read_text())}
assert Path(bpy.data.filepath)==Path({str(root/'projects/EV_Live.blend')!r})
runpy.run_path({str(root/'tests/stream_actions.py')!r},init_globals={{'action':{action!r}}})
print('STREAM_TEST_OK')"""
    with (root/'work/stream_probe.log').open('a',encoding='utf8') as err:
        async with stdio_client(target,errlog=err) as (r,w),ClientSession(r,w) as c:
            await c.initialize()
            result=await c.call_tool('execute_blender_code',{'code':cmd})
            report=result.content[0].text
            if result.isError or 'STREAM_TEST_OK' not in report:raise RuntimeError(report)
asyncio.run(run())
