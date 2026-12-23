"""Collapse repeated accessors and geometry while preserving per-node extras and all layers."""
import pathlib,json,struct,hashlib
base=pathlib.Path(__file__).resolve().parents[2]/'02_Models'
data=(base/'EV_Complete.glb').read_bytes()
n=struct.unpack_from('<I',data,12)[0]
g=json.loads(data[20:20+n])
src=data[28+n:]
out=bytearray()
def pack(key,signature):
    ids={}
    pool=[]
    index=[]
    for o in g[key]:
        k=signature(o)
        if k not in ids:
            ids[k]=len(pool)
            pool.append(o)
        index.append(ids[k])
    g[key]=pool
    return index
def sig(x): return json.dumps({k:v for k,v in x.items() if k not in ('name','extras')},sort_keys=True)
def viewkey(v):
    p=v.get('byteOffset',0)
    return v.get('target'),v.get('byteStride'),hashlib.sha256(src[p:p+v['byteLength']]).digest()
views=pack('bufferViews',viewkey)
for v in g['bufferViews']:
    p=v.get('byteOffset',0)
    v['byteOffset']=len(out)
    out+=src[p:p+v['byteLength']]
    out+=b'\0'*(-len(out)%4)
for a in g['accessors']: a['bufferView']=views[a['bufferView']]
for im in g.get('images',[]): im['bufferView']=views[im['bufferView']]
access=pack('accessors',sig)
for m in g['meshes']:
    for p in m['primitives']:
        for k,v in p['attributes'].items(): p['attributes'][k]=access[v]
        p['indices']=access[p['indices']]
meshes=pack('meshes',sig)
for node in g['nodes']:
    if 'mesh' in node: node['mesh']=meshes[node['mesh']]
g['buffers'][0]['byteLength']=len(out)
meta=json.dumps(g,separators=(',',':'),ensure_ascii=False).encode()
meta+=b' '*(-len(meta)%4)
binary=struct.pack('<4sIII4s',b'glTF',2,len(meta)+len(out)+28,len(meta),b'JSON')+meta+struct.pack('<I4s',len(out),b'BIN\0')+out
(base/'EV_Optimized.glb').write_bytes(binary)
print('bytes',len(data),len(binary),'nodes',len(g['nodes']),'meshes',len(meshes),len(g['meshes']))
