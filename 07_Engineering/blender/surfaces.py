"""Watch linked materials and asynchronously bake one atlas for the engineering client."""
import json
import pathlib
import subprocess
import tempfile
import time
import uuid

import bpy
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
_work = HERE.parent/'work'
_signature = ()
_pending = None
_job = None
_atlas = None
_status = None
_changed = False
_images = {}

def _default(value):
    if isinstance(value,bpy.types.ID): return value.session_uid
    if isinstance(value,(str,int,float,bool)) or value is None: return value
    return tuple(value)

def _graph(tree,seen):
    if tree in seen: return
    seen.add(tree)
    for n in tree.nodes:
        yield n.name,n.type,n.mute
        for s in (*n.inputs,*n.outputs):
            if (not s.is_linked and not s.is_output) or (s.is_output and n.type in {'VALUE','RGB'}):
                if hasattr(s,'default_value'): yield _default(s.default_value)
        for p in n.bl_rna.properties:
            if (not p.is_readonly and p.type in {'ENUM','INT','FLOAT','BOOLEAN','STRING'}
                and p.identifier not in bpy.types.Node.bl_rna.properties):
                yield _default(getattr(n,p.identifier))
        if n.type=='GROUP' and n.node_tree:
            yield n.node_tree.session_uid
            yield from _graph(n.node_tree,seen)
        if hasattr(n,'color_ramp'):
            r=n.color_ramp
            yield r.interpolation,r.color_mode,r.hue_interpolation,tuple((e.position,tuple(e.color)) for e in r.elements)
        if isinstance(getattr(n,'mapping',None),bpy.types.CurveMapping):
            for c in n.mapping.curves:
                yield tuple((p.handle_type,tuple(p.location)) for p in c.points)
        if n.type=='TEX_IMAGE' and n.image:
            im=n.image
            _images[im.name]=im
            path=pathlib.Path(bpy.path.abspath(im.filepath,library=im.library))
            stamp=path.stat().st_mtime_ns if not im.packed_file and path.is_file() else None
            yield im.session_uid,im.name,im.filepath,im.colorspace_settings.name,tuple(im.size),stamp,im.is_dirty
    for l in tree.links: yield l.from_node.name,l.from_socket.identifier,l.to_node.name,l.to_socket.identifier,l.is_muted

def begin_read():
    _images.clear()

def graph_key(mat):
    if not mat or not mat.node_tree: return None
    tree=mat.node_tree
    if len(tree.nodes)==2 and any(n.type=='BSDF_PRINCIPLED' for n in tree.nodes) and len(tree.links)==1:
        return None
    return hash((mat.session_uid,*_graph(tree,set())))

def _publish(status,detail,count):
    global _status,_changed
    _status=dict(status=status,message=detail,count=count)
    _changed=True

def _launch(keys,items):
    tmp=tempfile.TemporaryDirectory(dir=_work,prefix='ev-material-')
    root=pathlib.Path(tmp.name)
    request={'objects':{k:items[k].name for k in keys},'pixels':{}}
    for i,(name,im) in enumerate(_images.items()):
        if im.is_dirty or (im.source=='GENERATED' and not im.packed_file):
            pixels=np.empty(len(im.pixels),np.float32)
            im.pixels.foreach_get(pixels)
            request['pixels'][name]=str(i)+'.npy'
            np.save(root/request['pixels'][name],pixels)
    (root/'request.json').write_text(json.dumps(request),'utf8')
    bpy.data.libraries.write(str(root/'material.blend'),{bpy.context.scene},path_remap='ABSOLUTE')
    with (HERE.parent/'runtime/surfaces.log').open('wb') as log:
        proc=subprocess.Popen([bpy.app.binary_path,'--background','--factory-startup','--disable-autoexec',
            str(root/'material.blend'),'--python-exit-code','1','--python',str(HERE/'surface_bake.py'),'--',str(root)],
            cwd=_work,creationflags=subprocess.CREATE_NO_WINDOW,stdout=log,stderr=subprocess.STDOUT)
    return proc,tmp

def watch(state,items,dirty):
    global _signature,_pending,_atlas,_job
    current=tuple((k,e['surface'],e['data']) for k,e in state.items() if e.get('surface'))
    if (current!=_signature or any(im.session_uid in dirty for im in _images.values())
        or any(items[k].session_uid in dirty or data in dirty for k,_,data in current)):
        _signature=current
        _atlas=None
        _pending=time.monotonic()+.42 if current else None
        _publish('baking' if current else 'clear',
                 f'正在烘焙 {len(current)} 件材质' if current else '已移除复杂材质贴图',len(current))
    if _job:
        proc,tmp=_job
        code=proc.poll()
        if code is None: return
        _job=None
        try:
            if _pending is None and current:
                if code: raise RuntimeError(f'Cycles 材质烘焙退出码 {code}，请查看 runtime/surfaces.log')
                atlas=json.loads((pathlib.Path(tmp.name)/'atlas.json').read_text('ascii'))
                if set(atlas['uvs'])!={k for k,_,_ in current}:
                    raise RuntimeError('烘焙零件与当前场景不一致')
                _atlas={'id':uuid.uuid4().hex,**atlas}
                _publish('ready',f'已同步 {len(current)} 件 · {atlas["size"]} px · {len(atlas["maps"])} 张图',len(current))
        except Exception as ex:
            _publish('error',str(ex),len(current))
        finally:
            tmp.cleanup()
    if _pending and time.monotonic()>=_pending:
        _pending=None
        try:
            _job=_launch([k for k,_,_ in current],items)
        except Exception as ex:
            _publish('error','材质快照失败 '+str(ex),len(current))

def deliver(items,geometry,full=False):
    global _changed
    if not _status or not (_changed or full): return {}
    if not full: _changed=False
    out={'surface':_status}
    if _atlas:
        out['atlases']=[{**_atlas, 'geometry':{k:geometry(items[k]) for k in _atlas['uvs']}}]
    return out

def close():
    global _job,_signature,_pending,_status,_atlas,_changed
    if _job:
        proc,tmp=_job
        if proc.poll() is None:
            proc.terminate()
            proc.wait()
        tmp.cleanup()
    _job=_pending=_status=_atlas=None
    _signature=()
    _changed=False
    _images.clear()
