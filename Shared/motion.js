// The character sheets remain unchanged. Owner movement selects a single
// gait per command, with a short, distance-integrated ramp at either end.
export const captainMotion=Object.freeze({
 characterId:'NPC_001',visualScale:3,walkSpeed:1.5,runSpeed:4,
 walkStride:.75,runStride:.96
})
const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
export function remainingLength(from,path,index=0){
 let sum=0
 for(let j=index;j<path.length;j++){
  sum+=distance(from,path[j])
  from=path[j]
 }
 return sum
}

export function journey(actor,D,clip,currentSpeed=0){
 const frames=actor.atlas.clips[clip]
 const phase=actor.state==='Idle'?0:actor.phase/actor.atlas.clips[actor.state]
 const stride=actor.cycleMetres(clip)
 const top=clip==='Run'?actor.motion.runSpeed:actor.motion.walkSpeed
 const initial=Math.min(currentSpeed,top)
 const ramp=Math.min(.12,D/(2*top))
 const up=(top+initial)*ramp/2
 const cruise=Math.max(0,D-up-top*ramp/2)
 const brake=ramp+cruise/top
 const seconds=brake+ramp
 function sample(t){
  if(t>=seconds-1e-9)return {distance:D,speed:0,clip:'Idle',phase:0}
  let speed=top,distance=up+top*(t-ramp)
  if(t<ramp){
   speed=initial+(top-initial)*t/ramp
   distance=t*(speed+initial)/2
  }else if(t>=brake){
   speed=top*(seconds-t)/ramp
   distance=D-speed*(seconds-t)/2
  }
  const cycle=phase+distance/stride
  return {clip,speed,distance,phase:frames*(cycle-Math.floor(cycle))}
 }
 return {seconds,sample,distance:D,clip}
}
