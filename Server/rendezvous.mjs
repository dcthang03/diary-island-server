// Mọi điểm ở đây đều là mét trên mặt đất. Chỉ Traffic được thay đổi vị trí chân.
import {bearing} from '../Shared/character.js'

const axis=r=>[Math.cos(r),Math.sin(r)]
const horizontal=-Math.PI/4
const usable=(w,a,p)=>w.nav.walkable(p)&&w.grid.clear(p,p)&&
 (dist(a.position,p)<.12||!!w.grid.plan(a.position,p,false))
const others=(w,a,b)=>w.people.filter(c=>c!==a&&c!==b)
export function nearby(w,a,b,limit=Infinity){
 const angle=Math.atan2(a.position[1]-b.position[1],a.position[0]-b.position[0])
 for(const r of [2.45,2.95,2]){
  if(r>limit)continue
  for(const t of [0,1,-1,2,-2,3,-3,4]){
   const p=plus(b.position,axis(angle+t*Math.PI/4),r)
   if(w.free(p,a,.18)&&w.grid.clear(p,b.position)&&usable(w,a,p))return p
  }
 }
}
export function suitable(w,a,b){
 const p=a.position,q=b.position,d=dist(p,q)
 return d>=1.75&&d<=2.25&&Math.abs(project(p)[0]-project(q)[0])>=1.8&&
  w.grid.clear(p,q)&&others(w,a,b).every(c=>lineDistance(c.position,p,q)>.73)
}
export function seatPair(w,a,b,attempt){
 const center=mix(a.position,b.position,.5),crowd=others(w,a,b)
 const offsets=[[0,0]]
 const radius=[.65,1.35,2.3][attempt]
 for(let i=0;i<8;i++)offsets.push(plus([0,0],axis(horizontal+i*Math.PI/4),radius))
 if(attempt)offsets.push([0,0],minus(a.position,center),minus(b.position,center))
 for(const delta of offsets){
  const m=plus(center,delta)
  for(const tilt of [0,1,-1,2,-2,3,-3]){
   const u=axis(horizontal+tilt*Math.PI/12)
   const half=Math.abs(tilt)===3?1.09:1
   let p=plus(m,u,-half),q=plus(m,u,half)
   if(dist(a.position,p)+dist(b.position,q)>dist(a.position,q)+dist(b.position,p))[p,q]=[q,p]
   if(!w.grid.clear(p,q)||!crowd.every(c=>lineDistance(c.position,p,q)>.84))continue
   if(!usable(w,a,p)||!usable(w,b,q))continue
   return [p,q]
  }
 }
}
export function face(w,a,b){
 w.stop(a)
 a.direction=bearing(minus(b.position,a.position),16)
 a.idle(0)
}
