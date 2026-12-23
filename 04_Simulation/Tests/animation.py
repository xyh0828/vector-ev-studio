"""Blender -b 01_Blender/EV_Assembly.blend --python-exit-code 1 -P 04_Simulation/Tests/animation.py"""
import json
import math
import pathlib

import bpy
import numpy as np

base=pathlib.Path(__file__).resolve().parents[2]
scene=bpy.context.scene
parts=scene.objects
assert pathlib.Path(bpy.data.filepath)==base/'01_Blender/EV_Assembly.blend'
assert (scene.frame_start,scene.frame_end,scene.render.fps)==(1,624,24)
assert len(scene.timeline_markers)==7
scene.frame_set(1)
objects=parts['EV_ROOT'].children_recursive
first={o.name:o.matrix_world.copy() for o in objects}
for end in ('F','R'):
    for stage in [1,3]:
        a,b=(parts[f'{end}_Gear_{i}'] for i in (stage,stage+1))
        # Derive tooth count from the addendum diameter and nominal 4 mm module.
        for obj in [a,b]:
            tip=max(math.hypot(v.co.x,v.co.z) for v in obj.data.vertices)
            assert abs(2*tip/.004-2-obj['teeth'])<.001,(obj.name,tip)
        delta=a.matrix_world.translation-b.matrix_world.translation
        assert abs(delta.length-.002*(a['teeth']+b['teeth']))<1e-6,(a.name,delta)
        assert b['teeth']/a['teeth']==3

verts={}
for obj in objects:
    if obj.type=='MESH':
        xyz=np.empty(len(obj.data.vertices)*3,np.float32)
        obj.data.vertices.foreach_get('co',xyz)
        verts[obj]=xyz.reshape(-1,3)
camera=scene.camera
projection=camera.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(),x=1920,y=1080)
margin=1
max_angle_error=0
max_advance=0
positions={}
for f in range(1,626):
    scene.frame_set(f)
    # Complete the 624-frame loop by evaluating the key just after the end.
    active_intervals=min(f-1,120)+min(max(0,f-301),228)+max(0,f-585)
    target=math.tau*active_intervals/388
    for end in ('F','R'):
        for name in ['Wheel_'+end+'L','Wheel_'+end+'R','Shaft_'+end+'L','Shaft_'+end+'R',
                     'Rotor_'+end+'L','Rotor_'+end+'R',end+'_Output_Spin',end+'_Layshaft_Spin',end+'_Motor_Spin']:
            angle=parts[name].rotation_euler.y
            factor=9 if 'Motor' in name else -3 if 'Layshaft' in name else 1
            error=abs(angle-target*factor)
            assert error<1e-5,(f,name,angle,target*factor)
            max_angle_error=max(max_angle_error,error)
            if name in positions:
                max_advance=max(max_advance,abs(angle-positions[name]))
            positions[name]=angle
    view=projection@camera.matrix_world.inverted()
    count=0
    for obj,xyz in verts.items():
        assert obj.hide_render==obj.hide_viewport,(f,obj.name)
        if obj.hide_render:
            continue
        count+=1
        # Project all visible vertices, not a bounding box that rotates with the wheels.
        m=np.asarray(view@obj.matrix_world,dtype=np.float32)
        xyw=xyz@m[[0,1,3],:3].T+m[[0,1,3],3]
        assert np.min(xyw[:,2])>camera.data.clip_start,(f,obj.name)
        limit=float(np.max(np.abs(xyw[:,:2]/xyw[:,2:3])))
        assert limit<1,(f,obj.name,limit)
        # Reserve the upper left 486 x 156 px for the chapter labels.
        beneath_label=(xyw[:,0]<(486/960-1)*xyw[:,2]) & (xyw[:,1]>(1-156/540)*xyw[:,2])
        assert not np.any(beneath_label),(f,obj.name,'chapter overlap')
        margin=min(margin,(1-limit)/2)
    assert count>0,f
assert max_advance<math.pi/18,max_advance
max_travel=max((obj.matrix_world.translation-first[obj.name].translation).length for obj in objects)
max_change=max(abs(obj.matrix_world[i][j]-first[obj.name][i][j]) for obj in objects for i in range(3) for j in range(3))
assert max_travel<1e-5 and max_change<1e-5,(max_travel,max_change)
result=dict(frame_count=scene.frame_end,seconds=scene.frame_end/scene.render.fps,mesh_count=len(verts),
            minimum_projected_edge_margin_fraction=margin,
            max_angle_error_rad=max_angle_error,max_pinion_step_degrees=math.degrees(max_advance),
            max_loop_origin_drift_m=max_travel,max_loop_basis_element_change=max_change)
output=json.dumps(result,indent=2)
print(output)
(base/'04_Simulation/Tests/animation_result.json').write_text(output+'\n',encoding='utf8')
