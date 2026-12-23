"""Compare 881 transformed Blender meshes to Three.js after design changes.

Blender -b 01_Blender/EV_Complete.blend --python-exit-code 1 -P 07_Engineering/tests/compare_geometry.py
"""
import json
from pathlib import Path
import subprocess,sys
import bpy

base=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'blender'))
import geometry

assert Path(bpy.data.filepath)==base.parent/'01_Blender/EV_Complete.blend'
result=[]
cases=json.loads(subprocess.check_output(['node.exe', str(base/'tests/geometry_reference.mjs')],
                                          cwd=base, creationflags=subprocess.CREATE_NO_WINDOW))

def world(o):
    # Hidden modules are excluded from depsgraph evaluation; their matrix_world
    # is a stale cache. Recompose their real placement from parent transforms.
    if o.hide_viewport:
        return world(o.parent) @ o.matrix_parent_inverse @ o.matrix_basis
    return o.matrix_world

try:
    for p,reference in cases:
        geometry.apply(p)
        errors={}
        hidden=0
        depsgraph=bpy.context.evaluated_depsgraph_get()
        assert len(reference)==881
        for name,(target,omitted) in reference.items():
            obj=bpy.data.objects[name]
            assert obj.hide_render==obj.hide_viewport==omitted,name
            hidden+=int(omitted)
            if obj.modifiers:
                obj=obj.evaluated_get(depsgraph)
            M=world(obj)
            coords=list(zip(*(M @ v.co for v in obj.data.vertices)))
            actual=[f(c) for f in (min,max) for c in coords]
            errors[name]=max(abs(a-b) for a,b in zip(target,actual,strict=True))
        largest=max(errors,key=errors.get)
        assert errors[largest]<1e-6,(largest,errors[largest])
        result.append(dict(parameters=p,meshes=len(errors),hidden=hidden,max_error_m=errors[largest],object=largest))
        print('Mesh agreement',len(errors),'maximum error (m)',errors[largest],largest)
    (base/'tests/mesh_comparison.json').write_text(json.dumps(result,indent=2),'utf8')
finally:
    geometry.close()
