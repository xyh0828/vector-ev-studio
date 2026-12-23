import bpy, json, pathlib, geometry, time,math
base=pathlib.Path(__file__).resolve().parents[1]
scene=bpy.context.scene
objects=scene.objects
mat=bpy.data.materials['EV_Pearl']
paint=mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color']
probe='EV_Live_Lidar'
backup=base/'work/probe_before.json'
if action=='edit':
    assert not objects.get(probe)
    backup.write_text(json.dumps({'paint':list(paint.default_value),'diffuse':list(mat.diffuse_color),'loc':list(objects['Battery_System'].location)}))
    ui=scene.ev_live
    ui.wheelbase=2.91
    ui.modules='10'
    ui.layout='dual'
    ui.open=0
    ui.front=180
    ui.ratio='7.8'
    paint.default_value=(.78,.152,.035,1)
    mat.diffuse_color=paint.default_value
    bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=.117,depth=.094,location=(.028,0,1.512))
    ob=bpy.context.object
    ob.name=probe
    body=bpy.data.materials.new('EV_Live_PodFinish')
    body.use_nodes=True
    body.diffuse_color=(.015,.04,.065,1)
    bsdf=body.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=body.diffuse_color
    bsdf.inputs['Metallic'].default_value=.67
    bsdf.inputs['Roughness'].default_value=.27
    ob.data.materials.append(body)
    bevel=ob.modifiers.new('Shoulder','BEVEL')
    bevel.width=.018
    bevel.segments=4
elif action=='reshape':
    obj=objects[probe]
    obj.name='EV_Live_RoofSensor'
    obj.location.x=.19
    for vertex in obj.data.vertices:vertex.co.y*=1.45
    obj.data.update()
    objects['Battery_System'].location.x+=.018
elif action=='restore':
    old=json.loads(backup.read_text())
    paint.default_value=old['paint'];mat.diffuse_color=old['diffuse']
    objects['Battery_System'].location.x=old['loc'][0]
    item=objects.get(probe) or objects.get('EV_Live_RoofSensor')
    if item:bpy.data.objects.remove(item,do_unlink=True)
elif action.startswith('shot'):
    win=bpy.context.window_manager.windows[0]
    area=next(a for a in win.screen.areas if a.type=='VIEW_3D')
    with bpy.context.temp_override(window=win,area=area):
        bpy.ops.screen.screenshot(filepath=str(base/'evidence'/(action+'.png')))
elif action=='view':
    for a in bpy.context.screen.areas:
        if a.type=='VIEW_3D':
            region=a.spaces.active
            region.show_region_ui=True
            region.region_3d.view_camera_zoom=6
            side=next(r for r in a.regions if r.type=='UI')
            with bpy.context.temp_override(window=bpy.context.window_manager.windows[0],area=a,region=side):
                print('EV UI',side.width,side.is_property_readonly("active_panel_category"),side.active_panel_category)
                if not side.is_property_readonly("active_panel_category"):side.active_panel_category='EV Live'
            print('sidebar properties',[(pr.identifier,pr.is_readonly) for pr in side.bl_rna.properties if 'category' in pr.identifier or 'panel' in pr.identifier])
elif action=='close_test':
    assert not bpy.data.is_dirty,'Unsaved changes in live scene'
    assert not objects.get('EV_Live_RoofSensor')
    def stop_trial():
        if not bpy.data.is_dirty:bpy.ops.wm.quit_blender()
    bpy.app.timers.register(stop_trial,first_interval=1)
elif action!='check':raise ValueError(action)
report=geometry.inspect()
report['file']=bpy.data.filepath
report['x']=objects['Battery_System'].location.x
report['time']=time.time()
report['paint']=list(paint.default_value)
(base/'work'/('probe_'+action+'.json')).write_text(json.dumps(report,indent=2),'utf8')
print(report)
