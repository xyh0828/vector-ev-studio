"""Verify Blender design scale and the exported node/parent mapping through MCP."""
import bpy, math, pathlib, json, struct
from mathutils import Vector
base=pathlib.Path(__file__).resolve().parents[2]
assert pathlib.Path(bpy.data.filepath)==base/'01_Blender/EV_Complete.blend'
root=bpy.data.objects['EV_ROOT']
parts=list(root.children_recursive)
assert len(root.children)==13
objects={o.name:o for o in parts}
assert all(o.name==o['part_id'] and o['zh'] for o in parts)
meshes=[o for o in parts if o.type=='MESH']
deps=bpy.context.evaluated_depsgraph_get()
def bounds(objs):
    points=[]
    for ob in objs:
        geo=ob.evaluated_get(deps)
        if geo.type=='MESH':
            points.extend(geo.matrix_world @ v.co for v in geo.data.vertices)
    assert all(math.isfinite(x) for p in points for x in p)
    lo=[min(p[i] for p in points) for i in range(3)]
    hi=[max(p[i] for p in points) for i in range(3)]
    return {'min':lo,'max':hi,'size':[hi[i]-lo[i] for i in range(3)]}
w={i:list(objects['Wheel_'+i].matrix_world.translation) for i in ('FL','FR','RL','RR')}
for a,b,index,span in [('FL','RL',0,2.95),('FL','FR',1,1.63),('RL','RR',1,1.64)]:
    assert math.isclose(w[a][index]-w[b][index],span,abs_tol=1e-6)
cells=[o for o in parts if o.name.startswith('Battery_Cell_')]
assert len(cells)==216 and len({o.parent.name for o in cells})==12
assert len({o.data for o in cells})==1
for o in meshes: assert o.data.materials and o.data.polygons, o.name
result={'blender':bpy.app.version_string,'units':'m','total':len(parts),'meshes':len(meshes),'cells':len(cells),'wheel_centres':w,'bounds':bounds(meshes),'pack':bounds(objects['Battery_System'].children_recursive)}
for model in ['EV_Complete','EV_Optimized']:
    raw=(base/'02_Models'/(model+'.glb')).read_bytes()
    size=struct.unpack_from('<I',raw,12)[0]
    gltf=json.loads(raw[20:20+size])
    nodes=gltf['nodes']
    assert len(nodes)==len(parts)+1
    for node in nodes:
        key=node['name']
        assert node['extras']['part_id']==key
        expected=set(o.name for o in bpy.data.objects[key].children)
        assert expected==set(nodes[i]['name'] for i in node.get('children',[])),key
    result[model]={'bytes':len(raw),'nodes':len(nodes),'meshes':len(gltf['meshes'])}
(base/'04_Simulation/Tests/model.json').write_text(json.dumps(result,indent=2),'utf8')
print(result)
