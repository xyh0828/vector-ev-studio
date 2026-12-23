"""Local socket for time-sensitive transforms. One controlling tab per stream."""
import asyncio
import json
import secrets

class Streams:
    def __init__(self):
        self.secret=secrets.token_hex(24)
        self.writer=None
        self.owners={}
        self.ready=asyncio.Event()

    async def attach(self,reader,writer):
        try:
            key=await asyncio.wait_for(reader.readline(),3)
            if self.writer or key!=self.secret.encode()+b'\n':return
            self.writer=writer
            self.ready.set()
            while line:=await reader.readline():
                msg=json.loads(line)
                ws=self.owners.get(msg['channel'])
                if 'error' in msg:self.owners.pop(msg['channel'],None)
                if ws and not ws.closed:
                    try:await ws.send_json(msg)
                    except ConnectionError:self.release(ws)
        finally:
            writer.close()
            if self.writer is writer:
                self.writer=None
                self.ready.clear()
                for channel,ws in list(self.owners.items()):
                    if not ws.closed:
                        await ws.send_json(dict(type='stream',channel=channel,error='Blender 实时通道已关闭'))
                self.owners.clear()

    def send(self,ws,packet):
        key=packet['channel']
        if key not in ('camera','motion'):raise ValueError('未知通道')
        data=packet['data']
        if data is not None and not isinstance(data,dict):raise ValueError('无效实时数据')
        if not self.writer:raise RuntimeError('Blender 实时通道尚未连接')
        if self.owners.get(key,ws) is not ws:raise RuntimeError('另一网页正在控制此通道，请先在该页关闭联动')
        line=json.dumps({'channel':key,'data':data},allow_nan=False,separators=(',',':'))
        if data is None:self.owners.pop(key,None)
        else:self.owners[key]=ws
        self.writer.write(line.encode()+b'\n')

    def release(self,ws):
        for channel,owner in list(self.owners.items()):
            if owner is ws and self.writer:self.send(ws,{'channel':channel,'data':None})
