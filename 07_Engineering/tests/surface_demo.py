"""Edit a test copy in Blender, execute via runpy.run_path(...,init_globals={'action':'install'|'change'|'restore'})."""
import bpy
import numpy as np

name = 'EV · Circuit / 01'
parts = [bpy.data.objects[k] for k in ['Bonnet','Deck']]
pattern = 'EV · Circuit Stripe'
base = bpy.data.materials['EV_Pearl']
rgb = next(n for n in base.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color']
if action=='install':
    assert not bpy.data.materials.get(name)
    assert not bpy.data.images.get(pattern)
    assert all(p.active_material.name=='EV_Pearl' for p in parts)
    mat = parts[0].active_material.copy()
    mat.name = name
    mat['old_color'] = tuple(rgb.default_value)
    mat['old_viewport'] = tuple(base.diffuse_color)
    rgb.default_value = (.011,.052,.118,1)
    base.diffuse_color = rgb.default_value
    mat.diffuse_color = (.015,.42,.58,1)
    for p in parts: p.active_material = mat
    ng = mat.node_tree
    nodes,link = ng.nodes,ng.links.new
    def add(kind,loc):
        node = nodes.new('ShaderNode'+kind)
        node.location = loc
        return node
    tex = add('TexCoord',(-1300,120))
    mapping = add('Mapping',(-1110,110))
    link(tex.outputs['Generated'],mapping.inputs['Vector'])
    image = bpy.data.images.new(pattern,512,512,alpha=False)
    y,x = np.mgrid[0:512,0:512]/512
    dist = abs(y-.5)
    pixels = np.ones((512,512,4),np.float32)
    pixels[:,:,:3] = (.073,.19,.29)
    pixels[dist<.125,:3] = (.95,.99,1.)
    pixels[dist<.115,:3] = (.1,.75,.85)
    pixels[dist<.023,:3] = (.073,.19,.29)
    pixels[(dist>.147)&(dist<.166),:3] = (1,.35,.12)
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()
    art = add('TexImage',(-880,210))
    art.image = image
    link(mapping.outputs[0],art.inputs['Vector'])
    noise = add('TexNoise',(-875,-125))
    link(mapping.outputs[0],noise.inputs['Vector'])
    noise.inputs['Scale'].default_value = 24
    noise.inputs['Detail'].default_value = 4.0
    tint = add('HueSaturation',(-545,300))
    link(art.outputs['Color'],tint.inputs['Color'])
    mix = add('MixRGB',(-300,240))
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Fac'].default_value = .4
    link(tint.outputs[0],mix.inputs[1])
    link(noise.outputs['Fac'],mix.inputs[2])
    bump = add('Bump',(-300,-40))
    bump.inputs['Strength'].default_value=.18
    bump.inputs['Distance'].default_value=.002
    link(noise.outputs['Fac'],bump.inputs['Height'])
    bsdf = next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = .31
    bsdf.inputs['Metallic'].default_value = .27
    link(mix.outputs[0],bsdf.inputs['Base Color'])
    link(bump.outputs[0],bsdf.inputs['Normal'])
elif action=='change':
    tint = next(n for n in bpy.data.materials[name].node_tree.nodes if n.type=='HUE_SAT')
    tint.inputs['Hue'].default_value=.03
elif action=='restore':
    rgb.default_value = bpy.data.materials[name]['old_color']
    base.diffuse_color = bpy.data.materials[name]['old_viewport']
    for p in parts:
        assert p.active_material.name==name
        p.active_material = bpy.data.materials['EV_Pearl']
    bpy.data.materials.remove(bpy.data.materials[name])
    bpy.data.images.remove(bpy.data.images[pattern])
else: raise ValueError(action)
bpy.context.view_layer.update()
