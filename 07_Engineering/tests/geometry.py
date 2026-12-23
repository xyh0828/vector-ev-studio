"""Blender --background 01_Blender/EV_Complete.blend --python-exit-code 1 -P 07_Engineering/tests/geometry.py"""
import pathlib,sys,json,math,time
import bpy
base=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'blender'))
import geometry
o=bpy.data.objects
p=geometry.DEFAULTS.copy()
assert pathlib.Path(bpy.data.filepath)==base.parent/'01_Blender/EV_Complete.blend'
assert len(o['EV_ROOT'].children_recursive)==965
records=[]
def move(config):
    start=time.perf_counter()
    z=geometry.apply(config)
    z['ms']=round((time.perf_counter()-start)*1000,1)
    z['changed']=len(z['changed'])
    print('applied',z)
    for k in ('wheelbase','trackF','trackR','radius','clearance','modules','ratio','front','rear','layout'):
        assert math.isclose(z[k],config[k],abs_tol=0.000001) if k!='layout' else z[k]==config[k], (k,z[k],config[k])
    assert z['cells']==config['modules']*18
    assert abs(z['doorAngle']+config['open']*60)<.001
    steering=config['steering']
    if steering:
        radius=config['wheelbase']/math.tan(math.radians(steering/16))
        expected=math.degrees(math.atan(config['wheelbase']/(radius-config['trackF']/2)))
    else:expected=0
    assert abs(z['wheelAngle']-expected)<.001
    records.append(z)
    return z

geometry.initialize()
try:
    print('original',geometry.inspect())
    initial={a.name:(a.matrix_basis.copy(),a.data.name if a.data else None) for a in o['EV_ROOT'].children_recursive}
    n=len(bpy.data.meshes)
    move(p)
    q=dict(p,wheelbase=3.01,trackF=1.59,trackR=1.66,radius=.36,clearance=.12,modules=8,ratio=10.5,layout='dual',capacity=65,open=.75,steering=-540,front=165,rear=240)
    z=move(q)
    assert z['teeth']==[16,56,18,54]
    assert len(o['F_Gear_1'].data.vertices)==16*2*15
    assert o['Battery_Module_12'].hide_viewport
    assert o['Battery_Cell_12_01'].hide_render
    assert o['Battery_Cell_01_01'].scale.y==2
    assert not move(q)['changed']
    o['Hood'].location.x+=.01
    manual=o['Hood'].location.copy()
    move(dict(q,open=.4))
    assert o['Hood'].location==manual
    o['Hood'].location=initial['Hood'][0].translation
    temp=base/'work/geo_check.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(temp),copy=True)
    geometry.close()
    bpy.ops.wm.open_mainfile(filepath=str(temp))
    o=bpy.data.objects
    geometry.initialize()
    assert not move(dict(q,open=.4))['changed']
    z=move(dict(q,wheelbase=2.89,trackF=1.65,trackR=1.60,radius=.33,clearance=.17,modules=10,ratio=7.8,layout='single',open=.2,steering=540))
    assert z['teeth']==[20,52,18,54]
    for steering in range(-320,321,80):
        move(dict(q,steering=steering))
    move(p)
    diff={key:max(abs(x-y) for X,Y in zip(m,o[key].matrix_basis) for x,y in zip(X,Y)) for key,(m,data) in initial.items()}
    print('largest',sorted(diff.items(),key=lambda i:i[1],reverse=True)[:5])
    assert max(diff.values())<1e-6
    for key,(m,data) in initial.items():
        assert data==(o[key].data.name if o[key].data else None), key
        assert not o[key].hide_render and not o[key].hide_viewport,key
    assert len(bpy.data.meshes)==n
    (base/'tests/geometry_result.json').write_text(json.dumps(dict(records=records,basis_max_error=max(diff.values()),native_meshes=n),indent=2),'utf8')
    print('PASS geometry')
finally:
    geometry.close()
