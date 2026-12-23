"""Blender main-thread commands for the EV 01 workspace."""
import bpy,os,time,json,pathlib,traceback,math
from bpy.props import FloatProperty, IntProperty, EnumProperty
import geometry,capture,realtime,motion
BASE=pathlib.Path(__file__).resolve().parents[1]
LIVE=BASE/'projects/EV_Live.blend'
RUN=BASE/'runtime'
PARAMS=json.loads((BASE.parent/'04_Simulation/Parameters/defaults.json').read_text('utf8'))
PARAMS['open']=0.0
parameters={}
state={}
revision=0
sequence=0
next_edit=0
ready=False
pause=False
last_error=''
def active():
    return pathlib.Path(bpy.data.filepath).resolve()==LIVE.resolve() and 'EV_ROOT' in bpy.data.objects
def publish(payload):
    global sequence
    sequence+=1
    f=RUN/f'event-{sequence:09}.json'
    tmp=f.with_suffix('.part')
    tmp.write_text(json.dumps(payload,ensure_ascii=False,allow_nan=False,separators=(',',':')),'utf8')
    os.replace(tmp,f)
def info(source):
    return dict(type='state',rev=revision,p=parameters,measured=state,source=source)
def change(self,ctx):
    global next_edit
    if ready and not pause: next_edit=time.monotonic()+.18
class EVControls(bpy.types.PropertyGroup):
    wheelbase:FloatProperty(name='轴距 · m',min=2.89,max=3.01,precision=3,step=1,update=change)
    trackF:FloatProperty(name='前轮距 · m',min=1.59,max=1.65,precision=3,step=1,update=change)
    trackR:FloatProperty(name='后轮距 · m',min=1.6,max=1.66,precision=3,step=1,update=change)
    radius:FloatProperty(name='滚动半径 · m',min=.33,max=.36,precision=3,step=1,update=change)
    clearance:FloatProperty(name='离地间隙 · m',min=.12,max=.17,precision=3,step=1,update=change)
    modules:EnumProperty(name='电池模组',items=[(str(i),str(i)+' 组','') for i in (8,10,12)],update=change)
    layout:EnumProperty(name='电芯排列',items=[('single','单列 18 芯',''),('dual','双列 2 × 9 芯','')],update=change)
    ratio:EnumProperty(name='总减速比',items=[('7.8','7.8',''),('9','9.0',''),('10.5','10.5','')],update=change)
    front:IntProperty(name='前电机 · kW',min=105,max=185,step=5,update=change)
    rear:IntProperty(name='后电机 · kW',min=165,max=260,step=5,update=change)
    steering:IntProperty(name='方向盘 · °',min=-540,max=540,update=change)
    open:FloatProperty(name='舱门开度',min=0,max=1,subtype='FACTOR',update=change)
keys=tuple(EVControls.__annotations__)
class EVPanel(bpy.types.Panel):
    bl_label='EV 01  |  双向同步'
    bl_idname='EV_PT_live'
    bl_space_type='VIEW_3D'
    bl_region_type='UI'
    bl_category='EV Live'
    def draw(self,context):
        col=self.layout.column(align=True)
        col.label(text='工程版 · 已连接' if ready else '工程版 · 未连接',icon='LINKED')
        for k in keys:
            if k in ('modules','front','steering'):col.separator()
            col.prop(context.scene.ev_live,k,slider=(k=='open'))
        col.separator()
        col.label(text=f'版本 {revision}   |   {parameters.get("capacity",0):.2f} kWh')
        if last_error:col.label(text=last_error[:54],icon='ERROR')
def header_button(self,context):
    if ready and active():
        self.layout.popover(panel='EV_PT_live',text='EV Live',icon='LINKED')
def reflect(p):
    global pause
    pause=True
    try:
        ui=bpy.context.scene.ev_live
        for k in keys:
            value=p[k]
            if k in ('modules','ratio'):value=f'{value:g}'
            elif k in ('front','rear','steering'):value=round(value)
            setattr(ui,k,value)
    finally:pause=False
def from_panel():
    ui=bpy.context.scene.ev_live
    p=dict(parameters)
    for k in keys:
        val=getattr(ui,k)
        if k=='ratio':val=float(val)
        elif k=='modules':val=int(val)
        elif isinstance(val,float):val=round(val,3)
        p[k]=val
    if p['modules']!=parameters['modules']:
        p['capacity']*=p['modules']/parameters['modules']
    return p
def flush_edits():
    delta=capture.poll()
    if delta and (delta['parts'] or delta['removed'] or delta.get('surface') or delta.get('atlases')):
        publish(dict(type='patch',patch=delta,source='Blender'))
def apply(p,source):
    global state,parameters,revision,last_error
    if bpy.context.mode!='OBJECT':raise ValueError('请退出 Blender 编辑模式，再同步车辆参数')
    if p['wheelbase']-2*p['radius']<=2.078 or 2*p['radius']>=.765+p['clearance']-.14:
        raise ValueError('轮罩间隙或电池安装空间不足')
    motion.restore()
    flush_edits()
    capture.before_apply()
    try:
        measured=geometry.apply(p)
        measured.pop('changed',None)
        new=dict(p)
        obj=bpy.data.objects['EV_ROOT']
        obj['ev_parameters']=json.dumps(new,separators=(',',':'),allow_nan=False)
        bpy.context.view_layer.update()
        state=measured
        parameters=new
        revision+=1
        reflect(p)
        last_error=''
    finally:capture.after_apply()
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':area.tag_redraw()
    publish(info(source))
def tick():
    global next_edit,last_error
    if not active():
        publish({'type':'error','message':'工程窗口已切换文件。请关闭此工程窗口，再双击启动。'})
        return None
    try:
        if next_edit and time.monotonic()>=next_edit:
            next_edit=0
            apply(from_panel(),'Blender')
        if bpy.context.mode=='OBJECT':flush_edits()
    except Exception as e:
        traceback.print_exc()
        if str(e)!=last_error:
            last_error=str(e)
            publish(dict(type='error',message=last_error))
    return .09
def start():
    global ready,parameters,state,revision
    if ready:return
    if not active():raise ValueError('工作文件不是 EV_Live.blend')
    for c in (EVControls,EVPanel):bpy.utils.register_class(c)
    bpy.types.Scene.ev_live=bpy.props.PointerProperty(type=EVControls)
    obj=bpy.data.objects['EV_ROOT']
    parameters=json.loads(obj['ev_parameters']) if 'ev_parameters' in obj else dict(PARAMS)
    geometry.initialize()
    capture.initialize()
    realtime.start()
    reflect(parameters)
    state=geometry.inspect()
    state.pop('changed',None)
    revision=1
    ready=True
    bpy.types.VIEW3D_HT_header.append(header_button)
    bpy.app.timers.register(tick,first_interval=.2)
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            v=area.spaces.active
            v.overlay.show_overlays=False
            v.shading.color_type='MATERIAL'
            v.region_3d.view_perspective='CAMERA'
            v.region_3d.view_camera_zoom=10
    print('EV_LIVE_OK',os.getpid())
def report():
    if not active():raise RuntimeError('工程窗口不是 EV_Live.blend')
    flush_edits()
    state.update(geometry.inspect());state.pop('changed',None)
    publish({**info('Blender'),'type':'snapshot','patch':capture.snapshot()})
def command(req):
    if not ready or not active():raise RuntimeError('请使用工程版专用 Blender 窗口')
    op=req['op']
    if op=='pull':
        report()
        return
    if req.get('rev')!=revision or next_edit:
        report()
        raise ValueError('参数已在另一端更新，已重新读取。请检查后再操作。')
    if op=='push':
        p={**parameters,**req['values']}
        apply(p,'Web')
        return
    if bpy.context.mode!='OBJECT':raise ValueError('请切回物体模式再保存或渲染')
    flush_edits()
    path=pathlib.Path(req['file']).resolve()
    if path.parent not in (BASE/'projects',RUN) or path.suffix!='.blend':
        raise ValueError('保存目录无效')
    if path!=LIVE and path.exists():raise FileExistsError(path)
    if 'FINISHED' not in bpy.ops.wm.save_as_mainfile(filepath=str(path),copy=path!=LIVE,compress=True):
        raise RuntimeError('Blender 保存失败')
    if op in ('save','variant'):
        path.with_suffix('.json').write_text(json.dumps(parameters,ensure_ascii=False,indent=2),'utf8')
