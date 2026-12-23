// Use the displayed Three.js camera, including animated presets and OrbitControls.
function pose(v){
 const c=v.camera,view=c.view
 const ortho=!!c.isOrthographicCamera,distance=c.position.distanceTo(v.target)
 return {eye:c.position.toArray(),q:c.quaternion.toArray(),distance,ortho,fov:v.fov,
         height:ortho?(c.top-c.bottom)/c.zoom:2*distance*Math.tan(v.fov*Math.PI/360),
         aspect:view.fullWidth/view.fullHeight,shift:[view.offsetX/view.fullWidth,view.offsetY/view.fullHeight]}
}

// Blender transforms are single precision. Ignore inertial noise below the
// scene's floating point resolution to avoid resending an idle camera.
function signature(p){
 return [...p.eye,...p.q,p.distance,p.fov,p.height,...p.shift].map(Math.fround).join(',')+p.ortho
}

export function createOptics(v,send){
 let enabled=false,previous=''
 function update(){
   if(!enabled)return
   const data=pose(v),key=signature(data)
   if(previous===key)return
   send(data)
   previous=key
 }
 return {update,
    enable(on){
       enabled=on
       previous=''
       if(on)update()
    },
    receive(data){
       if(!enabled)return
       v.follow(data)
       previous=signature(pose(v))
    }
 }
}
