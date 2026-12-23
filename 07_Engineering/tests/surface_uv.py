"""Check packed bitmap UVs, multiple slots, node groups, emission and in-memory image changes."""
import pathlib,sys,bpy,time,json,base64
import numpy as np
home=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(home/'blender'))
import capture
capture.initialize()
bpy.ops.mesh.primitive_plane_add(size=1,location=(0,0,2))
part=bpy.context.object
part.name='EV · Atlas validation'
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.subdivide(number_cuts=1)
bpy.ops.object.mode_set(mode='OBJECT')
uv=part.data.uv_layers.active
for item in uv.uv:item.vector.x=1-item.vector.x
img=bpy.data.images.new('EV check · 8',8,8,alpha=False)
px=np.zeros((8,8,4),np.float32)
px[:,:,3]=1
def paint(i):
    px[:,:,:3]=0
    px[:,:4,i]=1
    px[:,4:,(i+1)%3]=1
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.update_tag()
paint(0)
img.pack()
tree=bpy.data.node_groups.new('EV | test nested shader','ShaderNodeTree')
tree.interface.new_socket(name='Color',in_out='OUTPUT',socket_type='NodeSocketColor')
dest=tree.nodes.new('NodeGroupOutput')
image=tree.nodes.new('ShaderNodeTexImage')
image.image=img
tree.links.new(image.outputs[0],dest.inputs['Color'])
for i in range(2):
    mat=bpy.data.materials.new('EV validation '+str(i))
    nt=mat.node_tree
    p=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED')
    if i==0:
        group=nt.nodes.new('ShaderNodeGroup')
        group.node_tree=tree
        nt.links.new(group.outputs[0],p.inputs['Base Color'])
    else:
        p.inputs['Base Color'].default_value=(0,0,1,1)
        p.inputs['Emission Color'].default_value=(1,0,0,1)
        p.inputs['Emission Strength'].default_value=3
        p.inputs['Alpha'].default_value=.7
    part.data.materials.append(mat)
for f in part.data.polygons:f.material_index=int(f.center.y>0)
report=[]
for it in [0,1,2]:
    if it:paint(it)
    start=time.monotonic()
    while True:
        assert time.monotonic()-start<20
        delta=capture.poll()
        if delta and 'surface' in delta:
            print(it,delta['surface'])
            if delta['surface']['status']!='baking':break
        time.sleep(.08)
    assert delta['surface']['status']=='ready'
    atlas=delta['atlases'][0]
    print('alpha',atlas['transparent'],'intensity',atlas['intensity'])
    atlas_uv=np.frombuffer(base64.b64decode(atlas['uvs'][part['part_id']]),np.float32).reshape(-1,2)
    colors={}
    for key in ['color','emissive']:
        path=home/'work'/f'uv_{key}.png'
        path.write_bytes(base64.b64decode(atlas['maps'][key]))
        im=bpy.data.images.load(str(path))
        im.colorspace_settings.name='Non-Color'
        data=np.empty((1024,1024,4),np.float32)
        im.pixels.foreach_get(data.ravel())
        for f in part.data.polygons:
            x,y=(atlas_uv[list(f.loop_indices)].mean(axis=0)*1024).astype(int)
            c=data[y,x]
            print(it,key,tuple(round(x,2) for x in f.center),f.material_index,c)
            if key=='color':
                colors[str(f.index)]=c.tolist()
                want=(it+(f.center.x<0))%3 if not f.material_index else 2
                assert c[want]>.97 and sum(c[:3])<1.03
                assert abs(c[3]-(.7 if f.material_index else 1.))<=1/255
            else:
                assert c[0]==f.material_index
        bpy.data.images.remove(im)
    assert atlas['transparent'] and atlas['intensity']==3.
    report.append({'iteration':it,'uv':colors,'intensity':atlas['intensity'],'channels':list(atlas['maps'])})
capture.close()
(home/'tests/surface_uv.json').write_text(json.dumps(report,indent=2),'utf8')
print('PASS')
