"""EV 01. Driveline, pack, thermal circuits and suspension. SI, +X nose, +Y left, +Z up."""
from math import sin, cos, tau, pi, radians, tan, acos
from mathutils import Vector
import bpy

origins = {}
materials = {}


def palette():
    for key, rgb, metal, rough in [
        ('Slab','2B4253',.68,.31), ('Black','121C28',.31,.44),
        ('Steel','9BADBC',.77,.30), ('Alloy','CEDBE3',.83,.24),
        ('Graphite','435668',.70,.37), ('Copper','E37B35',.81,.26),
        ('Anode','52B7C9',.57,.27), ('Ice','D8E9F4',.26,.31),
        ('Cell','448DA7',.48,.32), ('Cool','019ED1',.21,.31),
        ('Amber','FF791E',.14,.32), ('Red','D44626',.35,.28),
        ('Board','086F67',.3,.36), ('Gold','C8A76D',.7,.28)]:
        mat=bpy.data.materials.new('Tech_'+key)
        mat.diffuse_color=tuple((int(rgb[i:i+2],16)/255)**2.2 for i in (0,2,4))+(1,)
        p=mat.node_tree.nodes['Principled BSDF'].inputs
        p['Base Color'].default_value=mat.diffuse_color
        p['Metallic'].default_value=metal
        p['Roughness'].default_value=rough
        materials[key]=mat


def place(parent,name,zh,pos=(0,0,0),mesh=None,**tags):
    ob=bpy.data.objects.new(name,mesh)
    assert ob.name==name, name
    bpy.context.scene.collection.objects.link(ob)
    ob['zh']=zh
    for k,v in tags.items():
        ob[k]=v
    origins[ob]=Vector(pos)
    if parent:
        ob.parent=parent
    ob.location=origins[ob]-origins.get(parent,Vector())
    if mesh is None:
        ob.empty_display_size=.035
        ob.empty_display_type='PLAIN_AXES'
    return ob


class Shape:
    """Build detail groups in a single mesh, preserving a separate pivot for every moving part."""
    def __init__(self):
        self.v=[]
        self.f=[]
        self.smooth=[]

    def face(self,loop,smooth=False):
        self.f.append(tuple(loop))
        self.smooth.append(smooth)

    def loft(self,rings,side=True,closed=False):
        n=len(rings[0])
        k=len(self.v)
        for row in rings:
            self.v.extend(row)
        if not closed:
            self.face(range(k+n-1,k-1,-1))
            self.face(range(len(self.v)-n,len(self.v)))
        for j in range(len(rings)-1+closed):
            p=k+j*n
            q=k+((j+1)%len(rings))*n
            for i in range(n):
                h=(i+1)%n
                self.face((p+i,p+h,q+h,q+i),side)

    def box(self,pos,dims,b=.003):
        x,y,z=pos
        a,c,h=[d/2 for d in dims]
        if b:
            assert b<min(a,c) and b*.45<h,(pos,dims,b)
        rim=[]
        steps=3 if b else 1
        for i,(sx,sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for j in range(steps):
                t=(i+j/(steps-1))*pi/2 if b else i*pi/2
                rim.append((sx*(a-b),sy*(c-b),cos(t),sin(t)))
        bands=[(-h,b*.55),(-h+b*.45,b),(h-b*.45,b),(h,b*.55)] if b else [(-h,0),(h,0)]
        self.loft([[(x+u+f*r,y+v+g*r,z+w) for u,v,f,g in rim] for w,r in bands],False)
        return self

    def tube(self,path,r,n=10):
        pts=list(map(Vector,path))
        rings=[]
        for i,p in enumerate(pts):
            t=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
            a=t.orthogonal().normalized() if i==0 else b.cross(t).normalized()
            b=t.cross(a)
            rings.append([p+r*(a*cos(tau*j/n)+b*sin(tau*j/n)) for j in range(n)])
        self.loft(rings)
        return self

    def bore(self,x,y,z,r,inner,length,n=48):
        self.loft([[(x+rad*cos(tau*i/n),y-d,z+rad*sin(tau*i/n)) for i in range(n)]
                   for rad,d in [(r,-length/2),(r,length/2),(inner,length/2),(inner,-length/2)]],False,True)
        return self

    def rod(self,x,y,z,r,length,n=32):
        return self.tube([(x,y-length/2,z),(x,y+length/2,z)],r,n)

    def part(self,parent,name,zh,mat,pos=None,**tags):
        if pos is None:
            pos=tuple((min(a)+max(a))/2 for a in zip(*self.v))
        p=Vector(pos)
        data=bpy.data.meshes.new(name)
        data.from_pydata([Vector(v)-p for v in self.v],[],self.f)
        data.materials.append(materials[mat])
        data.polygons.foreach_set('use_smooth',self.smooth)
        data.update()
        return place(parent,name,zh,pos,data,**tags)


def box(p,id,zh,mat,loc,dims,b=.003,**tags):
    return Shape().box(loc,dims,b).part(p,id,zh,mat,**tags)


def wire(p,id,zh,mat,points,r,**tags):
    shape=Shape()
    line=[points[0]]
    for i,v in enumerate(points[1:-1],1):
        q=Vector(v)
        u=Vector(points[i-1])-q
        w=Vector(points[i+1])-q
        l=min(u.length*.35,w.length*.35,r*3)
        line.extend(q+l*(u.normalized()*(1-t/4)**2+w.normalized()*(t/4)**2) for t in range(5))
    line.append(points[-1])
    return shape.tube(line,r).part(p,id,zh,mat,**tags)


def battery(pack):
    box(pack,'Battery_Shield','底部抗冲击护板','Graphite',(0,0,.145),(2.02,1.36,.010),.008)
    Shape().box((0,0,.157),(2.01,1.346,.014),.009).part(pack,'Battery_Tray','承载下箱体','Steel')
    frame=Shape()
    for k in (-1,1):
        frame.box((0,k*.658,.237),(1.99,.028,.146))
        frame.box((k*.995,0,.237),(.025,1.32,.146))
    frame.part(pack,'Battery_Frame','挤压铝合金周框','Slab')
    box(pack,'Battery_Cooling','电池液冷板','Anode',(0,0,.171),(1.947,1.275,.014),.006,
        desc='热量通过电芯底部导热层传到冷板，经水乙二醇循环带走。')
    lanes=Shape()
    for j in range(14):
        y=(j-6.5)*.088
        lanes.tube([(-.961,y,.178),(.961,y,.178)],.0035,8)
    lanes.part(pack,'Battery_Channels','冷板并行支路','Cool')
    for side,kind in [(1,'In'),(-1,'Out')]:
        Shape().tube([(.96,side*.53,.171),(1.068,side*.53,.171)],.013).part(
            pack,'Battery_'+kind,'冷却液入口' if side==1 else '冷却液出口','Cool' if side==1 else 'Gold')
    lid=place(pack,'Battery_Lid','电池包上盖',(0,0,.318),cover=True)
    box(lid,'Battery_Lid_Skin','上盖隔热密封层','Slab',(0,0,.316),(2.01,1.34,.009),.008)
    ribs=Shape()
    bolts=Shape()
    for k in (-1,1):
        for i in range(6):
            x=.31*(i-2.5)
            ribs.box((x,k*.312,.3217),(.285,.58,.003),.003)
            ribs.box((x,k*.312,.324),(.24,.006,.0016),0)
        for j in range(25):
            x=(j-12)*.08
            bolts.tube([(x,k*.656,.320),(x,k*.656,.325)],.006,6)
    ribs.part(lid,'Lid_Stamping','上盖冲压筋','Graphite')
    bolts.part(lid,'Lid_Studs','密封螺栓','Alloy')
    first=None
    for i in range(12):
        x=.31*(i//2-2.5)
        y=.312 if i%2==0 else -.312
        code=f'{i+1:02d}'
        mod=place(pack,'Battery_Module_'+code,'电池模组 '+code,(x,y,.24),
                  desc='18 串 1 并。单模组标称电压 66.6 V，容量 135 Ah。',moduleIndex=i)
        Shape().box((x,y,.184),(.302,.595,.008),.005).box((x-.147,y,.243),(.008,.595,.112),.002).box(
            (x+.147,y,.243),(.008,.595,.112),.002).part(mod,'Cartridge_'+code,'模组约束框 '+code,'Graphite')
        terminals=Shape()
        copper=Shape()
        relief=Shape()
        for j in range(18):
            yc=y+(j-8.5)*.032
            pos=(x,yc,.24)
            idc='Battery_Cell_'+code+'_'+f'{j+1:02d}'
            zh='方形电芯 '+code+' · '+f'{j+1:02d}'
            if first is None:
                first=box(mod,idc,zh,'Cell',pos,(.282,.029,.104),.004,cellIndex=j,
                          desc='3.7 V · 135 Ah。电芯串联提高模组电压，壳体底面通过导热界面接入液冷板。')
            else:
                place(mod,idc,zh,pos,first.data,cellIndex=j,desc=first['desc'])
            for k in (-1,1):
                terminals.box((x+k*.103,yc,.295),(.037,.018,.006),0)
            relief.box((x,yc,.2926),(.041,.012,.001),0)
            if j<17:
                copper.box((x+.103*(-1)**j,yc+.016,.300),(.026,.045,.004),0)
        terminals.part(mod,'Tabs_'+code,'电芯极柱 '+code,'Alloy')
        copper.part(mod,'Bus_'+code,'模组铜汇流排 '+code,'Copper')
        relief.part(mod,'Vent_'+code,'防爆阀 '+code,'Ice')
        for k in (-1,1):
            box(mod,'Compression_'+code+('A' if k==1 else 'B'),'端部压板 '+code,'Steel',
                 (x,y+k*.291,.241),(.284,.012,.105))
    bars=Shape()
    for i in range(6):
        x=.31*(i-2.5)-.103
        bars.box((x,0,.300),(.026,.09,.004),0)
        if i<5:
            ys=(-1)**(i+1)*.584
            bars.box((x+.155,ys,.306),(.337,.018,.004),0)
            for via in (x,x+.31):
                bars.box((via,ys,.301),(.026,.018,.006),0)
    bars.part(pack,'Battery_Bridges','模组间高压桥接排','Copper')
    box(pack,'BMS','电池管理系统','Board',(-.957,0,.273),(.047,.81,.047),.006,
        desc='采集单体电压与温度，估计荷电状态，并提供充放电功率边界。')
    chips=Shape()
    for j in range(12):
        chips.box((-.957,.065*(j-5.5),.299),(.029,.036,.006),.002)
    chips.part(pack,'BMS_Sampling','电压采集与均衡控制器','Black')
    sensors=Shape()
    for j in range(6):
        for k in (-1,1):
            sensors.box(((j-2.5)*.31,k*.102,.295),(.016,.012,.004),.002)
    sensors.part(pack,'Pack_NTC','模组温度传感器','Gold')
    for name,y,label,mat in [('Positive',.269,'主正接触器','Graphite'),('Negative',.111,'主负接触器','Graphite'),
                             ('Fuse',-.051,'直流熔断器','Ice'),('Service',-.226,'维修开关','Amber'),
                             ('Connector',-.42,'高压连接器','Amber')]:
        box(pack,'Pack_'+name,label,mat,(.956,y,.247),(.046,.127,.105),.008)
    fasteners=Shape()
    for k in (-1,1):
        for i in range(8):
            x=(i-3.5)*.267
            fasteners.tube([(x,k*.658,.151),(x,k*.658,.173)],.012,6)
    fasteners.part(pack,'Pack_Bolts','下壳安装点','Steel')


def gear(group,code,i,x,y,z,n):
    """20° involute flank; entire tooth count is baked into the mesh so a center pivot is preserved."""
    m=.004
    r=n*m/2
    rb=r*cos(radians(20))
    root=r-1.25*m
    tip=r+m
    def roll(radius):
        t=acos(rb/radius)
        return tan(t)-t
    width=pi/(2*n)+roll(r)-.00085
    angles=[(-pi/n,root),(-width-.003,root)]
    for j in range(6):
        v=max(root,rb)+(tip-max(root,rb))*j/5
        angles.append((-width+roll(v),v))
    angles.extend([(-a,h) for a,h in reversed(angles[1:])])
    phase=pi/n if i in (2,4) else 0
    outline=[(x+h*cos(tau*k/n+phase+a),z+h*sin(tau*k/n+phase+a)) for k in range(n) for a,h in angles]
    web=Shape()
    web.loft([[(vx,y+dy,vz) for vx,vz in outline] for dy in (.014,-.014)],False)
    title=['电机轴主动齿轮','一级从动齿轮','中间轴主动齿轮','差速器主减齿轮'][i-1]
    obj=web.part(group,code+'_Gear_'+str(i),title+' · '+str(n)+' 齿','Steel' if n==18 else 'Gold',(x,y,z),
                 teeth=n,gearStage=i,desc='模数 4 mm，压力角 20°。18 齿小轮与 54 齿大轮外啮合，级间传动比为 3。')
    if n>18:
        shape=Shape()
        holes=Shape()
        for k in (-1,1):
            sy=y+k*.015
            shape.bore(x,sy,z,.089,.085,.002,40)
            shape.bore(x,sy,z,.038,.026,.002,36)
            for j in range(8):
                angle=tau*j/8
                holes.rod(x+.061*cos(angle),sy,z+.061*sin(angle),.012,.0025,16)
        shape.part(group,code+'_Gear_Web_'+str(i),'腹板加强圈','Alloy')
        holes.part(group,code+'_Gear_Plug_'+str(i),'腹板凹槽标记','Graphite')
    return obj


def drive(p,code,axle):
    z=.35
    x=axle-.288
    mid=axle-.144
    motor=place(p,code+'_Motor_Spin','永磁同步转子总成',(x,-.10,z),spin=9,
                desc='三相定子磁场牵引转子，输出经两级外啮合减速。')
    layshaft=place(p,code+'_Layshaft_Spin','双联中间轴',(mid,.128,z),spin=-3)
    output=place(p,code+'_Output_Spin','差速器壳体与输出齿圈',(axle,0,z),spin=1)
    gear(motor,code,1,x,.158,z,18)
    gear(layshaft,code,2,mid,.158,z,54)
    gear(layshaft,code,3,mid,.098,z,18)
    gear(output,code,4,axle,.098,z,54)
    Shape().rod(x,-.033,z,.015,.464).part(motor,code+'_Rotor_Axis','电机输出轴','Alloy')
    Shape().rod(mid,.128,z,.018,.146).part(layshaft,code+'_Intermediate','中间轴','Alloy')
    Shape().rod(x,-.095,z,.063,.216,48).part(motor,code+'_Rotor','转子叠片','Graphite')
    magnets=Shape()
    for j in range(10):
        a=tau*j/10
        magnets.rod(x+.063*cos(a),-.095,z+.063*sin(a),.008,.207,10)
    magnets.part(motor,code+'_Magnets','转子永磁体','Anode')
    stator=place(p,code+'_Stator','定子总成',(x,-.095,z))
    Shape().bore(x,-.095,z,.13,.106,.205,48).part(stator,code+'_Stator_Core','定子硅钢片','Steel')
    teeth=Shape()
    coils=Shape()
    for j in range(24):
        a=tau*j/24
        teeth.rod(x+.094*cos(a),-.095,z+.094*sin(a),.017,.207,8)
        u=cos(a+pi/24)
        v=sin(a+pi/24)
        for q in range(2):
            t=.095+.010*q
            coils.tube([(x+t*u,-.206,z+t*v),(x+t*u,.016,z+t*v)],.010,8)
            for dy in (-.206,.016):
                coils.tube([(x+.091*u,dy,z+.091*v),(x+.107*u,dy,z+.107*v)],.009,8)
    teeth.part(stator,code+'_Stator_Teeth','定子齿槽','Slab')
    coils.part(stator,code+'_Windings','三相铜绕组','Copper',desc='由逆变器供电，形成与永磁转子耦合的旋转磁场。')
    shell=place(p,code+'_Motor_Case','电机水冷壳体',(x,-.095,z),cover=True)
    Shape().bore(x,-.095,z,.143,.133,.251,48).part(shell,code+'_Jacket','电机水套','Graphite')
    ribs=Shape()
    for j in range(11):
        ribs.bore(x,-.205+j*.022,z,.148,.142,.005,36)
    ribs.part(shell,code+'_Ribs','电机壳加强肋','Steel')
    bearings=Shape()
    for k in (-1,1):
        bearings.bore(x,-.095+k*.238/2,z,.043,.0153,.024)
        bearings.bore(mid,.128+k*.058,z,.029,.0183,.014,24)
    bearings.part(p,code+'_Bearings','输入轴与中间轴轴承','Gold')
    caps=Shape()
    bolts=Shape()
    for k in (-1,1):
        sy=-.095+k*.128
        caps.bore(x,sy,z,.147,.044,.012,48)
        caps.bore(x,sy+k*.011,z,.067,.043,.014,36)
        for j in range(10):
            a=tau*j/10
            bolts.rod(x+.126*cos(a),sy+k*.008,z+.126*sin(a),.007,.012,6)
    caps.part(shell,code+'_Endbells','驱动端与非驱动端盖','Alloy')
    bolts.part(shell,code+'_Endbolts','端盖紧固件','Slab')
    box(p,code+'_Inverter','高压逆变器','Slab',(x,-.085,.548),(.311,.288,.092),.021,
        desc='将直流母线电压调制为三相交流电，回收时能量反向传递。')
    box(p,code+'_Inverter_Lid','功率模块密封盖','Steel',(x,-.085,.598),(.304,.282,.012),.010)
    pwm=Shape()
    for j in range(3):
        pwm.box((x+(j-1)*.09,-.089,.608),(.072,.171,.010),.006)
    pwm.part(p,code+'_SiC','三相功率模块散热片','Graphite')
    pins=Shape()
    for j in range(3):
        xj=x+.035*(j-1)
        pins.tube([(xj,-.20,.53),(xj,-.247,.53),(xj,-.247,.467),(xj,-.221,.467)],.010)
    pins.part(p,code+'_Phase','三相动力端子','Copper')
    # The outer gearbox plate is individually removable to expose both pairs.
    cover=place(p,code+'_Gear_Case','减速器外盖',(mid,.222,z),cover=True)
    box(cover,code+'_Gear_Plate','减速器铝盖','Steel',(mid,.215,z),(.435,.021,.256),.008)
    ribs=Shape()
    pins=Shape()
    for xx,rr in [(x,.062),(mid,.096),(axle,.061)]:
        ribs.bore(xx,.233,z,rr,rr-.008,.023,40)
        ribs.bore(xx,.236,z,.044,.026,.028,32)
    for a in (-1,1):
        for k in range(5):
            pins.rod(mid+.1*(k-2),.229,z+a*.11,.008,.018,6)
    ribs.part(cover,code+'_Gear_Race','轴承座','Graphite')
    pins.part(cover,code+'_Gear_Fasteners','减速器紧固件','Slab')
    mount=Shape()
    mount.box((mid,.131,.203),(.441,.202,.028),.012)
    mount.box((mid,.223,.228),(.435,.020,.025),.008)
    for side in (-1,1):
        mount.box((x+side*.060,-.092,.487),(.052,.212,.040),.009)
    mount.part(p,code+'_Gear_Base','减速器与电控承托座','Graphite')
    Shape().bore(axle,.004,z,.074,.056,.14,40).part(output,code+'_Diff_Cage','差速器壳','Steel')
    Shape().rod(axle,.0,z,.023,.35).part(output,code+'_Diff_Hub','差速输出法兰','Gold')
    star=Shape()
    for k in (-1,1):
        star.bore(axle,.043*k,z,.054,.024,.028,24)
        star.tube([(axle,0,z+.015*k),(axle,0,z+.052*k)],.020,10)
    star.part(output,code+'_Differential','差速锥齿轮组示意','Graphite',desc='差速器将主减齿轮的转速分解到左右半轴，允许两轮转速不同。')
    Shape().bore(axle,.223,z,.034,.021,.063,28).part(p,code+'_Output_Bearing','输出法兰轴承','Gold')


def corner(susp,brakes,steer,power,c,x,sign):
    front=c.startswith('F')
    track=.815 if front else .820
    y=sign*track
    z=.35
    title=('左' if sign==1 else '右')+('前' if front else '后')
    hub=(x,y,z)
    rotor=place(brakes,'Rotor_'+c,title+'通风制动盘',hub,corner=c,spin=1)
    ring=Shape()
    for k in (-1,1):
        ring.bore(x,y+k*.013,z,.186,.084,.010,56)
    ring.part(rotor,'Disc_'+c,'双片式摩擦环','Steel')
    Shape().bore(x,y,z,.089,.051,.047).part(rotor,'DiscHat_'+c,'制动盘毂','Graphite')
    Shape().rod(x,y+.024*sign,z,.055,.087).part(rotor,'AxleFlange_'+c,'轴头法兰','Alloy')
    ribs=Shape()
    for j in range(28):
        a=tau*j/28
        ribs.tube([(x+r*cos(a),y,z+r*sin(a)) for r in (.084,.181)],.008,6)
        for k in (-1,1):
            rr=.158 if j%2 else .133
            ribs.rod(x+rr*cos(a),y+k*.018,z+rr*sin(a),.006,.0014,7)
    ribs.part(rotor,'VentSlot_'+c,'通风筋与盘面孔位标识','Slab')
    caliper=place(brakes,'Caliper_'+c,title+'制动卡钳',hub,corner=c,desc='从两侧夹紧旋转盘面，通过摩擦消耗未由电机回收的动能。')
    red=Shape()
    for k in (-1,1):
        red.box((x-.151,y+.038*k,z),(.088,.035,.157),.014)
    red.box((x-.195,y,z),(.021,.090,.122),.009)
    red.part(caliper,'Piston_'+c,'对向活塞组件','Red')
    Shape().box((x-.139,y+sign*.056,z),(.018,.003,.095),.001).part(
        caliper,'BrakeStrip_'+c,'卡钳标带','Ice')
    knuckle=place(susp,'Knuckle_'+c,title+'转向节' if front else title+'轮架',hub,corner=c)
    Shape().bore(x,sign*.742,z,.065,.037,.062,28).part(knuckle,'Carrier_'+c,'轮毂轴承','Steel')
    upright=Shape()
    upright.tube([(x,.72*sign,.197),(x,.73*sign,.303)],.026,10)
    upright.tube([(x,.73*sign,.398),(x,.70*sign,.511)],.024,10)
    upright.tube([(x-.11,.739*sign,.35),(x-.05,.74*sign,.35)],.018,10)
    upright.part(knuckle,'Upright_'+c,'立柱与卡钳支座','Graphite')
    shaft=place(power,'Shaft_'+c,title+'半轴',(x,sign*.476,z),corner=c,spin=1)
    Shape().rod(x,sign*.476,z,.018,.60).part(shaft,'CV_Shaft_'+c,'等速传动轴','Steel')
    joint=Shape()
    boots=Shape()
    for anchor in (.31,.674):
        joint.rod(x,sign*anchor,z,.035,.072,16)
        for k in range(5):
            u=anchor+(.015*k-.03)
            boots.rod(x,sign*u,z,.043-.003*(k%2),.009,16)
    joint.part(shaft,'CV_Joint_'+c,'等速万向节','Slab')
    boots.part(shaft,'CV_Boot_'+c,'防尘波纹套','Black')
    def link(parent,key,label,inner,outer,r=.017,mat='Alloy'):
        a,b=inner,outer
        web=lambda v:[v[0],v[2],-v[1]]
        return Shape().tube([a,b],r,12).part(parent,key+'_'+c,label,mat,corner=c,
                   inner=web(a),outer=web(b),desc='内侧衬套接副车架，外球铰连接轮架，约束车轮跳动。')
    bush=Shape()
    for j,(level,tag,label) in enumerate([(.201,'Lower','下'),(.502,'Upper','上')]):
        for k in (-1,1):
            mount=(x+k*(.153 if j else .172),sign*(.421+.04*j),level)
            ball=(x+.029*k*int(not front),sign*(.72-.02*j),level+.005*(j*2-1))
            leg=tag+('A' if k==1 else 'B')
            text=label+('叉臂' if front else '连杆')+('前支' if k==1 else '后支')
            link(susp,leg,text,mount,ball,.018 if j else .022)
            bush.tube([(mount[0]+h,mount[1],level) for h in (-.037,.037)],.027,12)
            bush.tube([(ball[0],ball[1],ball[2]+h) for h in (-.025,.025)],.019,12)
    bush.part(susp,'Bushings_'+c,title+'衬套与球销','Slab',corner=c)
    if front:
        link(steer,'TieRod','转向拉杆',(x+.209,sign*.445,.318),(x+.090,sign*.72,.333),.013,'Steel')
        link(steer,'Arm','转向节臂',(x+.090,sign*.72,.333),(x,sign*.730,.35),.015,'Graphite')
    else:
        link(susp,'ToeLink','后束控制连杆',(x-.212,sign*.396,.297),(x-.079,sign*.73,.32))
    sx=x+.076
    sy=sign*.589
    top=.687
    bottom=.218
    spring=Shape()
    path=[]
    for i in range(113):
        a=7*tau*i/112
        path.append((sx+.049*cos(a),sy+.049*sin(a),.327+.278*i/112))
    spring.tube(path,.008,7).part(susp,'Spring_'+c,title+'悬架弹簧','Anode',corner=c)
    Shape().tube([(sx,sy,bottom),(sx,sy,.415)],.026,16).part(
        susp,'Damper_'+c,title+'液压减振器','Graphite',corner=c)
    supports=Shape()
    supports.tube([(sx,sy,.40),(sx,sy,top)],.012,16)
    for h in (.308,.618,top):
        supports.tube([(sx,sy,h-.008),(sx,sy,h+.008)],.061,20)
    supports.part(susp,'Strut_'+c,title+'减振器活塞杆与弹簧座','Steel',corner=c)
    Shape().tube([(sx,sy,.22),(x+.10,sign*.58,.20)],.020,10).part(
        susp,'ShockMount_'+c,'减振器下支耳','Slab',corner=c)


def controls(steer,front,rear):
    Shape().rod(1.684,0,.318,.028,.898).part(steer,'Rack','齿轮齿条转向机','Graphite')
    rack=Shape()
    for k in (-1,1):
        for j in range(6):
            rack.rod(1.684,k*(.353+.016*j),.318,.036,.010,16)
    rack.part(steer,'RackBellows','齿条护套','Black')
    wire(steer,'Column','转向传动轴','Steel',[(.71,.385,.79),(.992,.36,.629),(1.465,.378,.437),(1.684,.38,.32)],.014)
    Shape().rod(1.746,.242,.318,.046,.195).part(steer,'EPS','电动助力转向电机','Slab')
    for branch,x,key in [(front,1.475,'F'),(rear,-1.475,'R')]:
        wire(branch,key+'_Sway','横向稳定杆','Anode',[(x+.12,-.62,.225),(x+.24,-.55,.201),
             (x+.24,.55,.201),(x+.12,.62,.225)],.015)


def subframe(root,x,key):
    rails=Shape()
    for k in (-1,1):
        rails.box((x,.414*k,.179),(.535,.056,.06),.011)
        rails.box((x+.226*k,0,.175),(.06,.828,.048),.010)
        for j in (-1,1):
            rails.tube([(x+.192*j,.414*k,.182),(x+.20*j,.473*k,.439)],.023,8)
    rails.part(root,key+'_Subframe',('前' if key=='F' else '后')+'副车架','Graphite')


def thermal(p):
    box(p,'Radiator','低温散热器','Slab',(2.011,0,.423),(.050,.876,.407),.022,
        desc='将低温水路带来的热量经翅片换热释放至空气。')
    box(p,'Condenser','空调冷凝器','Steel',(2.067,0,.420),(.034,.827,.375),.012)
    fin=Shape()
    for j in range(24):
        fin.box((2.086,0,.252+.0146*j),(.006,.802,.007),0)
    fin.part(p,'Radiator_Fins','散热器翅片','Graphite')
    fan=Shape()
    for k in (-1,1):
        y=.217*k
        fan.tube([(1.976,y,.424),(1.923,y,.424)],.046,24)
        for j in range(8):
            a=tau*j/8
            fan.tube([(1.958,y+.036*cos(a),.424+.036*sin(a)),(1.946,y+.163*cos(a+.25),.424+.163*sin(a+.25))],.024,10)
        fan.tube([(1.952,y+.182*cos(tau*j/32),.424+.182*sin(tau*j/32)) for j in range(33)],.010,8)
    fan.part(p,'Fan','双电子风扇','Black')
    box(p,'Chiller','板式换热器','Anode',(1.811,.287,.42),(.161,.151,.191),.018)
    exchanger=Shape()
    for j in range(10):
        exchanger.box((1.811,.287,.341+.018*j),(.168,.158,.006),.005)
    exchanger.part(p,'Chiller_Fins','板式换热器叠片','Steel')
    box(p,'Evaporator','座舱蒸发器','Steel',(1.152,.21,.566),(.176,.27,.141),.021)
    Shape().rod(1.791,-.257,.43,.099,.218).part(p,'Compressor','电动压缩机','Steel')
    Shape().bore(1.791,-.26,.43,.107,.097,.143).part(p,'Compressor_Jacket','压缩机外壳','Anode')
    box(p,'Valve_Block','热泵多通阀','Graphite',(1.55,.266,.562),(.159,.166,.113),.017)
    valves=Shape()
    for k in (-1,1):
        for j in (-1,1):
            valves.tube([(1.55+.04*k,.266+.039*j,.617),(1.55+.04*k,.266+.039*j,.651)],.023,12)
    valves.part(p,'Solenoids','电磁阀组','Gold')
    Shape().tube([(1.618,-.31,.516),(1.618,-.31,.654)],.069,24).part(p,'Reservoir','冷却液储液罐','Ice')
    Shape().tube([(1.618,-.31,.654),(1.618,-.31,.68)],.047,24).part(p,'Reservoir_Cap','压力盖','Black')
    Shape().rod(1.216,-.354,.368,.066,.128).part(p,'Pump','电动水泵','Graphite')
    Shape().bore(1.216,-.354,.368,.071,.065,.065).part(p,'Pump_Band','水泵密封环','Anode')
    lines=[
        ('Cool_In','冷板供液管','Cool',[(1.811,.355,.415),(1.825,.414,.415),(1.825,.414,.242),
          (1.063,.45,.242),(1.055,.53,.171),(1.01,.53,.171)]),
        ('Cool_Out','冷板回液管','Cool',[(1.01,-.53,.171),(1.068,-.53,.171),(1.105,-.392,.284),
          (1.216,-.392,.368)]),
        ('Cool_Front','前电驱冷却管','Cool',[(1.216,-.302,.366),(1.184,-.203,.366),(1.184,-.193,.549),
          (1.401,-.194,.569),(1.406,-.392,.597),(1.618,-.357,.597)]),
        ('Cool_Supply','散热器进液支路','Cool',[(1.618,-.263,.602),(1.69,-.269,.586),
          (1.947,-.386,.586),(2.011,-.392,.586)]),
        ('Cool_Radiator','水路换热支路','Cool',[(2.011,.398,.575),(1.869,.398,.562),(1.858,.30,.418)]),
        ('Cool_Rear','后电驱冷却管','Cool',[(1.211,-.414,.378),(1.144,-.451,.263),(1.081,-.628,.263),(1.028,-.6825,.303),
          (-1.037,-.6825,.303),(-1.092,-.598,.265),(-1.139,-.383,.278),(-1.251,-.338,.557),(-1.748,-.198,.566),(-1.748,-.198,.403)]),
        ('Cool_Return','后电驱回液管','Cool',[(-1.747,.027,.411),(-1.751,.315,.565),(-1.236,.32,.565),
          (-1.147,.37,.263),(-1.094,.608,.269),(-1.031,.6825,.303),(1.036,.6825,.303),
          (1.095,.617,.263),(1.137,.408,.268),(1.218,.414,.642),(1.55,.311,.607)]),
        ('Cool_Valve','阀体至换热器','Cool',[(1.552,.20,.568),(1.807,.197,.573),(1.81,.25,.493)]),
        ('AC_Discharge','制冷剂高压侧','Gold',[(1.79,-.341,.471),(1.845,-.435,.477),(2.066,-.397,.281)]),
        ('AC_Liquid','制冷剂液管','Gold',[(2.067,.398,.276),(1.82,.414,.275),(1.64,.415,.535),(1.55,.315,.561),
          (1.434,.30,.632),(1.205,.22,.609)]),
        ('AC_Suction','制冷剂低压侧','Alloy',[(1.113,.187,.616),(1.086,.171,.665),(1.711,.08,.662),(1.79,-.177,.512)])]
    for name,zh,mat,path in lines:
        wire(p,name,zh,mat,path,.009 if mat=='Cool' else .008,path=[v for a,b,c in path for v in (a,c,-b)])


def electrics(p):
    def unit(name,title,loc,size,desc):
        x,y,z=loc
        a,b,c=size
        node=place(p,name,title,loc,desc=desc)
        box(node,name+'_Case',title+'外壳','Graphite',loc,size,.014)
        box(node,name+'_Top',title+'散热面','Steel',(x,y,z+c/2),(a-.009,b-.009,.009),.007)
        fin=Shape()
        for j in range(11):
            fin.box((x,y+b*.077*(j-5),z+c/2+.008),(a-.03,.006,.009),0)
        fin.part(node,name+'_Fins',title+'散热筋','Alloy')
        for k in (-1,1):
            box(node,name+('_P' if k==1 else '_N'),'高压端口','Amber',(x+k*.033,y-b/2,z),(.039,.039,.044),.008)
    unit('PDU','高压配电单元',(1.492,-.046,.564),(.22,.276,.120),'切换和保护高压支路，连接电池、电驱和充电系统。')
    unit('OBC','车载充电机',(-1.418,-.138,.572),(.319,.23,.138),'将交流电整流后存入高压电池。直流快充绕过车载充电机。')
    unit('DCDC','直流变换器',(-1.415,.159,.566),(.262,.192,.124),'从高压电池母线向低压电网供电。')
    box(p,'LV_Battery','12 V 蓄电池','Black',(-1.805,.325,.475),(.237,.163,.168),.012)
    box(p,'LV_Lid','低压蓄电池上盖','Slab',(-1.805,.325,.561),(.239,.166,.019),.008)
    for k in (-1,1):
        x=-1.805+k*.078
        Shape().tube([(x,.325,.567),(x,.325,.601)],.015).part(p,'Post_'+('P' if k==1 else 'N'),
            '低压正极' if k==1 else '低压负极','Red' if k==1 else 'Steel')
    box(p,'Charge_Inlet','充电插座后端','Black',(-1.98,.815,.66),(.149,.077,.126),.019)
    paths=[
        ('DC_Link','动力电池直流母线',[(.95,-.42,.245),(1.06,-.42,.245),(1.088,-.30,.516),
          (1.24,-.289,.567),(1.491,-.265,.568),(1.491,-.18,.567)]),
        ('HV_Front','前电驱高压支路',[(1.396,-.043,.564),(1.339,-.043,.564)]),
        ('HV_Rear','后电驱高压支路',[(1.473,-.18,.564),(1.43,-.332,.528),(1.192,-.422,.236),(1.075,-.658,.236),
          (1.012,-.6825,.262),(-1.028,-.6825,.262),(-1.099,-.598,.231),(-1.148,-.376,.239),
          (-1.237,-.376,.557),(-1.669,-.331,.557),(-1.764,-.223,.557)]),
        ('HV_OBC','车载充电机高压线', [(-1.418,-.252,.571),(-1.412,-.333,.552),(-1.324,-.357,.555)]),
        ('HV_DCDC','直流变换器高压线',[(-1.415,.064,.566),(-1.339,.034,.561),(-1.218,.034,.559),(-1.218,-.347,.558),(-1.265,-.366,.558)]),
        ('HV_DC_Port','直流快充线束',[(-1.98,.812,.660),(-2.033,.623,.632),(-2.033,.001,.633),
          (-2.023,-.338,.537),(-1.660,-.337,.557)]),
        ('AC_Inlet','交流充电线束',[(-1.97,.812,.63),(-1.92,.52,.632),(-1.91,.131,.68),(-1.444,-.10,.693),(-1.432,-.151,.646)])]
    for key,zh,path in paths:
        for k in (-1,1):
            curve=[(x,y,z+.014*k) for x,y,z in path]
            wire(p,key+('_P' if k==1 else '_N'),zh+(' A' if k==1 else ' B'),'Amber',curve,.008,
                 path=[v for a,b,c in curve for v in (a,c,-b)])
    wire(p,'LV_Link','低压供电线','Red',[(-1.532,.174,.566),(-1.633,.251,.621),(-1.727,.325,.60)],.006)
    wire(p,'LV_Return','低压地线','Black',[(-1.878,.325,.60),(-1.932,.427,.537),(-1.938,.511,.462)],.007)


def build():
    palette()
    def group(id,zh,desc):
        return place(None,id,zh,desc=desc)
    pack=group('Battery_System','动力电池','12 组共 216 串，标称 799.2 V，135 Ah，总能量 107.892 kWh，可用 100 kWh。')
    front=group('Front_Drive_Unit','前电驱总成','峰值功率 150 kW，峰值转矩 300 N·m。两级平行轴减速。')
    rear=group('Rear_Drive_Unit','后电驱总成','峰值功率 220 kW，峰值转矩 420 N·m。两级平行轴减速。')
    fs=group('Front_Suspension','前双叉臂悬架','上下三角臂定位转向节。弹簧承载，减振器耗散振动能量。')
    rs=group('Rear_Suspension','后多连杆悬架','后束连杆配合四支控制连杆，限定后轮运动轨迹。')
    brakes=group('Brake_System','液压制动','对向卡钳夹紧通风制动盘，补充再生制动。')
    steer=group('Steering_System','转向系统','转向柱带动齿条横移，经左右拉杆改变前轮方向。')
    hvac=group('Thermal_System','热管理系统','冷却液与制冷剂分别循环，通过换热器与环境及座舱交换热量。')
    electric=group('Electrical_System','高低压系统','橙色线束连接高压部件，DC/DC 变换器向低压侧供电。')
    battery(pack)
    for code,axle,susp,unit in [('F',1.475,fs,front),('R',-1.475,rs,rear)]:
        drive(unit,code,axle)
        subframe(susp,axle,code)
        for k in (-1,1):
            corner(susp,brakes,steer,unit,code+('L' if k==1 else 'R'),axle,k)
    controls(steer,fs,rs)
    thermal(hvac)
    electrics(electric)
