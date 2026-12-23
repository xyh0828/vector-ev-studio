"""Blender timer. Read the private stream without blocking Blender's UI thread."""
import bpy,json,os,socket,traceback
import optics,motion

class Driver:
    def __init__(self):
        self.link=socket.create_connection(('127.0.0.1',int(os.environ.pop('EV_STREAM_PORT'))),timeout=3)
        self.link.sendall(os.environ.pop('EV_STREAM_KEY').encode()+b'\n')
        self.link.setsockopt(socket.IPPROTO_TCP,socket.TCP_NODELAY,1)
        self.link.setblocking(False)
        self.inbox=bytearray()
        self.outbox=bytearray()
        self.camera=False
        self.moving=False

    def reply(self,channel,**extra):
        message=dict(type='stream',channel=channel,**extra)
        self.outbox.extend(json.dumps(message,allow_nan=False,separators=(',',':')).encode()+b'\n')

    def disable(self,channel):
        if channel=='camera' and self.camera:
            self.camera=False
            optics.stop()
        if channel=='motion' and self.moving:
            self.moving=False
            motion.restore()

    def apply(self,channel,data):
        if data is None:
            self.disable(channel)
        elif channel=='camera':
            if not self.camera:
                optics.start()
                self.camera=True
            optics.apply(data)
            self.reply(channel,applied=True)
        elif channel=='motion':
            self.moving=True
            self.reply(channel,applied=True,data=motion.apply(data))

    def poll(self):
        try:
            chunk=self.link.recv(65536)
            if not chunk:
                self.close()
                return None
            self.inbox.extend(chunk)
        except BlockingIOError:pass
        while b'\n' in self.inbox:
            line,_,self.inbox=self.inbox.partition(b'\n')
            payload=json.loads(line)
            channel=payload['channel']
            try:self.apply(channel,payload['data'])
            except Exception as exc:
                traceback.print_exc()
                self.reply(channel,error=str(exc))
                self.disable(channel)
            if channel=='motion' and self.moving:break
        if self.camera:
            try:
                data=optics.read()
                if data is not None:self.reply('camera',data=data)
            except Exception as exc:
                traceback.print_exc()
                self.reply('camera',error=str(exc))
                self.disable('camera')
        if self.outbox:
            try:
                sent=self.link.send(self.outbox)
                del self.outbox[:sent]
            except BlockingIOError:pass
        return .004 if self.camera or self.moving else .025

    def close(self):
        self.link.close()
        self.disable('camera')
        self.disable('motion')

    def tick(self):
        try:return self.poll()
        except Exception:
            traceback.print_exc()
            self.close()
            return None

def start():
    motion.start()
    bpy.app.timers.register(Driver().tick,first_interval=.01)
