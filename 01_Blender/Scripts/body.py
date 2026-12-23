"""Fastback body, cabin, wheels and body-in-white. X forward, Y left, Z up. Metres."""
from math import sin, cos, sqrt, pi, tau, exp
from mathutils import Vector
import bpy


def material(name, color, metallic=0, rough=.37, emission=0, alpha=1):
    m = bpy.data.materials.new("EV_"+name)
    rgb = tuple((int(color[j:j+2],16)/255)**2.2 for j in (0,2,4))
    m.diffuse_color=(*rgb,alpha)
    p=m.node_tree.nodes.get('Principled BSDF').inputs
    p['Base Color'].default_value=m.diffuse_color
    p['Metallic'].default_value=metallic
    p['Roughness'].default_value=rough
    if emission:
        p['Emission Color'].default_value=(*rgb,1)
        p['Emission Strength'].default_value=emission
    if alpha<1:
        m.surface_render_method='BLENDED'
        p['Alpha'].default_value=alpha
    if name=='Pearl':
        p['Coat Weight'].default_value=.61
        p['Coat Roughness'].default_value=.14
    return m


def node(parent,name,zh,origin=(0,0,0),mesh=None,desc=''):
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(ob)
    ob['zh']=zh
    if desc:
        ob['desc']=desc
    if parent:
        ob.parent=parent
    # All coordinates here are in one design frame.
    ob.location=Vector(origin)-(centres[parent] if parent else Vector())
    centres[ob]=Vector(origin)
    if mesh is None:
        ob.empty_display_size=.05
    return ob


def solid(parent,name,zh,mat,verts,faces,smooth=True,bevel=0,desc=''):
    me=bpy.data.meshes.new(name)
    origin=Vector(tuple((max(col)+min(col))/2 for col in zip(*verts)))
    me.from_pydata([Vector(v)-origin for v in verts],[],faces)
    me.materials.append(mat)
    if smooth:
        for p in me.polygons:
            p.use_smooth=True
    me.update()
    ob=node(parent,name,zh,origin,me,desc)
    if bevel:
        b=ob.modifiers.new('Edge radius','BEVEL')
        b.width=bevel
        b.segments=3
        b.harden_normals=True
        ob.modifiers.new('Normals','WEIGHTED_NORMAL').keep_sharp=True
    return ob


def seq(a,b,n=1):
    return [a+(b-a)*i/n for i in range(n+1)]


def mix(a,b,t):
    return a+(b-a)*t


def grid(parent,name,zh,mat,X,Y,point,rev=False,desc=''):
    pts=[point(x,y) for x in X for y in Y]
    n=len(Y)
    quads=[]
    for i in range(len(X)-1):
        for j in range(n-1):
            k=i*n+j
            q=(k,k+n,k+n+1,k+1)
            quads.append(q[::-1] if rev else q)
    return solid(parent,name,zh,mat,pts,quads,desc=desc)


def box(parent,name,zh,mat,pos,dims,b=.006,rot=(0,0,0),desc=''):
    from mathutils import Euler
    M=Euler(rot).to_matrix()
    v=[Vector(pos)+M@Vector((x*dims[0]/2,y*dims[1]/2,z*dims[2]/2))
       for z in (-1,1) for x,y in ((-1,-1),(1,-1),(1,1),(-1,1))]
    f=[(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)]
    return solid(parent,name,zh,mat,v,f,False,b,desc)


def tubes(parent,name,zh,mat,lines,r,n=7):
    vs,fs=[],[]
    for line in lines:
        path=list(map(Vector,line))
        base=len(vs)
        normal=None
        for j,p in enumerate(path):
            forward=(path[min(len(path)-1,j+1)]-path[max(j-1,0)]).normalized()
            if normal is None:
                normal=forward.orthogonal().normalized()
            tangent=forward.cross(normal).normalized()
            normal=tangent.cross(forward)
            for i in range(n):
                a=tau*i/n
                vs.append(p+(normal*cos(a)+tangent*sin(a))*r)
                if j:
                    k=base+j*n
                    h=(i+1)%n
                    fs.append((k+i-n,k+h-n,k+h,k+i))
        fs.extend((tuple(range(base+n-1,base-1,-1)),tuple(range(len(vs)-n,len(vs)))))
    return solid(parent,name,zh,mat,vs,fs)


def profile(table,x):
    """Slope-limited Hermite interpolation through styling stations."""
    if x<=table[0][0]:
        return table[0][1]
    if x>=table[-1][0]:
        return table[-1][1]
    i=next(i for i,p in enumerate(table) if p[0]>x)-1
    a,b=table[i],table[i+1]
    dx=b[0]-a[0]
    t=(x-a[0])/dx
    def slope(j):
        return (table[j+1][1]-table[j][1])/(table[j+1][0]-table[j][0])
    def tangent(j):
        if j==0 or j==len(table)-1:
            return 0
        l,r=slope(j-1),slope(j)
        return 2*l*r/(l+r) if l*r>0 else 0
    return mix(a[1],b[1],t*t*(3-2*t))+t*(1-t)*dx*((1-t)*tangent(i)-t*tangent(i+1))


def width(x):
    return profile([(-2.17,.882),(-1.57,.962),(-.73,.922),(.26,.904),(1.48,.952),(2.17,.865)],x)


def belt(x):
    return profile([(-2.17,.943),(-1.89,.982),(-1.48,1.008),(-.52,.962),(.42,.922),(1.02,.898),
                    (1.46,.886),(1.89,.81),(2.17,.724)],x)


def rise(x):
    return profile([(-1.69,0),(-1.48,.042),(-1.15,.166),(-.92,.265),(-.67,.36),
                    (-.42,.428),(-.12,.464),(.104,.45),(.31,.407),(.50,.328),
                    (.76,.177),(.97,.039),(1.05,0)],x)


def cabin(x,t,sg=1):
    h=rise(x)
    return (x,sg*(width(x)-.103-.33*h*t+.025*sin(t*pi)),belt(x)+t*h)


def skin(x,z,sg=1):
    # Fender crown, waist, reverse curvature and rocker at the door bottom.
    d=belt(x)-z
    w=width(x)
    shoulder=.103*(1-sqrt(max(0,1-(1-min(1,d/.121))**2)))
    swage=.006*exp(-((d-.146)/.036)**2)
    flare=exp(-((abs(x)-1.475)/.54)**4)
    relief=(1-flare)*(.041*exp(-((z-.417+x*.078)/.151)**2)+swage)
    arch=sqrt((abs(x)-1.475)**2+(max(z,.35)-.35)**2)
    lip=.009*exp(-((arch-.428)/.024)**2)
    chamfer=.047*(max(0,.328-z)/.178)**2
    return w-shoulder-relief-chamfer-.013*d+lip


def apron(sign,t,z,depth=0):
    x=2.17*sign
    b=belt(x)
    c=.248-.055*((z-.49)/.34)**2
    k=1-t*t
    return (sign*(2.17+c*sqrt(max(0,1-abs(t)**3))+depth),t*skin(x,z),z+.033*k*max(0,1-(b-z)/.22)**2)


def roof(x,t):
    sign=1 if x>0 else -1
    h=rise(x)
    r=abs(t)
    # Blend the return into both fascia surfaces.
    end=max(0,(abs(x)-1.71)/.46)
    extend=(apron(sign,t,belt(2.17*sign))[0]-2.17*sign)*end**2
    c=.033+.02633*h/.447
    shape=sin(pi*(x-1.05)/1.12)**2 if 1.05<x<2.17 else 0
    shoulder=.038*exp(-((r-.82)/.139)**2)-.014*exp(-((r-.54)/.095)**2)
    shoulder-=.038*exp(-((1-.82)/.139)**2)*r**4
    return (x+extend, t*(width(x)-.103-.33*h), belt(x)+h+c*(1-r**3)+(shoulder-.027*(1-r*r))*shape-(.033*(r*r-r**3))*end**2)


def body_panels(out):
    hood=node(out,'Hood','前舱盖',(1.05,0,.91),desc='前缘抬升，后缘横向铰链连接车身。')
    boot=node(out,'Tailgate','掀背式尾门',(-.87,0,1.31),desc='包含后挡风玻璃与尾门外板。')
    crown=node(out,'Canopy','顶盖与风挡')
    # Longitudinal sections. Roof station 0 corresponds to the trunk edge.
    def boundary(x,r):
        if x==1.05:
            return x+.132*(1-r**2)
        if x==-1.69:
            return x-.105*(1-r**2)
        if x==.44:
            return x+.064*(1-r**2)
        return x
    for x1,x2,mat,p,name,zh,N in [
          (-2.17,-1.69,paint,boot,'Deck','行李厢盖',18),
          (-1.69,-.87,glass,boot,'Backlight','后挡风玻璃',22),
          (-.87,.44,glass,crown,'Sunroof','全景天幕',34),
          (.44,1.05,glass,crown,'Windshield','前挡风玻璃',25),
          (1.05,2.17,paint,hood,'Bonnet','前舱曲面板',33)]:
        def patch(u,t):
            return roof(mix(boundary(x1,abs(t)),boundary(x2,abs(t)),u),t)
        grid(p,name,zh,mat,seq(0,1,N),seq(-.902,.902,62),patch)
        for sg in (-1,1):
            sgid='L' if sg>0 else 'R'
            side=sgid+name+'Rail'
            T=[sg*t for t in (.902,.931,.963,.99,.998,1)]
            grid(crown,side,'车顶边梁饰板' if mat==glass else '翼子板上缘',paint,
                 seq(0,1,N),T,patch,sg<0)
        if x1!=-2.17:
            tubes(p,name+'Joint','横向密封',black,[[patch(0,t) for t in seq(-.902,.902,40)]],
                  .009 if x1 in (-.87,.44) else .0045)
        if mat==paint:
            tubes(p,name+'Shutline','舱盖侧缝',black,
                  [[patch(u,sg*.902) for u in seq(0,1,N)] for sg in (-1,1)],.0031)
        else:
            tubes(p,name+'Gasket','玻璃包边',black,
                  [[patch(u,sg*.902) for u in seq(0,1,N)] for sg in (-1,1)],.008)
    for sg,k,side in [(1,'L','左'),(-1,'R','右')]:
        F=node(out,'Door_F'+k,side+'前车门',(.992,.868*sg,.78))
        R=node(out,'Door_R'+k,side+'后车门',(-.101,.866*sg,.78))
        def line(u):
            return u*u*(3-2*u)
        def joint(which,u):
            if which=='aft':
                return -1.017+.061*sin(pi*u)-.034*line(u)
            if which=='mid':
                return -.100-.052*(1-u)**2
            return 1.015-.05*sin(pi*u)+.035*line(u)
        def doorpoint(x,u):
            b=belt(x)
            z=mix(.17,b,1-(1-u)**1.45)
            return x,sg*skin(x,z),z
        U=seq(0,1,45)
        for obj,key,lo,hi in [(R,'R','aft','mid'),(F,'F','mid','fore')]:
            grid(obj,'DoorSkin_'+key+k,side+('前' if key=='F' else '后')+'门外板',paint,seq(0,1,32),U,
                 lambda v,u:doorpoint(mix(joint(lo,u),joint(hi,u),v),u),sg>0)
            x=.01 if key=='F' else -.799
            z=belt(x)-.165
            y=sg*skin(x,z)
            box(obj,'Handle_'+key+k,side+'侧隐藏式门把手',graph,(x,y,z),(.164,.015,.026),.007)
            box(obj,'HandleInset_'+key+k,'门把装饰条',metal,(x,y+sg*.008,z),(.141,.005,.01),.002)
            tubes(obj,'Shutline_'+key+k,'车门密封条',black,[[doorpoint(joint(lo,u),u) for u in U]],.0035)
        tubes(F,'FrontSeam_'+k,'前车门前缘缝',black,[[doorpoint(joint('fore',u),u) for u in U]],.0035)
        # Four independent wheel openings, an inner return on each arch.
        for idx,sgx in [('R',-1),('F',1)]:
            f=idx+k
            fender=node(out,'Fender_'+f,side+('前' if sgx>0 else '后')+'翼子板')
            p=1.475
            radius=.415
            def shoulder_patch(t,u):
                a=pi*(1-t)
                x=sgx*(p+radius*cos(a))
                z=mix(.35+radius*sin(a),belt(x),1-(1-u)**1.45)
                return x,sg*skin(x,z),z
            arc=seq(0,1,76)
            grid(fender,'Arch_'+f,'轮眉上翼',paint,arc,seq(0,1,23),shoulder_patch,sg*sgx>0)
            for order in [0,1]:
                inner=order==0
                end=1.06 if inner else 1.890
                def skirt_piece(t,u):
                    start=joint('aft' if sgx<0 else 'fore',u) if inner else sgx*2.17
                    return doorpoint(mix(start,sgx*end,t),u)
                grid(fender,('Heel_' if inner else 'Overhang_')+f,'翼子板下翼',paint,
                     seq(0,1,8 if inner else 17),U,skirt_piece,sg*sgx*(1 if inner else -1)>0)
            def ringpos(a,z):
                x=sgx*(p+radius*cos(a))
                return x,sg*skin(x,z),z
            arch_pts=[ringpos(pi,z) for z in seq(.17,.35,7)[:-1]]
            arch_pts += [shoulder_patch(t,0) for t in arc]
            arch_pts += [ringpos(0,z) for z in seq(.35,.17,7)[1:]]
            grid(fender,'Liner_'+f,'轮罩内衬',black,list(range(len(arch_pts))),[0,.035,.13,.26],
                 lambda i,v:(arch_pts[i][0],arch_pts[i][1]-v*sg,arch_pts[i][2]),sgx*sg<0)
            # The inner shield has an open lower edge for the halfshaft and wishbones.
            grid(fender,'Apron_'+f,'轮罩内挡板',black,arc,[.0,1.0],
                 lambda t,v:(sgx*(p-radius*cos(pi*t)),sg*.659,mix(.35+radius*sin(pi*t),.35,v)),sgx*sg<0)
            tubes(fender,'Lip_'+f,'轮眉卷边',paint,[arch_pts],.00273)
            tubes(fender,'Seal_'+f,'轮眉内缘',ink,[[(x, y-.009*sg,z) for x,y,z in arch_pts]],.009)
        # Door glazing. Front and rear quarters taper into the pillars.
        def glasspoint(x,t):
            return cabin(x,t,sg)
        for obj,lo,hi,n,code,title in [(out,-1.69,-1.051,22,'Quarter','后角窗'),(R,-1.051,-.10,26,'Window_R','后门侧窗'),(F,-.10,1.05,35,'Window_F','前门侧窗')]:
            def gp(q,t):
                def edge(x):
                    return x-.063*t if x in (-1.051,-.10) else x
                return glasspoint(mix(edge(lo),edge(hi),q),t)
            grid(obj,code+k,side+title,glass,seq(0,1,n),seq(0,1,9),gp,sg>0)
            tubes(obj,code+'Frame_'+k,title+'上饰条',ink,
                  [[gp(q,1) for q in seq(0,1,n)]],.017)
            tubes(obj,code+'Waist_'+k,title+'下饰条',metal,
                  [[gp(q,0) for q in seq(0,1,n)]],.008)
            if obj!=out:
                grid(obj,code+'Pillar_'+k,'侧窗立柱饰板',ink,seq(-.038,.038,4),seq(.003,.997,12),
                     lambda x,t:(lambda p:(p[0],p[1]+sg*.006,p[2]))(glasspoint(lo-.063*t+x,t)),sg>0)
        # Rocker, accent line and mirror.
        grid(out,'Rocker_'+k,side+'侧裙',ink,seq(-1.063,1.063,34),[0,.22,.35,.81,1],
             lambda x,q:(x,sg*(skin(x,.24)+.012+.029*sin(q*pi)),.157+q*(.072+.055*x*x-.033*x)),sg>0)
        tubes(out,'RockerAccent_'+k,'侧裙亮条',metal,
              [[(x,sg*(skin(x,.24)+.015),.229+.055*x*x-.033*x) for x in seq(-1.03,1.03,34)]],.004)
        tubes(F,'MirrorStem_'+k,side+'后视镜底座',ink,[[(.822,sg*.818,.939),(.774,sg*.906,.988),(.744,sg*1.005,1.031)]],.024,10)
        grid(F,'Mirror_'+k,side+'后视镜',ink,seq(0,tau,32),seq(-pi/2,pi/2,16),
             lambda t,u:(.736+(.092*cos(t)-.042*sin(t))*cos(u),sg*(1.024+.139*sin(t)*cos(u)),1.038+.054*sin(u)+.016*sin(t)*cos(u)),sg<0)
        box(F,'Reflector_'+k,side+'外后视镜镜片',metal,(.682,sg*1.017,1.037),(.019,.173,.068),.009)
        tubes(F,'MirrorStrip_'+k,'转向指示带',white,
              [[(.736+.094*cos(t)-.042*sin(t),sg*(1.024+.141*sin(t)),1.034+.016*sin(t)) for t in seq(.03,1.48,18)]],.0035)
    # Rear-left charging port.
    x,z=-2.014,.692
    y=skin(x,z)
    lid=node(out,'ChargeFlap','充电口盖板',(x+.099,y+.012,z))
    box(out,'PortBase','组合式充电座',ink,(x,y-.005,z),(.188,.023,.155),.011,(0,0,.177))
    box(lid,'PortDoor','充电口外板',paint,(x,y+.003,z),(.18,.015,.147),.007,(0,0,.177))
    for j in (-1,1):
        ring=[(x+j*.038+.031*cos(t),y+.004+.177*(j*.038+.031*cos(t)),z+.031*sin(t)) for t in seq(0,tau,20)]
        tubes(out,'PortPin'+('A' if j==1 else 'B'),'充电接口触点',metal,[ring],.003)


def fascia(out):
    ts=sorted(set(seq(-.99,.99,86)+[-1,-.999,-.996,.996,.999,1]))
    for sign,key,title in [(1,'Front','前'),(-1,'Rear','后')]:
        group=node(out,key+'Face',title+'围')
        deck=belt(sign*2.17)
        isfront=sign==1
        def skinpoint(t,z,d=0):
            return apron(sign,t,z,d)
        def lamp(t,z,d=.007):
            return skinpoint(t,z+.04*t*t,d)
        grid(group,key+'Bumper',title+'保险杠',paint,ts,
             [mix(.17,deck,1-(1-u)**1.42) for u in seq(0,1,34)],skinpoint,sign<0)
        grid(group,key+'Valance',title+'下扰流唇',graph,ts,[0,.43,.87,1],
             lambda t,q:skinpoint(t,.157+q*(.067+.034*t*t),(.031-.028*q)*(1-t**10)),sign<0)
        tubes(group,key+'Finisher',title+'扰流唇饰边',metal,
              [[skinpoint(t,.191+.022*t*t,.022) for t in seq(-.968,.968,60)]],.0055)
        if isfront:
            # Two swept intake vanes meet the lower lip, below a flush painted nose.
            def duct(t,v):
                return skinpoint(t*(.785-.142*v),.204+v*(.156-.032*t*t),.008)
            grid(group,'Intake','低位导流格栅',ink,seq(-1,1,56),seq(0,1,12),duct)
            tubes(group,'Grille','主动百叶窗',graph,
                  [[(x+.004,y,z) for x,y,z in [duct(t,v) for t in seq(-1,1,38)]] for v in [.16,.39,.62,.85]],.004)
            tubes(group,'LipTrim','进气罩环',graph,
                  [[duct(t,v) for v in seq(.03,1,10)] for t in (-1,1)]+[[duct(t,1) for t in seq(-1,1,48)]],.006)
            def signature(t):
                return .612+.018*cos(t*pi)+.057*t**4
            grid(group,'LightCarrier','贯穿式前灯暗饰带',ink,seq(-.985,.985,78),[0,.5,1],
                 lambda t,q:lamp(t,signature(t)+.017*q-.010,.006))
            tubes(group,'LightBand','前横向示宽灯',white,
                  [[lamp(sg*t,signature(t),.014) for t in seq(.045,.59,28)] for sg in [-1,1]],.0038)
            for sg,k,side in [(1,'L','左'),(-1,'R','右')]:
                def inlet(t,v):
                    return skinpoint(sg*(.661+.227*v+t*(.293-.202*v)),.218+.285*v+.015*t,.009)
                grid(group,'AirCurtain_'+k,side+'气帘进气口',ink,seq(0,1,16),seq(0,1,20),inlet,sg<0)
                tubes(group,'AirBlade_'+k,side+'空气导流翼',graph,
                      [[inlet(.39,v) for v in seq(.045,.932,15)]],.012)
                grid(group,'BladeReturn_'+k,'气帘折面饰板',graph,seq(0,1,14),[0,1],
                     lambda u,v:skinpoint(sg*(.667+.233*u+.026*v),.218+.29*u-.014*v,.017),sg>0)
                def head(u,q):
                    t=sg*(.47+.53*u)
                    return lamp(t,signature(t)-(1-q)*(.026+.087*sin(pi*u)**.8)+q*.016,.01)
                grid(group,'Lamp_'+k,side+'矩阵式头灯',ink,seq(0,1,49),[0,.3,.7,1],head,sg<0)
                projectors=[]
                surrounds=[]
                for center in (.645,.746,.843,.917):
                    top=signature(center)-.033
                    projectors.append([lamp(sg*w,top-.008,.024) for w in seq(center-.027,center+.027,7)])
                    surrounds.append([lamp(sg*(center+.039*cos(v)),top-.011+.018*sin(v),.02) for v in seq(0,tau,20)])
                tubes(group,'LensBezels_'+k,side+'投射灯透镜边框',graph,surrounds,.004)
                tubes(group,'Projectors_'+k,side+'投射灯组',ice,projectors,.0075)
                tubes(group,'DRL_'+k,side+'日间行车灯',white,
                      [[lamp(sg*t,signature(t),.022) for t in seq(.52,.99,56)+[.996,.999,1]],
                       [lamp(sg*t,signature(t)-.025-.058*sin((t-.475)/.525*pi),.021) for t in seq(.51,.687,21)]],.0065)
                def wing(t):
                    x=2.17-.227*t
                    z=signature(1)+.04+.056*t**1.65
                    return (x+.019*(1-t)**3,sg*(skin(x,z)+.003),z)
                grid(group,'DRLWing_'+k,side+'头灯翼尖',ink,seq(0,1,26),[0,1],
                     lambda t,q:(wing(t)[0],wing(t)[1],wing(t)[2]+(.015*q-.031*(1-q))*(1-.9*t)),sg<0)
                tubes(group,'DRLReturn_'+k,side+'头灯示宽带',white,
                      [[(x,sg*(abs(y)+.006),z) for x,y,z in [wing(t) for t in seq(0,.94,25)]]],.004)
                tubes(group,'Badge_'+k,'前标',metal,[[skinpoint(sg*t,z,.019) for t,z in [(0,.601),(.04,.65),(.021,.65),(.001,.627)]]],.005)
        else:
            grid(group,'TailMask','贯穿式尾灯底座',ink,ts,seq(0,1,7),
                 lambda t,v:lamp(t,.753+.071*v-.055*abs(t)**2*(1-v),.01),True)
            tubes(group,'RedBar','光导式尾灯',red,[[lamp(t,.803,.021) for t in ts]],.008)
            for sg,k,title in [(1,'L','左'),(-1,'R','右')]:
                tubes(group,'TailEdge_'+k,title+'制动灯',red,
                      [[lamp(t*sg,.778-.049*t*t,.022) for t in seq(.534,.983,24)]]+
                      [[lamp(t*sg,.752-.031*t*t,.022),lamp((t+.013)*sg,.789,.022)] for t in seq(.671,.957,13)],.004)
                def rearwing(u,q):
                    x=-2.17+.262*u
                    z=.748+.099*q+.018*u+.058*u*(1-q)
                    return x-.015*(1-u)**3,sg*(skin(x,z)+.004),z
                grid(group,'TailWrap_'+k,title+'尾灯侧翼',ink,seq(0,1,21),[0,.5,1],rearwing,sg>0)
                tubes(group,'TailGuide_'+k,title+'尾灯光导',red,
                    [[(x,y+sg*.005,z) for x,y,z in [rearwing(u,q) for u in seq(0,.96,22)]] for q in (.21,.84)],.005)
                tubes(group,'TailBlade_'+k,title+'反光板',red,
                      [[skinpoint(sg*t,.343,.011) for t in seq(.692,.922,16)]],.006)
            grid(group,'Diffuser','后扩散器',graph,ts,seq(0,1,9),
                 lambda t,v:skinpoint(t,.18+(.192-.15*abs(t)**2)*v,.009),True)
            for j in (-2,-1,1,2):
                box(group,'DiffuserRib'+str(j+2),'扩散器导流肋',ink,(-2.31,j*.232,.209),(.232,.024,.104),.008,(0,-.28,0))
            box(group,'Registration','牌照饰板',graph,(-2.413,0,.523),(.025,.475,.15),.012)
            box(group,'Plate','牌照底板',ink,(-2.429,0,.523),(.010,.442,.127),.004)
            # Inset geometric EV 01 mark.
            glyphs=[[(0,1),(1,1)],[(0,1),(0,0),(1,0)],[(0,.5),(.85,.5)],[(1.4,1),(1.9,0),(2.4,1)],
                    [(3.2,1),(4.2,1),(4.2,0),(3.2,0),(3.2,1)],[(4.7,.82),(5,1),(5,0)]]
            tubes(group,'RearMonogram','尾标',metal,
                  [[skinpoint((2.5-x)*.091,.652+z*.042,.009) for x,z in line] for line in glyphs],.0038)
            strokes=[
                [(0,1),(.43,0),(.86,1)],[(2,1),(1.2,1),(1.2,0),(2,0)],[(1.2,.5),(1.85,.5)],
                [(3.2,1),(2.5,1),(2.4,.87),(2.4,.13),(2.5,0),(3.2,0)],
                [(3.6,1),(4.55,1)],[(4.075,1),(4.075,0)],
                [(5.03,1),(5.73,1),(5.81,.88),(5.81,.12),(5.73,0),(5.03,0),(4.95,.12),(4.95,.88),(5.03,1)],
                [(6.2,0),(6.2,1),(6.97,1),(7.03,.89),(7.03,.59),(6.97,.49),(6.2,.49)],[(6.6,.49),(7.05,0)]]
            tubes(group,'PlateLettering','展车铭牌',metal,
                  [[(-2.435,(3.52-x)*.047,.495+z*.056) for x,z in line] for line in strokes],.0028,6)
            tubes(group,'Spoiler','后缘鸭尾',paint,
                  [[skinpoint(t,deck,.002) for t in ts]],.013)


def roadwheels(root):
    for x,y,code,zh in [(1.475,.815,'FL','左前'),(1.475,-.815,'FR','右前'),(-1.475,.820,'RL','左后'),(-1.475,-.820,'RR','右后')]:
        sg=1 if y>0 else -1
        c=Vector((x,y,.35))
        parent=node(root,'Wheel_'+code,zh+'轮',c,desc='有效滚动半径 350 mm，中心绕车轴旋转。')
        def polar(t,r,d):
            return c+Vector((r*cos(t),sg*d,r*sin(t)))
        def lathe(n,title,mat,pr):
            # Profile in (axial offset, radius), back to front.
            return grid(parent,n+'_'+code,zh+title,mat,seq(0,tau,96),pr,lambda t,p:polar(t,p[1],p[0]),sg>0)
        tread=[(-.101,.250),(-.111,.259),(-.119,.302),(-.115,.327),(-.105,.342),(-.087,.349)]
        for d in [-.06,-.020,.020,.06]:
            tread.extend([(d-.004,.35),(d-.002,.344),(d+.002,.344),(d+.004,.35)])
        tread.extend([(.087,.349),(.105,.342),(.115,.327),(.118,.311),(.117,.295),(.114,.274),(.107,.254),(.098,.251)])
        lathe('Tyre','轮胎',rubber,tread)
        lathe('Rib','胎侧防擦条',black,[(.116,.278),(.118,.28),(.119,.284),(.116,.286)])
        lathe('Bead','胎肩饰线',rubber,[(.118,.302),(.12,.303),(.12,.306),(.118,.307)])
        sipes=[]
        for i in range(72):
            for side in (-1,1):
                a=tau*(i+.18*side)/72
                sipes.append([polar(a+q*.043,r,d*side) for q,r,d in
                    [(0,.3484,.066),(.44,.3474,.087),(.73,.3404,.105),(1,.3254,.115)]])
        tubes(parent,'Tread_'+code,zh+'胎肩排水纹',black,sipes,.0016,6)
        lathe('Barrel','轮辋',graph,[(-.103,.238),(-.102,.254),(.098,.254),(.108,.255),(.112,.246),(.105,.229),(-.101,.229),(-.103,.238)])
        lathe('Rim','车削亮边',metal,[(.108,.248),(.112,.249),(.115,.244),(.112,.24),(.106,.239)])
        for n,title,mat,pr in [('Hub','轮毂',graph,[(.066,.001),(.066,.079),(.092,.093),(.098,.076),(.095,.003)]),('Hubcap','轮毂中心盖',metal,[(.093,.001),(.093,.037),(.099,.034),(.0995,.001)])]:
            lathe(n,title,mat,pr)
        def blades(n,mat,profile,d1,d2,instances=5):
            vs,fs=[],[]
            for j in range(instances):
                start=len(vs)
                N=len(profile)
                for d in (d1,d2):
                    for r,a in profile:
                        vs.append(polar(tau*j/instances+a,r,d))
                fs.extend([tuple(range(start+N-1,start-1,-1)),tuple(range(start+N,start+2*N))])
                for i in range(N):
                    h=(i+1)%N
                    fs.append((start+i,start+h,start+h+N,start+i+N))
            if sg>0:
                fs=[f[::-1] for f in fs]
            return solid(parent,n+'_'+code,zh+'轮辐',mat,vs,fs,False,.0015)
        blades('Spoke',ink,[(.057,-.32),(.227,-.118),(.246,-.089),(.244,.484),(.206,.42),(.066,.358)],.070,.101)
        blades('SpokeFace',metal,[(.065,-.285),(.217,-.111),(.241,-.079),(.24,.032),(.199,.024),(.069,.012)],.101,.109)
        blades('SpokeSplit',metal,[(.081,.109),(.203,.312),(.24,.348),(.24,.448),(.191,.399),(.082,.229)],.101,.106)
        blades('AeroBlade',graph,[(.132,.097),(.226,.112),(.236,.251),(.205,.243)],.101,.104)
        blades('CapMark',ink,[(.006,-.282),(.029,-.30),(.035,-.09),(.014,.13)],.0995,.102)
        tubes(parent,'Lugs_'+code,zh+'车轮螺母',metal,[[polar(t,.056,.092),polar(t,.056,.103)] for t in seq(0,tau,5)[:-1]],.009,6)


def build():
    global paint,glass,graph,ink,metal,white,red,ice,rubber,black,centres
    centres={}
    paint=material('Pearl','86968F',.72,.266)
    glass=material('Glass','142125',.52,.135,alpha=.89)
    ink=material('Carbon','111A22',.37,.24)
    graph=material('Graphite','42484D',.76,.245)
    metal=material('Polished','D3DFEB',.89,.2)
    white=material('Signature','DBFAFF',.16,.19,3.2)
    ice=material('Ice','B8E4FC',.54,.18,1.15)
    red=material('Red','FF1729',.17,.19,1.8)
    rubber=material('Tyre','242628',0,.64)
    black=material('Joint','0E1116',0,.52)
    out=node(None,'Exterior','车身外观')
    body_panels(out)
    fascia(out)
    roadwheels(node(None,'Wheels','车轮'))
    monocoque(node(None,'Body_Structure','白车身与纵向承载骨架'))
    seats(node(None,'Interior','五座智能座舱'))


def rail(root,name,title,mat,path,breadth,depth,desc=''):
    """Octagonal section swept in the longitudinal-vertical plane."""
    vs,fs=[],[]
    path=list(map(Vector,path))
    for i,pt in enumerate(path):
        tangent=(path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
        across=Vector((0,1,0))
        normal=tangent.cross(across).normalized()
        across=normal.cross(tangent)
        for u,v in [(-.5,-.31),(-.34,-.5),(.34,-.5),(.5,-.31),(.5,.31),(.34,.5),(-.34,.5),(-.5,.31)]:
            vs.append(pt+across*(u*breadth)+normal*(v*depth))
        if i:
            for j in range(8):
                a=(i-1)*8+j
                b=(i-1)*8+(j+1)%8
                fs.append((a,b,b+8,a+8))
    fs.extend((tuple(reversed(range(8))),tuple(range(len(vs)-8,len(vs)))))
    return solid(root,name,title,mat,vs,fs,False,desc=desc)


def monocoque(root):
    alloy=material('Alloy','798D9C',.69,.32)
    reinforcement=material('UHSS','326180',.62,.3)
    zone=material('Crush','D98643',.53,.3)
    for sign,code,zh in [(1,'F','前'),(-1,'R','后')]:
        carrier=node(root,code+'Crossmember',zh+'部承载总成')
        box(carrier,'CrashBeam_'+code,zh+'防撞梁',metal,(2.222*sign,0,.451),(.096,1.552,.135),.027,
            desc='横向分配碰撞载荷至两侧吸能盒，未进行碰撞仿真。')
        for sg,k,side in [(1,'L','左'),(-1,'R','右')]:
            pos=code+k
            y=.51*sg
            rail(carrier,'Longeron_'+pos,side+zh+'纵梁',alloy,
                 [(sign*.91,.73*sg,.267),(sign*1.23,y,.445),(sign*1.85,y,.453),(sign*2.02,y,.454)],.082,.117,
                 '与吸能盒及门槛梁连接，提供前后纵向载荷通道。')
            box(carrier,'CrushCan_'+pos,side+zh+'吸能盒',zone,(sign*2.095,y,.454),(.163,.116,.124),.012)
            box(carrier,'StrutMount_'+pos,side+zh+'减振器塔座',alloy,(sign*1.475,.584*sg,.714),(.202,.22,.049),.019)
            tubes(carrier,'Tower_'+pos,side+zh+'塔座支柱',reinforcement,
                  [[(sign*(1.475+q*.226),y,.46),(sign*(1.475+q*.073),.59*sg,.712)] for q in (-1,1)],.039,8)
        box(carrier,'Bulkhead_'+code,zh+'围板',alloy,(.996*sign,0,.576),(.033,1.481,.506),.014,(0,-sign*.085,0))
    for sg,k,side in [(1,'L','左'),(-1,'R','右')]:
        box(root,'Sill_'+k,side+'门槛加强梁',reinforcement,(0,sg*.771,.263),(2.113,.157,.168),.028,
            desc='连接前后纵梁及 B 柱下接点，形成乘员舱下侧的连续边界。')
        box(root,'BatteryFlange_'+k,side+'电池包安装边梁',metal,(0,sg*.684,.212),(2.078,.055,.043),.009)
        for n,x in enumerate([-.73,-.26,.26,.73]):
            box(root,'Mount'+k+str(n),side+'电池包安装耳 '+str(n+1),metal,(x,sg*.68,.165),(.114,.103,.046),.010)
        A=[(1.014,sg*.806,.277),(.995,sg*.8,.894)]
        A+=[(x,sg*(width(x)-.133-.33*rise(x)),belt(x)+rise(x)-.028) for x in seq(.934,.44,11)]
        rail(root,'APillar_'+k,side+'侧 A 柱',alloy,A,.056,.062)
        B=[(-.114,sg*.792,.262),(-.124,sg*.755,.88),(-.140,sg*.708,1.1),(-.16,sg*.612,1.386)]
        rail(root,'BPillar_'+k,side+'侧 B 柱',reinforcement,B,.061,.097,'把侧面载荷引向车顶、门槛和座椅横梁。')
        C=[(-1.01,sg*.807,.275),(-1.018,sg*.816,.966),(-1.113,sg*.738,1.121),(-.85,sg*.674,1.246)]
        rail(root,'CPillar_'+k,side+'侧 C 柱',alloy,C,.078,.098)
        rail(root,'Cantrail_'+k,side+'顶纵梁',alloy,[(x,sg*(width(x)-.133-.33*rise(x)),belt(x)+rise(x)-.027) for x in seq(-.89,.45,28)],.071,.05)
    for i,x in enumerate((-.858,-.14,.427)):
        y,z=cabin(x,1)[1:]
        box(root,'RoofBow_'+str(i),'顶盖横梁 '+str(i+1),metal,(x,0,z-.027),(.083,y*2-.038,.038),.01)
    box(root,'Floorpan','乘员舱承载地板',alloy,(0,0,.335),(2.00,1.55,.012),.005)
    for i,x in enumerate((-.933,-.51,-.116,.278,.929)):
        box(root,'SeatBeam_'+str(i),'地板横梁 '+str(i+1),alloy,(x,0,.371),(.106,1.5,.06),.01)


def seats(root):
    leather=material('Ivory','DED6C9',0,.52)
    insert=material('Sand','BBAF9F',0,.55)
    cloth=material('Carpet','424E57',.01,.67)
    walnut=material('Wood','916B55',.1,.41)
    screen=material('LCD','0B2437',.18,.17,.17)
    glow=material('LED','6CE4F3',.12,.2,1.05)
    box(root,'Carpeting','地毯',cloth,(0,0,.404),(2.01,1.554,.013),.006)
    # Front seats and the three independently detailed rear backrests.
    for code,x,y,w,title in [('FL',.14,.394,.53,'驾驶座'),('FR',.14,-.394,.53,'副驾驶座'),
                              ('RL',-.655,.49,.454,'左后座'),('RC',-.655,0,.448,'中后座'),('RR',-.655,-.49,.454,'右后座')]:
        front=code.startswith('F')
        obj=node(root,'Seat_'+code,title,(x,y,.477))
        h=.56 if front else .474
        box(obj,'Cushion_'+code,title+'坐垫',leather,(x,y,.515),(.488,w,.124),.055,(0,-.086,0))
        box(obj,'Squab_'+code,title+'坐垫中部',insert,(x+.03,y,.567),(.352,w*.676,.041),.019,(0,-.086,0))
        box(obj,'Back_'+code,title+'靠背',leather,(x-.24,y,.555+h/2),(.131,w,h),.062,(0,-.163,0))
        box(obj,'BackInset_'+code,title+'腰托',insert,(x-.18,y,.566+h/2),(.089,w*.674,h*.851),.044,(0,-.163,0))
        for j,k in [(-1,'A'),(1,'B')]:
            box(obj,'Wing_'+code+k,title+'侧翼',leather,(x-.166,y+j*w*.382,.55+h/2),
                (.145,.091,h*.79),.045,(0,-.16,.09*j))
        tubes(obj,'Trim_'+code,title+'缝边',leather,
              [[(x-.126-.16*(z-.56-h*.5),y+j*w*.252,z) for z in [.61,.545+h*.866]] for j in (-1,1)],.004)
        tubes(obj,'HeadSupport_'+code,title+'头枕支杆',metal,
              [[(x-.288,y+.075*j,.54+h),(x-.29,y+.075*j,.63+h)] for j in (-1,1)],.009)
        box(obj,'Headrest_'+code,title+'头枕',leather,(x-.29,y,.676+h),(.151,w*.608,.167),.055,(0,-.126,0))
        if front:
            box(obj,'SeatRail_'+code,title+'滑轨',ink,(x,y,.441),(.443,.381,.059),.015)
    box(root,'Console','中央扶手',graph,(.31,0,.554),(.91,.234,.273),.038)
    box(root,'Armrest','中央扶手盖',insert,(.074,0,.703),(.42,.23,.087),.041)
    box(root,'ConsoleInlay','充电托盘',ink,(.487,0,.695),(.323,.186,.024),.011)
    dash=node(root,'Dashboard','仪表板模块')
    box(dash,'Fascia','中控台',graph,(.824,0,.775),(.34,1.532,.248),.057)
    box(dash,'FasciaInlay','仪表板木纹饰板',walnut,(.655,0,.766),(.037,1.441,.073),.015)
    box(dash,'Ambient','氛围灯带',glow,(.633,0,.804),(.012,1.451,.009),.004)
    for j,y in enumerate([.621,.254,-.223,-.597]):
        box(dash,'VentSlot_'+str(j),'空调出风口 '+str(j+1),ink,(.643,y,.841),(.056,.195,.045),.016)
        box(dash,'VentFin_'+str(j),'出风口叶片 '+str(j+1),metal,(.613,y,.841),(.01,.164,.007),.003)
    for key,title,y,z,w,h in [('Center','中央触控屏',-.018,.859,.359,.244),('Cluster','组合仪表',.388,.941,.36,.121)]:
        box(dash,key+'Display',title,ink,(.62,y,z),(.032,w,h),.015)
        box(dash,key+'LCD',title+'显示层',screen,(.602,y,z),(.005,w-.021,h-.023),.002)
        tubes(dash,key+'Dials',title+'状态条',glow,
              [[(.598,y+.133,z+t),(.598,y+.133-d,z+t)] for t,d in [(.025,.095),(.003,.127),(-.019,.056)]],.003)
        tubes(dash,key+'Meter',title+'速度弧',glow,
              [[(.598,y-.068+.035*cos(a),z+.03*sin(a)) for a in seq(-.35,pi+.35,30)]],.003)
    pos=(.438,.385,.837)
    tubes(root,'UpperColumn','方向机上柱',graph,[[pos,(.71,.385,.79)]],.034,12)
    steer=node(root,'SteeringWheel','方向盘',pos)
    pts=[(.438,.385+.174*cos(a),.837+max(-.134,.167*sin(a))) for a in seq(0,tau,67)]
    tubes(steer,'SteerRim','真皮轮缘',ink,[pts],.018,10)
    box(steer,'Airbag','方向盘气囊',graph,(.433,.385,.823),(.076,.136,.124),.034)
    tubes(steer,'SteerBezel','方向盘辐条',graph,[[pos,(.438,y,z)] for y,z in [(.552,.824),(.218,.824),(.385,.706)]],.021)
    box(steer,'SteerButton','方向盘开关',metal,(.393,.385,.84),(.011,.069,.011),.004)
    for k,name,y,w in [('Accelerator','加速踏板',.292,.055),('BrakePedal','制动踏板',.43,.093)]:
        box(root,k,name,metal,(.842,y,.504),(.035,w,.112),.009,(0,.345,0))
    for sg,k,title in [(1,'L','左'),(-1,'R','右')]:
        for j,x in enumerate((-.561,.469)):
            code=k+str(j)
            box(root,'DoorCard_'+code,title+'门内饰',cloth,(x,sg*.82,.638),(.856,.06,.421),.029)
            box(root,'DoorPull_'+code,title+'侧扶手',leather,(x,sg*.773,.672),(.43,.095,.062),.03)
            box(root,'DoorWood_'+code,title+'侧木纹条',walnut,(x,sg*.785,.823),(.709,.016,.038),.008)
