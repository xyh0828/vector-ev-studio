import catalog from './chassisInfo.mjs'
import {spec} from './sim.mjs'
const mat={Alloy:'铝合金',Polished:'抛光合金',UHSS:'高强度钢',Crush:'铝合金挤压型材',Pearl:'冲压外板与珠光漆',Glass:'汽车玻璃',Joint:'弹性体密封条',Graphite:'深色工程塑料',Carbon:'复合材料',Signature:'LED 导光件',Ice:'透明灯罩',Red:'红色透镜',Sand:'合成革',Carpet:'纤维织物',LED:'发光组件',LCD:'玻璃显示模组',Wood:'装饰木纹饰板',Ivory:'浅色合成革',Tyre:'橡胶与帘线'}
const body=[
 [/^AeroBlade_/,'轮辐之间的导流片随车轮旋转，改变轮辋开口。模型用于观察布置，未计算风阻变化。','轮辐、轮辋、制动盘','石墨色导流饰板'],
 [/^CapMark_/,'中心盖上的饰纹随车轮转动，可用来辨认车轮的旋转方向。','轮毂中心盖、轮毂','碳纤维纹饰件'],
 [/^Bead_/,'环形饰线位于胎肩，用来辨认胎面与胎侧的交界。','胎面、胎侧、胎肩排水纹','轮胎橡胶'],
 [/^Rib_/,'凸起的防擦条布置在胎侧，可观察它与轮辋外缘的相对位置。','胎侧、轮辋外缘','轮胎橡胶'],
 [/^Tread_/,'胎肩沟纹为接地面附近的积水留出通道。几何仅作示意，未计算湿地抓地力。','胎面、胎肩、胎侧','轮胎橡胶'],
 [/^Tyre/,'通过与地面的接触区域传递牵引力、制动力和侧向力，滚动半径决定速度与角速度的换算。','轮辋、车轮、路面'],
 [/^Spoke|^Barrel|^Rim/,'轮辋承托轮胎胎圈，轮辐把径向载荷和转矩传向轮毂。外缘亮面用于区分轮辐截面。','轮毂、轮胎、螺母','铝合金轮辋及轮辐'],
 [/^Lugs|^Hub/,'轮毂法兰与紧固件共同定位车轮，端面摩擦传递转矩。中心盖覆盖轴端。','半轴法兰、轮辐、轮毂轴承','铝合金、钢紧固件'],
 [/^Wheel/,'车轮绕半轴旋转，左右驱动轮的平均角速度对应差速器壳转速。','制动盘、轮架、半轴'],
 [/^Door(Card|Pull|Wood)/,'内衬覆盖车门内板，组合扶手、拉手和饰条。门板开启时与外板绕同一铰链转动。','车门、门框、座舱'],
 [/Gasket|Joint|Shutline|Seam/,'两覆盖件之间的接缝容纳装配偏差与密封材料，隔开水、灰尘和气流。','相邻覆盖件、门框'],
 [/Frame_|Waist_|Window_.*Pillar|Rail$/,'沿窗框或覆盖件边缘连续布置，遮盖接缝并承托相邻装饰件。','窗玻璃、侧围外板'],
 [/^Port|^ChargeFlap/,'外盖沿铰链开启，露出车端充电插座和导电触点。触点数量为示意。','充电插座、车载充电机、直流快充线束'],
 [/^Door|^Hood|^Tailgate|^Handle|^Bonnet|^Deck/,'开闭件绕铰链转动。沿板件周围保留装配间隙，门把手提供解锁与开门操作位置。','门框、铰链、密封件'],
 [/^Canopy|^Sunroof|^Windshield|^Window|^Quarter|^Backlight/,'透明区域兼顾座舱视野和采光，边缘通过包边和密封条连接围护结构。','车顶横梁、门框、密封条'],
 [/Light|Lamp|DRL|Projectors|RedBar|TailEdge|TailBlade|TailMask|MirrorStrip/,'光源、透镜、反射与导光件按照明和信号需求分布，灯具形状配合车身曲面。','低压线束、灯具控制器、覆盖件'],
 [/Mirror|Reflector/,'镜片反射车辆侧后方光线，镜座把镜壳固定在前门上。','前门、调节支座、转向灯'],
 [/Arch|Lip_|Heel|Overhang|Fender|Rocker|Apron|Liner|Seal_/,'轮罩和侧裙在车轮周围形成连续包覆面，并为转向与悬架跳动留出空间。','车轮、车身侧围、门槛'],
 [/AirBlade|AirCurtain|Grille|Intake|LipTrim|Valance|Diffuser|Spoiler|Finisher/,'导流部件改变局部气流方向，平衡冷却进气和外形阻力。模型仅展示布置，未进行流场求解。','保险杠、散热器、底护板'],
 [/Face|Bumper|Badge|Plate|Registration/,'端部外板覆盖车身端面，集成灯具、装饰件和进气开口，后方另设结构防撞梁。','防撞梁、灯组、车身覆盖件'],
 [/CrushCan/,'吸能盒连接保险杠横梁与纵梁，设计意图是通过轴向塑性压溃消耗能量。','防撞梁、车身纵梁'],
 [/BatteryFlange|^Mount/,'沿门槛纵向布置电池包安装面，把托盘载荷传给下车身结构。','电池托盘、紧固件、门槛梁'],
 [/StrutMount|Tower/,'减振器塔座承接悬架上支点的力，支柱把载荷传向周围车身骨架。','悬架弹簧、减振器、纵梁'],
 [/Pillar|Cantrail|RoofBow|Sill/,'连接车顶边梁、门柱与门槛，构成围绕乘员舱的承载环。','顶盖横梁、侧围、地板'],
 [/^F.*member|^R.*member|Floorpan|SeatBeam|Bulkhead|Longeron|CrashBeam/,'纵向与横向构件通过结构节点传递载荷。载荷路径仅作原理示意。','前后纵梁、门槛梁、座椅安装座'],
 [/Seat|Head|Cushion|^Back|Trim_|Squab|Wing_/,'座椅表面分布乘员接触压力，骨架和安装座将载荷传递到底板。','座椅导轨、地板横梁'],
 [/^Steer|UpperColumn/,'方向盘经转向柱带动转向机，前轮依据轴距、轮距和目标转角进行阿克曼转向。','转向柱、转向机、前轮'],
 [/Accelerator|BrakePedal/,'踏板行程转换为驱动或制动请求。制动时优先分配可接受的能量回收功率。','电驱控制器、制动控制器、BMS'],
 [/^Airbag/,'方向盘中央区域为驾驶员气囊模块的示意安装位置，模型未模拟展开。','方向盘、转向柱'],
 [/VentFin|VentSlot/,'风口叶片改变送风方向，引导经过换热器调温的空气进入乘员舱。','空调蒸发器、仪表板'],
 [/^Cluster|^Center|Ambient/,'显示面板和发光元件构成驾驶信息区域。座舱内图案为静态示意，实时数值见网页参数面板。','仪表板、低压供电、车辆控制器'],
 [/Fascia|Dashboard/,'仪表板承载组合仪表、中控显示屏和出风口，面板下方留有线束及通风通道。','前围板、出风口、显示器'],
 [/Armrest|Console/,'中央扶手区向前排提供手臂支承、置物和移动设备充电位置。','座椅、地板、低压供电'],
 [/Carpeting/,'覆盖座舱承载地板，提供耐磨接触面并隔离下部结构。','地板、座椅导轨、中央扶手']
]
const descriptions={
 Exterior:['覆盖承载结构并引导车身周围气流。外形阻力系数为概念设计假设。','车身骨架、密封条、灯具'],
 Body_Structure:['围绕乘员舱构成封闭承载环，前后纵梁与横梁共同分散载荷。','前后副车架、电池边框、门槛梁'],
 Interior:['构成五座乘员舱，集成驾驶操作、显示、储物和乘坐支承。','座舱地板、仪表台、低压系统']
}

const englishTerms={
 Body_Structure:'Body-in-white',Exterior:'Exterior bodywork',Interior:'Five-seat cabin',Battery_System:'Traction battery',
 Battery_Lid_Skin:'Sealing liner',Battery_In:'Coolant inlet',Battery_Out:'Coolant outlet',Battery_Shield:'Pack underguard',
 Battery_Cooling:'Battery cold plate',Battery_Channels:'Cold plate channels',Battery_Bridges:'Intermodule busbars',
 Lid_Stamping:'Stamped cover ribs',Lid_Studs:'Cover bolts',BMS_Sampling:'Cell monitoring board',
 Pack_Positive:'Main positive contactor',Pack_Negative:'Main negative contactor',Pack_NTC:'Module thermistors',
 Pack_Service:'Service disconnect',Pack_Connector:'Battery HV outlet',Bus:'Cell busbars',Tabs:'Cell terminals',
 Cartridge:'Module frame',Compression:'Compression plate',Vent:'Cell vents',
 BatteryFlange:'Battery mounting flange',Cantrail:'Roof side rail',Floorpan:'Cabin floor pan',
 FCrossmember:'Front structural assembly',RCrossmember:'Rear structural assembly',StrutMount:'Strut mount',Tower:'Tower support',
 APillar:'A-pillar',BPillar:'B-pillar',CPillar:'C-pillar',Longeron:'Longitudinal member',RoofBow:'Roof crossmember',SeatBeam:'Floor crossmember',
 Brake_System:'Hydraulic brakes',BrakeStrip:'Caliper stripe',Piston:'Opposed pistons',Disc:'Friction rings',
 DiscHat:'Disc hat',VentSlot:'Ventilation vanes',Rotor:'Ventilated disc rotor',Carrier:'Hub bearing',AxleFlange:'Axle flange',
 Electrical_System:'Electrical power distribution',Charge_Inlet:'Charging inlet',DC_Link:'Traction DC bus',HV_DC_Port:'DC fast charge cable',
 HV_DCDC:'DC/DC converter cable',HV_Front:'Front traction HV cable',HV_Rear:'Rear traction HV cable',HV_OBC:'On-board charger cable',
 LV_Battery:'12 V battery',LV_Lid:'12 V battery cover',LV_Link:'Low voltage supply',LV_Return:'Low voltage return',Post:'12 V post',
 DCDC:'DC/DC converter',OBC:'On-board charger',PDU:'Power distribution unit',
 Canopy:'Roof and windscreen',PortDoor:'Charge flap panel',PortBase:'Charge socket',PortPinA:'Charging contacts A',PortPinB:'Charging contacts B',
 ChargeFlap:'Charge port flap',MirrorStrip:'Mirror turn signal',Reflector:'Mirror glass',AirCurtain:'Air curtain inlet',Seal:'Wheel arch seal',
 DRL:'Daytime running light',DRLReturn:'Headlamp position strip',DRLWing:'Headlamp wing',FrontFace:'Front fascia',
 Grille:'Active grille shutters',Intake:'Lower intake grille',LightBand:'Position light bar',LipTrim:'Intake surround',
 FrontValance:'Front splitter',RearValance:'Rear lip',RedBar:'Tail light bar',Registration:'Number plate trim',TailBlade:'Reflex reflector',
 TailEdge:'Stop lamp',TailMask:'Tail lamp support',RearFace:'Rear fascia',Rocker:'Side skirt',RockerAccent:'Skirt accent',
 Backlight:'Rear windscreen',Deck:'Deck panel',Tailgate:'Liftgate',Bonnet:'Hood outer skin',QuarterL:'Left quarter glass',QuarterR:'Right quarter glass',
 Gear_1:'Input pinion',Gear_2:'First-stage wheel',Gear_3:'Intermediate pinion',Gear_4:'Final drive wheel',
 Gear_Plug:'Gear recess marks',Gear_Web:'Gear web reinforcement',Gear_Base:'Gearbox mount',Gear_Case:'Gearbox casing',
 Gear_Race:'Bearing carrier',Gear_Plate:'Gearbox end plate',Intermediate:'Intermediate shaft',Layshaft_Spin:'Compound layshaft',
 Endbells:'Motor end shields',Endbolts:'End shield bolts',Jacket:'Motor cooling jacket',Ribs:'Motor housing ribs',Magnets:'Rotor magnets',
 Rotor_Axis:'Rotor shaft',Motor_Spin:'Rotor assembly',Output_Bearing:'Output bearing',Diff_Cage:'Differential carrier',
 Diff_Hub:'Differential hub',Differential:'Differential gears',Output_Spin:'Differential and final gear',Phase:'Phase leads',
 SiC:'SiC power modules',Windings:'Three-phase windings',Stator_Teeth:'Stator teeth',CV_Shaft:'Driveshaft',Shaft:'Halfshaft assembly',
 Sway:'Anti-roll bar',UpperA:'Forward upper link',UpperB:'Aft upper link',LowerA:'Forward lower link',LowerB:'Aft lower link',
 Spring:'Coil spring',Strut:'Spring seats and piston rod',ShockMount:'Lower damper mount',ToeLink:'Toe control link',
 Front_Suspension:'Front double wishbone suspension',Rear_Suspension:'Rear multi-link suspension',Arm:'Steering arm',Column:'Steering shaft',
 EPS:'Electric power steering motor',Rack:'Steering rack',RackBellows:'Rack boots',TieRod:'Tie rod',
 Ambient:'Ambient light strip',Carpeting:'Cabin carpet',Fascia:'Instrument panel',FasciaInlay:'Dashboard trim',ConsoleInlay:'Charging tray',
 VentFin:'Air vent vanes',DoorCard:'Door trim panel',DoorPull:'Door armrest',DoorWood:'Door wood trim',Back:'Seat back',BackInset:'Lumbar pad',
 Wing:'Seat bolster',Trim:'Seat piping',HeadSupport:'Head restraint rods',UpperColumn:'Upper steering column',
 SteerBezel:'Steering wheel spokes',SteerButton:'Steering wheel switches',SteerRim:'Steering wheel rim',Airbag:'Driver airbag',
 Thermal_System:'Thermal management',Cool_Front:'Front drive coolant line',Cool_In:'Cold plate supply',Cool_Out:'Cold plate return',
 Cool_Radiator:'Radiator outlet',Cool_Rear:'Rear drive coolant line',Cool_Return:'Rear drive return',Cool_Supply:'Radiator supply',
 Cool_Valve:'Valve-to-chiller line',AC_Discharge:'Refrigerant discharge',AC_Suction:'Refrigerant suction',AC_Liquid:'Liquid line',
 Chiller_Fins:'Chiller plates',Fan:'Electric fans',Pump:'Electric coolant pump',Pump_Band:'Pump seal',Reservoir:'Expansion tank',
 Solenoids:'Solenoid valves',Valve_Block:'Multi-port valve',Barrel:'Wheel barrel',Rim:'Machined rim edge',
 Spoke:'Wheel spokes',SpokeFace:'Machined spoke faces',SpokeSplit:'Spoke branches',Lugs:'Wheel nuts',
 AeroBlade:'Wheel aero inserts',CapMark:'Center cap trim',Bead:'Tire shoulder stripe',Rib:'Sidewall protection rib',Tread:'Tire shoulder grooves'
}
const direction={FL:'Front left',FR:'Front right',RL:'Rear left',RR:'Rear right',RC:'Rear centre',F:'Front',R:'Right',L:'Left'}
function english(id){
 if(englishTerms[id])return englishTerms[id]
 const match=id.match(/^Battery_Cell_(\d+)_(\d+)$/)
 if(match)return 'Prismatic cell '+match[1]+'-'+match[2]
 let term=id,where='',number=''
 if(/^[FR]_/.test(term)){
    where=term[0]==='F'?'Front ':'Rear '
    term=term.slice(2)
    if(term==='Rotor')return where+'rotor core'
 }else if(/^Door(Card|Pull|Wood)_/.test(term)){
    where=direction[(id.endsWith('1')?'F':'R')+id.at(-2)]+' '
    term=id.slice(0,-3)
 }else if(/^Mount[LR]/.test(term)){
    return direction[id[5]]+' battery bracket '+(+id[6]+1)
 }else if(/^[LR].+Rail$/.test(term)){
    where=direction[term[0]]+' '
    term=term.slice(1)
 }else if(/_(FL|FR|RL|RR|RC|L|R|F)[AB]?$/.test(term)){
    const [,key,suffix]=term.match(/_(FL|FR|RL|RR|RC|L|R|F)([AB]?)$/)
    where=(/^(Bulkhead|CrashBeam)_R$/.test(term)?'Rear':direction[key])+' '
    term=term.slice(0,term.lastIndexOf('_'))
    if(suffix)number=' '+suffix
 }
 if(/_[PN]$/.test(term)){
    number=term.startsWith('AC_')?(id.endsWith('_P')?' A':' B'):(id.endsWith('_P')?' (+)':' (−)')
    term=term.slice(0,-2)
 }
 if(!englishTerms[term]&&/\d+[AB]?$/.test(term)){
    number=' '+term.match(/\d+[AB]?$/)[0]
    term=term.replace(/_?\d+[AB]?$/,'')
 }
 const label=englishTerms[term]||term.replace('Window_F','FrontWindow').replace('Window_R','RearWindow')
   .replaceAll('_',' ').replace(/([a-z])([A-Z])/g,'$1 $2')
 return where+label+number
}
export function getInfo(d,p){
 const q=spec(p),id=d.id,m=d.o.userData
 const [desc,related,material]=body.find(([pattern])=>pattern.test(id))?.slice(1)||descriptions[d.sys]||[]
 const info=catalog[id]||{desc:m.desc||desc,related,material:material||mat[d.mat?.name?.replace('EV_','')]||'多材料组合件',params:''}
 let current=''
 if(d.sys==='Battery_System')current=`${p.modules} 组 × 18 芯 · ${p.layout==='dual'?'双列':'单列'} · ${q.cells}S1P · ${q.voltage.toFixed(1)} V · 单体 ${q.ah.toFixed(2)} Ah · 标称 ${q.nominal.toFixed(2)} / 可用 ${p.capacity.toFixed(2)} kWh`
 if(d.sys.endsWith('Drive_Unit'))current=`${d.sys.startsWith('Front')?p.front:p.rear} kW · 减速比 ${p.ratio} ${m.teeth?'· '+m.teeth+' 齿':''}`
 if(d.sys==='Wheels')current=`有效半径 ${Math.round(1000*p.radius)} mm · 前 / 后轮距 ${Math.round(1000*p.trackF)} / ${Math.round(1000*p.trackR)} mm`
 if(['Exterior','Body_Structure','Interior'].includes(d.sys))current=`轴距 ${Math.round(1000*p.wheelbase)} mm · 离地间隙 ${Math.round(1000*p.clearance)} mm · ${d.sys==='Interior'?'五座':'设计风阻系数 0.24'}`
 if(d.sys.endsWith('Suspension'))current=`轮距 ${Math.round(1000*(d.sys==='Front_Suspension'?p.trackF:p.trackR))} mm · 离地间隙 ${Math.round(1000*p.clearance)} mm`
 if(d.sys==='Steering_System')current=`转向比 16 · 轴距 ${Math.round(p.wheelbase*1000)} mm`
 if(d.sys==='Electrical_System')current=`动力电池标称电压 ${q.voltage.toFixed(1)} V`
 const baseline=info.params.replace(/^基准\s*/,'')
 return {...info,english:english(id),baseline,current,params:[current&&'当前系统　'+current,baseline&&'基准设计　'+baseline].filter(Boolean).join('。')}
}
