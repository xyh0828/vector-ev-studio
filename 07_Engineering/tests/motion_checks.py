"""Run in a background Blender loaded with EV_Complete.blend."""
import json
from pathlib import Path
import statistics,subprocess,sys,time
import bpy
base=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'blender'))
import geometry,motion,capture
scene=bpy.context.scene
assert Path(bpy.data.filepath)==base.parent/'01_Blender/EV_Complete.blend'
scene.frame_set(138)
scene.frame_end=149
scene.render.fps=30
scene.render.fps_base=1.001

def signature():
    return [scene.frame_current,scene.frame_subframe,scene.frame_end,scene.render.fps,scene.render.fps_base]

def baseline():
    return {o.name:(tuple(tuple(row) for row in o.matrix_basis),o.data and o.type=='MESH' and motion._coords(o.data).tobytes()) for o in scene.objects}

cases=json.loads(subprocess.check_output(['node.exe',str(base/'tests/motion_reference.mjs')],cwd=base,creationflags=subprocess.CREATE_NO_WINDOW))
motion.start()
results=[]
original=signature()
try:
    for case in cases:
        p=case['p']
        geometry.apply(p)
        capture.initialize()
        first=capture.snapshot()
        before=baseline()
        times=[]
        errors={}
        angles={}
        for index,test in enumerate(case['frames']):
            packet=test['d']
            start=time.perf_counter()
            read=motion.apply(packet)
            times.append((time.perf_counter()-start)*1000)
            assert read['frame']==packet['frame']
            assert scene.render.fps==24 and scene.render.fps_base==1
            assert scene.frame_current==packet['frame']
            assert read['actual'].keys()==test['rot'].keys()
            for key,expected in test['rot'].items():
                q=read['actual'][key]
                err=min(max(abs(x+f*y) for x,y in zip(q,expected)) for f in (1,-1))
                angles[key]=max(angles.get(key,0),err)
            graph=bpy.context.evaluated_depsgraph_get()
            for name,expected in test['bounds'].items():
                o=scene.objects[name].evaluated_get(graph)
                M=o.matrix_world
                coords=list(zip(*(M @ v.co for v in o.data.vertices)))
                actual=[f(c) for f in (min,max) for c in coords]
                errors[name]=max(errors.get(name,0),max(abs(a-b) for a,b in zip(actual,expected,strict=True)))
            if index in (0,5,24,27):
                patch=capture.snapshot()
                assert patch==first,([x['id'] for x in patch['parts'] if x not in first['parts']],patch['removed'])
            if index==24 and case['bump']=='single':
                dst=base/'work/motion_clean_copy.blend'
                saved=bpy.ops.wm.save_as_mainfile(filepath=str(dst),copy=True,compress=True)
                assert 'FINISHED' in saved
                assert scene.frame_current==25
                assert motion._last==packet
                assert capture.snapshot()==first
        print('TEST',case['bump'],p['ratio'],sorted(errors.items(),key=lambda t:-t[1])[:5],max(angles.values()),'median',statistics.median(times))
        assert max(angles.values())<1e-6,angles
        assert max(errors.values())<1e-6,errors
        motion.restore()
        assert signature()==original
        after=baseline()
        assert before==after,[k for k in before if before[k]!=after[k]]
        assert capture.snapshot()==first
        capture.close()
        results.append(dict(steering=p['steering'],ratio=p['ratio'],bump=case['bump'],slow=case['slow'],
                           packets=len(times),objects=len(angles),frames=[f['d']['frame'] for f in case['frames']],
                           meshes=len(errors),max_mesh_error_m=max(errors.values()),max_quaternion_error=max(angles.values()),
                           median_ms=statistics.median(times),max_ms=max(times)))
    invalid={**packet,'frame':0}
    try:motion.apply(invalid)
    except ValueError as exc:
        assert '帧号' in str(exc)
    else:raise AssertionError('Invalid frame accepted')
    assert signature()==original
    # The background scene is disposable. Deleting a controlled object must
    # still restore the frame, fps and all of the remaining object's angles.
    motion.apply(cases[0]['frames'][8]['d'])
    bpy.data.objects.remove(scene.objects['Wheel_FL'],do_unlink=True)
    try:motion.restore()
    except ValueError as exc:
        assert 'Wheel_FL' in str(exc)
    else:raise AssertionError('Deleted component was not reported')
    assert signature()==original
    assert not motion._parts and not motion._basis
    assert tuple(scene.objects['F_Motor_Spin'].rotation_euler)==(0,0,0)
    (base/'tests/motion_checked.json').write_text(json.dumps(results,indent=2),'utf8')
    print('EV_MOTION_VERIFIED',sum(r['packets'] for r in results))
finally:
    motion.restore()
    capture.close()
    geometry.close()
