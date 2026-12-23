// Sample the actual kinematics, including differential action, spin slow-down and steering.
const step=1/24, corners=['FL','FR','RL','RR']
function suspension(v){
  if(!v.options.bump)return null
  const items={}
  for(const {id,o} of v.objects){
    if(o.userData.inner||/^(Shaft|Damper|ShockMount|Strut|Spring)_(FL|FR|RL|RR)$/.test(id)||id==='Rack'||id==='RackBellows'){
      const {position:p,quaternion:q,scale:s}=o
      items[id]=[p.x,-p.z,p.y,q.w,q.x,-q.z,q.y,s.y,s.z]
    }
  }
  return {items,height:corners.map(c=>v.db.get('Wheel_'+c).o.position.y),
          roll:v.db.get('Exterior').o.rotation.x}
}

export function createMotion(v,send){
  const sent=new Map(),history=new WeakMap()
  let active=false,seq=0,elapsed=0,last=''
  function reset(){sent.clear();elapsed=0;last=''}
  function advance(delta,playing,s){
    if(!active)return delta
    if(!playing){elapsed=0;return 0}
    // Let Blender catch up rather than discarding simulation frames.
    if(!last||sent.size>=2)return 0
    elapsed+=delta
    if(elapsed<step)return 0
    // The browser may be slower than the requested playback rate. Advance by
    // exactly one simulation frame without banking wall-clock lag across speed changes.
    elapsed%=step
    return step
  }
  function update(s,playing,sample){
    if(sample&&sample.t===s.t&&v.options.rot)history.set(sample,{...v.options.rot})
    if(!active||sent.size>=2)return
    const {t,distance,speed,soc,power,rpm}=s
    const rot=corners.map(c=>v.options.rot[c])
    const key=[t,playing,v.options.bump,...rot].join('/')
    if(last===key)return
    const frame=1+Math.round(t*24)
    const packet={seq:++seq,frame,t,distance,speed,soc,power,rpm,rot,playing,suspension:suspension(v)}
    sent.set(seq,frame)
    last=key
    send(packet)
  }
  function receive(reply){
    if(!sent.has(reply.seq))return
    if(sent.get(reply.seq)!==reply.frame)throw Error('Blender 时间轴与网页仿真帧号不一致')
    sent.delete(reply.seq)
  }
  function seek(sample){
    if(history.has(sample))v.options.rot={...history.get(sample)}
    reset()
  }
  return {update,advance,receive,seek,reset,enable(value){active=value;reset()}}
}
