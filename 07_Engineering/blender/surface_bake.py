"""Bake an isolated copy of the linked EV surfaces to a shared PBR atlas."""
import base64
import json
import math
import pathlib
import struct
import sys
import zlib
import bpy
import numpy as np

ROOT = pathlib.Path(sys.argv[-1])
request = json.loads((ROOT/'request.json').read_text('utf8'))
SIZE = 1024 if len(request['objects']) <= 4 else 2048
UV = '_EV_Bake'
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 1
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
scene.render.threads_mode = 'FIXED'
scene.render.threads = 6

def encode(rgb):
    """Floating point atlas data is linear and bottom-up. Write explicit PNG bytes."""
    def chunk(kind,payload):
        return struct.pack('!I',len(payload))+kind+payload+struct.pack('!I',zlib.crc32(kind+payload))
    channels = rgb.shape[-1]
    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR',struct.pack('!2I5B',SIZE,SIZE,8,6 if channels==4 else 2,0,0,0))
    data = np.rint(np.clip(rgb[::-1],0,1)*255).astype(np.uint8)
    scanlines = b''.join(b'\0'+r.tobytes() for r in data)
    png += chunk(b'IDAT',zlib.compress(scanlines,3))+chunk(b'IEND',b'')
    return base64.b64encode(png).decode('ascii')

def srgb(c):
    c = np.maximum(0,c)
    return np.where(c<=.0031308,12.92*c,1.055*c**(1/2.4)-.055)

def evaluated_meshes():
    for name,path in request['pixels'].items():
        im = bpy.data.images[name]
        im.pixels.foreach_set(np.load(ROOT/path))
        im.update()
    bpy.ops.object.select_all(action='DESELECT')
    deps = bpy.context.evaluated_depsgraph_get()
    objects = {}
    for key,name in request['objects'].items():
        obj = scene.objects[name]
        obj.hide_render = obj.hide_viewport = False
        obj.hide_set(False)
        evaluated = obj.evaluated_get(deps)
        data = bpy.data.meshes.new_from_object(evaluated,preserve_all_data_layers=True,depsgraph=deps)
        if not data.polygons:
            raise ValueError('空网格无法展开 UV '+name)
        obj.modifiers.clear()
        obj.data = data
        uv = data.uv_layers.new(name=UV,do_init=False)
        data.uv_layers.active = uv
        objects[key] = obj
        obj.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(objects.values()))
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66),margin_method='SCALED',island_margin=.04,correct_aspect=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return objects

def targets(materials):
    visited, branches, dest = set(), [], []
    def visit(tree):
        if tree in visited: return
        visited.add(tree)
        for node in list(tree.nodes):
            if node.type=='GROUP':
                visit(node.node_tree)
            elif node.type.startswith('BSDF_') or node.type in {'EMISSION','SUBSURFACE_SCATTERING'}:
                if node.outputs[0].links: branches.append(node)
            if node.type=='TEX_IMAGE' and node.image:
                if not node.image.size[0]: raise ValueError('贴图无法加载 '+node.image.name)
    for mat in materials:
        if not mat or not mat.node_tree: raise ValueError('需为所有材质槽配置节点')
        nt = mat.node_tree
        visit(nt)
        tex = nt.nodes.new('ShaderNodeTexImage')
        nt.nodes.active = tex
        dest.append(tex)
    if not branches: raise ValueError('找不到可烘焙的表面着色器')
    return branches,dest

def bake(kind):
    im = bpy.data.images.new('EV '+kind,SIZE,SIZE,alpha=False,float_buffer=True,is_data=True)
    for n in destinations: n.image = im
    status = bpy.ops.object.bake(type=kind,margin=4,use_clear=True,margin_type='EXTEND',uv_layer=UV)
    if 'FINISHED' not in status: raise RuntimeError(kind+' 烘焙取消')
    data = np.empty((SIZE,SIZE,4),np.float32)
    im.pixels.foreach_get(data.ravel())
    bpy.data.images.remove(im)
    return data[:,:,:3]

def plug(nt,src,dst,default):
    if src and src.is_linked: nt.links.new(src.links[0].from_socket,dst)
    else: dst.default_value = src.default_value if src else default

def extract(node):
    """Keep upstream groups and Mix Shader weights. Replace each closure only in the copy."""
    tree = node.id_data
    emissive = tree.nodes.new('ShaderNodeEmission')
    for link in list(node.outputs[0].links):
        tree.links.new(emissive.outputs[0],link.to_socket)
    return emissive

def light_source(node,emitter):
    # Bake straight radiance. Three.js applies opacity when blending the result.
    standalone = node.type=='EMISSION'
    plug(node.id_data,node.inputs.get('Color' if standalone else 'Emission Color'),emitter.inputs[0],(0,0,0,1))
    plug(node.id_data,node.inputs.get('Strength' if standalone else 'Emission Strength'),emitter.inputs[1],0)

def color_source(node,emitter):
    for socket in emitter.inputs:
        for link in list(socket.links): node.id_data.links.remove(link)
    emitter.inputs[1].default_value = 1
    color = node.inputs.get('Base Color') or node.inputs.get('Color')
    if node.type=='EMISSION': color = None
    plug(node.id_data,color,emitter.inputs[0],(0,0,0,1))

def pack(node,emitter):
    tree = node.id_data
    rgb = tree.nodes.new('ShaderNodeCombineColor')
    for i,(key,default) in enumerate([('Alpha',0 if node.type=='BSDF_TRANSPARENT' else 1),
                                      ('Roughness',.5), ('Metallic',1 if node.type=='BSDF_METALLIC' else 0)]):
        plug(tree,node.inputs.get(key),rgb.inputs[i],default)
    tree.links.new(rgb.outputs[0],emitter.inputs[0])

def emits(node):
    if node.type=='EMISSION': return True
    v = node.inputs.get('Emission Strength')
    c = node.inputs.get('Emission Color')
    return v and (v.is_linked or v.default_value>0) and (c.is_linked or any(c.default_value[:3]))

objects = evaluated_meshes()
uvs = {}
for key,obj in objects.items():
    data = obj.data.uv_layers[UV].uv
    uv = np.empty((len(data),2),np.float32)
    data.foreach_get('vector',uv.ravel())
    if not np.isfinite(uv).all() or not np.ptp(uv,axis=0).all():
        raise ValueError('UV 无效 '+obj.name)
    uvs[key] = base64.b64encode(uv.tobytes()).decode('ascii')
channels = {}
branches,destinations = targets({s.material for o in objects.values() for s in o.material_slots})
atlas = dict(uvs=uvs, maps=channels, size=SIZE)
if any(n.inputs.get('Normal') and n.inputs['Normal'].is_linked for n in branches):
    channels['normal'] = encode(bake('NORMAL'))
emitters = [extract(n) for n in branches]
if any(emits(n) for n in branches):
    for n,e in zip(branches,emitters): light_source(n,e)
    light = bake('EMIT')
    scale = max(1.,float(light.max()))
    channels['emissive'] = encode(srgb(light/scale))
    atlas['intensity'] = scale
for n,e in zip(branches,emitters): color_source(n,e)
base = srgb(bake('EMIT'))
for n,e in zip(branches,emitters): pack(n,e)
packed = bake('EMIT')
channels['color'] = encode(np.dstack([base,packed[:,:,0]]))
channels['pbr'] = encode(packed)
atlas['transparent'] = any(n.type=='BSDF_TRANSPARENT' or n.inputs.get('Alpha') and (
    n.inputs['Alpha'].is_linked or n.inputs['Alpha'].default_value<1) for n in branches)
(ROOT/'atlas.json').write_text(json.dumps(atlas,separators=(',',':')),'ascii')
