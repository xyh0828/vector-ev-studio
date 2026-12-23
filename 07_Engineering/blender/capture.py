"""Publish Blender edits as patches against EV_Optimized.glb, on Blender's main thread."""
import base64
import json
import pathlib
import struct
import sys
import time
import uuid
import bpy
import numpy as np
from mathutils import Matrix
import surfaces

# The fixed hierarchy in the browser is the one in the bundled model.
with (pathlib.Path(__file__).resolve().parents[2]/'02_Models/EV_Optimized.glb').open('rb') as f:
    f.seek(12)
    length, = struct.unpack('<I', f.read(4))
    f.seek(20)
    nodes = json.loads(f.read(length))['nodes']
_parents = {}
def _visit(parent):
    for i in parent.get('children',[]):
        _parents[nodes[i]['name']] = parent['name']
        _visit(nodes[i])
_visit(next(n for n in nodes if n['name']=='EV_ROOT'))
del nodes
_to_web = Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))
_key = '_ev_live_edits'
_state = {}
_edits = {}
_dirty = set()
_ready = {}
_removed = set()
_colors = {}
_viewport = set()
_muted = False
_next = 0.0

def _changed(scene, graph):
    if _muted or getattr(sys.modules.get('motion'),'writing',False):
        return
    for u in graph.updates:
        if isinstance(u.id,bpy.types.Image) or u.is_updated_geometry and isinstance(u.id, (bpy.types.Object,bpy.types.Mesh)):
            _dirty.add(u.id.original.session_uid)

def _color(mat):
    if not mat:
        return {'name':'Default','rgb':(.8,.8,.8),'metalness':0,'roughness':.5,'opacity':1}
    node = next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'), None) if mat.node_tree else None
    if node:
        v = node.inputs
        rgb = tuple(v['Base Color'].default_value[:3])
        display = tuple(mat.diffuse_color[:3])
        old = _colors.get(mat.session_uid)
        if old:
            if old[0]!=rgb:
                _viewport.discard(mat.name)
            elif old[1]!=display:
                _viewport.add(mat.name)
        _colors[mat.session_uid] = rgb,display
        return {'name':mat.name,'rgb':display if mat.name in _viewport else rgb,
                'metalness':v['Metallic'].default_value,'roughness':v['Roughness'].default_value,
                'opacity':v['Alpha'].default_value}
    return {'name':mat.name,'rgb':tuple(mat.diffuse_color[:3]),'metalness':mat.metallic,
            'roughness':mat.roughness,'opacity':mat.diffuse_color[3]}

def _bytes(array):
    return base64.b64encode(array.tobytes()).decode('ascii')

def _geometry(o):
    # Vertex normals are per face corner, preserving hard edges on beveled parts.
    evaluated = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    try:
        mesh.calc_loop_triangles()
        points = np.empty((len(mesh.vertices),3),np.float32)
        normals = np.empty((len(mesh.loops),3),np.float32)
        vertices = np.empty(len(mesh.loops),np.uint32)
        triangles = np.empty((len(mesh.loop_triangles),3),np.uint32)
        mesh.vertices.foreach_get('co',points.ravel())
        mesh.corner_normals.foreach_get('vector',normals.ravel())
        mesh.loops.foreach_get('vertex_index',vertices)
        mesh.loop_triangles.foreach_get('loops',triangles.ravel())
        def convert(v):
            xyz = v[:,[0,2,1]]
            xyz[:,2] *= -1
            return _bytes(xyz)
        return {'position':convert(points[vertices]),'normal':convert(normals),'index':_bytes(triangles)}
    finally:
        evaluated.to_mesh_clear()

def _index():
    # Splitting/duplicating a factory mesh copies its ID. Keep the canonical ID
    # for the factory object, and assign independent stable IDs to new meshes.
    items = {}
    extra = []
    for o in bpy.context.scene.objects:
        if o.type not in {'MESH','EMPTY'} or o.name in {'EV_ROOT','Studio Floor'}:
            continue
        k = o.get('part_id')
        if k in _parents and k not in items and not o.get('_live_id'):
            items[k] = o
        elif k in items and o.name==k and not o.get('_live_id'):
            extra.append(items[k])
            items[k] = o
        elif o.type=='MESH':
            extra.append(o)
    for o in extra:
        k = o.get('_live_id')
        if not k or not k.startswith('Live_') or k in items:
            k = 'Live_'+uuid.uuid4().hex[:12]
            o['_live_id'] = k
            o['part_id'] = k
        items[k] = o
    # The browser retains factory assemblies as kinematic anchors. If an
    # assembly has been deleted, its entire branch stays absent until restored.
    if _parents.keys()-items.keys():
        for k,parent in _parents.items():
            if parent!='EV_ROOT' and parent not in items:
                items.pop(k,None)
        if 'Exterior' not in items:
            for k in items.keys()-_parents.keys():
                if items[k].parent is None:
                    items.pop(k)
    return items

def _read(items):
    by_uid = {o.session_uid:k for k,o in items.items()}
    result = {}
    materials = {}
    surfaces.begin_read()
    keys = {}
    reference = getattr(sys.modules.get('motion'),'reference',None)
    for k,o in items.items():
        p = by_uid.get(o.parent.session_uid) if o.parent else None
        parent = _parents.get(k, p or 'Exterior')
        if p==parent or parent=='EV_ROOT':
            basis = reference(o) if reference and not o.constraints else None
            m = o.matrix_local if o.constraints else o.matrix_parent_inverse @ (o.matrix_basis if basis is None else basis)
        else:
            m = items[parent].matrix_world.inverted() @ o.matrix_world
        name = o.name
        entry = {'name':name,'parent':parent,'zh':o.get('zh',name) if name==k else name,
                 'matrix':tuple(tuple(row) for row in m),'hidden':o.hide_viewport or o.hide_get()}
        if o.type=='MESH':
            mat = o.active_material
            if mat not in materials:
                materials[mat] = _color(mat)
            entry['material'] = materials[mat]
            slots = tuple(s.material for s in o.material_slots)
            for slot in slots:
                if slot not in keys:
                    keys[slot] = surfaces.graph_key(slot)
            if len(slots)>1 or any(keys[s] is not None for s in slots):
                entry['surface'] = tuple(keys[s] if keys[s] is not None else
                    (s.session_uid,tuple(_color(s).items())) if s else None for s in slots)
            entry['data'] = o.data.session_uid
        result[k] = entry
    return result

def _record(k, o, state, fields):
    packet = {'id':k,'name':state['name'],'zh':state['zh'],'parent':state['parent']}
    if 'hidden' in fields:
        packet['hidden'] = state['hidden']
    if 'origin' in fields:
        # Preserve browser animation. Factory edits are left-multiplied in the
        # local parent frame. A new part has an identity reference transform.
        ref = Matrix(fields['origin'])
        transform = Matrix(state['matrix']) @ ref.inverted()
        web = _to_web @ transform @ _to_web.transposed()
        packet['transform'] = [a for row in web for a in row]
    if 'material' in fields and 'material' in state:
        packet['material'] = state['material']
    if 'geometry' in fields and o.type=='MESH':
        packet['geometry'] = _geometry(o)
    return packet

def _store():
    value = json.dumps(_edits,separators=(',',':'))
    if bpy.context.scene.get(_key,'{}')!=value:
        bpy.context.scene[_key] = value
    tint = json.dumps(sorted(_viewport))
    if bpy.context.scene.get('_ev_viewport_tint','[]')!=tint:
        bpy.context.scene['_ev_viewport_tint'] = tint

def _scan():
    global _state
    bpy.context.view_layer.update()
    items = _index()
    latest = _read(items)
    removed = _state.keys()-items.keys()
    for k in removed:
        _ready.pop(k,None)
        _edits.pop(k,None)
        _removed.add(k)
    for k,o in items.items():
        now = latest[k]
        prev = _state.get(k)
        geometry = o.type=='MESH' and (o.session_uid in _dirty or now['data'] in _dirty)
        if now==prev and not geometry:
            continue
        fields = _edits.setdefault(k,{})
        if not prev:
            fields.update(hidden=True,material=True,geometry=True)
            if k not in _parents:
                fields['origin'] = tuple(tuple(row) for row in Matrix.Identity(4))
            _removed.discard(k)
        else:
            if now['matrix']!=prev['matrix']:
                fields.setdefault('origin',prev['matrix'])
            if now['hidden']!=prev['hidden']:
                fields['hidden'] = True
            if now.get('material')!=prev.get('material') or now.get('surface')!=prev.get('surface'):
                fields['material'] = True
            if geometry or now.get('data')!=prev.get('data'):
                fields['geometry'] = True
        changed = dict(fields)
        if prev and not geometry and now.get('data')==prev.get('data'):
            changed.pop('geometry',None)
        _ready.setdefault(k,{}).update(_record(k,o,now,changed))
    surfaces.watch(latest,items,_dirty)
    _dirty.clear()
    _state = latest
    if removed or _ready:
        _store()
    return items

def _save(*_):
    if not _muted and bpy.context.mode=='OBJECT':
        _scan()

def initialize():
    global _edits,_state,_muted,_next
    close()
    _muted = False
    _next = 0.0
    _edits = json.loads(bpy.context.scene.get(_key,'{}'))
    _colors.clear()
    _viewport.clear()
    _viewport.update(json.loads(bpy.context.scene.get('_ev_viewport_tint','[]')))
    bpy.context.view_layer.update()
    _state = _read(_index())
    for k in _state:
        if k not in _parents:
            _edits[k] = {'origin':tuple(tuple(row) for row in Matrix.Identity(4)),
                         'hidden':True,'material':True,'geometry':True}
    _dirty.clear()
    _ready.clear()
    _removed.clear()
    bpy.app.handlers.depsgraph_update_post.append(_changed)
    bpy.app.handlers.save_pre.append(_save)

def poll():
    global _next
    if _muted or time.monotonic()<_next or bpy.context.mode!='OBJECT':
        return None
    _next = time.monotonic()+.16
    items = _scan()
    surface = surfaces.deliver(items,_geometry)
    if not _ready and not _removed and not surface:
        return None
    result = {'parts':list(_ready.values()),'removed':sorted(_removed),**surface}
    _ready.clear()
    _removed.clear()
    return result

def snapshot():
    if not _muted and bpy.context.mode=='OBJECT':
        _scan()
    items = _index()
    return {'full':True, **surfaces.deliver(items,_geometry,True), 'parts':[_record(k,items[k],_state[k],fields) for k,fields in _edits.items()
                                if k in items and k in _state],
            'removed':sorted(_parents.keys()-items.keys())}

def before_apply():
    global _muted
    _scan()
    _muted = True

def after_apply():
    global _muted,_state
    try:
        bpy.context.view_layer.update()
        items = _index()
        latest = _read(items)
        # Rebase only axes actually controlled by the latest design change.
        for k,fields in _edits.items():
            if k not in latest or k not in _state:
                continue
            if 'origin' in fields:
                old,new = _state[k]['matrix'],latest[k]['matrix']
                if old!=new:
                    if k in _parents:
                        base = fields['origin']
                        fields['origin'] = [[new[i][j] if new[i][j]!=old[i][j] else base[i][j]
                                             for j in range(4)] for i in range(4)]
                    partial = {q:fields[q] for q in fields if q!='geometry'}
                    _ready.setdefault(k,{}).update(_record(k,items[k],latest[k],partial))
        _state = latest
        _dirty.clear()
        _store()
    finally:
        _muted = False

def close():
    surfaces.close()
    for handlers,fn in [(bpy.app.handlers.depsgraph_update_post,_changed),(bpy.app.handlers.save_pre,_save)]:
        if fn in handlers:
            handlers.remove(fn)
