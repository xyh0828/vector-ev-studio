"""Read back the project produced by the web variant button in a fresh process."""
import bpy,math,pathlib,json,sys
base=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'blender'))
import geometry,capture
data=json.loads((base/'tests/bidirectional.json').read_text('utf8'))
saved=pathlib.Path(bpy.data.filepath)
assert saved==pathlib.Path(data['variant'])
p=json.loads(bpy.data.objects['EV_ROOT']['ev_parameters'])
assert json.loads(saved.with_suffix('.json').read_text('utf8'))==p
m=geometry.inspect()
assert m['wheelbase']==2.91 and m['modules']==10 and m['cells']==180 and m['ratio']==7.8
assert m['teeth']==[20,52,18,54] and m['layout']=='dual'
capture.initialize()
patch=capture.snapshot()
sensor=next(o for o in patch['parts'] if o['name']=='EV_Live_RoofSensor')
from mathutils import Matrix
transform=Matrix([sensor['transform'][i:i+4] for i in range(0,16,4)])
basis=Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))
world=bpy.data.objects[sensor['parent']].matrix_world @ basis.transposed() @ transform @ basis
real=bpy.data.objects[sensor['name']].matrix_world
print('relative',transform.translation[:],'web in world',world.translation[:],'Blender',real.translation[:])
assert sensor['geometry'] and abs(world[0][3]-.19)<.00001
assert (world.translation-real.translation).length<.00001
paint=[o for o in patch['parts'] if o.get('material',{}).get('name')=='EV_Pearl']
assert len(paint)==38 and all(abs(o['material']['rgb'][0]-.78)<.00001 for o in paint)
capture.close()
result=dict(file=saved.name,measured=m,paint=len(paint),added=sensor['name'],geometry_bytes=len(sensor['geometry']['position'])*3//4)
(base/'tests/reload.json').write_text(json.dumps(result,indent=2),'utf8')
print('EV_RELOAD_OK',result)
