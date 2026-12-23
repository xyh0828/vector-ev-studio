"""Run in a background test copy to validate real Cycles worker and inspect PNG data."""
import json
import pathlib
import runpy
import sys
import time
import base64
import bpy
import numpy as np
home=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(home/'blender'))
import capture
work=home/'work'
capture.initialize()
assert 'surface' not in capture.snapshot()
summary=[]
for action in ['install','change','restore']:
    start=time.monotonic()
    runpy.run_path(str(home/'tests/surface_demo.py'),init_globals={'action':action})
    packets=[]
    while time.monotonic()-start<90:
        delta=capture.poll()
        if delta:
            packets.append(delta)
            print(action,len(delta['parts']),delta.get('surface'),flush=True)
            if delta.get('surface',{}).get('status') in {'ready','clear','error'}:break
        time.sleep(.08)
    status=delta['surface']
    assert status['status']==('clear' if action=='restore' else 'ready'),status
    record={'action':action,'seconds':round(time.monotonic()-start,3),'status':status}
    if action!='restore':
        atlas=delta['atlases'][0]
        assert set(atlas['maps'])=={'color','pbr','normal'}
        assert set(atlas['geometry'])=={'Bonnet','Deck'}
        for k,uv in atlas['uvs'].items():
            assert len(base64.b64decode(uv))*3==len(base64.b64decode(atlas['geometry'][k]['position']))*2
        for channel,b64 in atlas['maps'].items():
            path=work/f'{action}_{channel}.png'
            path.write_bytes(base64.b64decode(b64))
            im=bpy.data.images.load(str(path))
            im.colorspace_settings.name='Non-Color'
            data=np.empty((1024,1024,4),np.float32)
            im.pixels.foreach_get(data.ravel())
            mask=data[:,:,3]>.9
            rgb=data[mask,:3]
            record[channel]={'min':rgb.min(axis=0).tolist(),'max':rgb.max(axis=0).tolist()}
            if channel=='color':
                assert len(rgb)>400000
                record['mean']=rgb.mean(axis=0).tolist()
            if channel=='pbr':
                assert np.any((rgb[:,1]>.30)&(rgb[:,1]<.32)&(rgb[:,2]>.26)&(rgb[:,2]<.28))
            bpy.data.images.remove(im)
        if summary: assert abs(summary[0]['mean'][0]-record['mean'][0])>.1
        assert capture.snapshot()['atlases'][0]['id']==atlas['id']
        time.sleep(.25)
        again=capture.poll()
        assert not again or not again.get('surface')
    (work/f'surface_{action}.json').write_text(json.dumps(packets),'utf8')
    summary.append(record)
capture.close()
(home/'tests/surfaces_record.json').write_text(json.dumps(summary,indent=2),'utf8')
print('PASS',summary)
