import {bearing} from '../character.js?v=013605594ba1a8c5'
import {zone} from '../owner/rules.js?v=319cf9f418560d6a'
import {key,center} from '../owner/lanes.js?v=468131b5aa81654e'

export const HZ=30,R=.35
const dt=1/HZ,zero=[0,0],gap=2*R+.002
const speed=a=>a.trip?(a.trip.run?a.motion.runSpeed:a.motion.walkSpeed):0
const ahead=a=>a.trip&&unit(minus(a.trip.path[0],a.position))
const right=([x,y])=>[-y,x]
const stable=(a,b)=>a.rank-b.rank

// Closest relative position over the entire tick, including the endpoints.
export function swept(a,u,b,v){
 const x=a[0]-b[0],y=a[1]-b[1],dx=u[0]-v[0],dy=u[1]-v[1]
 const t=clamp(-(x*dx+y*dy)/(dx*dx+dy*dy||1))
 return Math.hypot(x+t*dx,y+t*dy)
}
function neighbours(people){
 const cells=new Map(),size=5
 for(const a of people){
  const x=Math.floor(a.position[0]/size),y=Math.floor(a.position[1]/size),id=x+y*256
  a.near=[]
  for(let k=-1;k<=1;k++)for(let j=-1;j<=1;j++){
   const bucket=cells.get(id+k*256+j)
   if(bucket)for(const b of bucket)if(dist(a.position,b.position)<=size){
    b.near.push(a);a.near.push(b)
   }
  }
  if(!cells.has(id))cells.set(id,[])
  cells.get(id).push(a)
 }
}
const clearOf=(p,q,list)=>list.every(b=>lineDistance(b.position,p,q)>=gap-.000001)
export class Traffic{
 tick=0
 people=[]
 backlog=[]
 events=[]
 sequence=0
 stats={sweeps:0,min:Infinity,overlap:0,hits:0,swaps:0,arrived:0,waits:0,detours:0,reroutes:0,stuck:0,invalid:0}
 constructor(nav,epoch){
  this.nav=nav;this.grid=nav.grid;this.epoch=epoch
 }
 free(p,except,padding=0){
  return this.nav.walkable(p)&&this.people.every(b=>b===except||dist(p,b.position)>=gap+padding)
 }
 spawn(a,options){
  const p=options.find(q=>this.free(q,null,.18))
  if(!p){this.backlog.push({a,options});return false}
  Object.assign(a,{position:[...p],radius:R,wait:0,speed:0,moved:0,trip:null,command:0,rev:0})
  this.people.push(a);this.people.sort(stable)
  return true
 }
 remove(a){
  this.stop(a,'leave')
  this.people.splice(this.people.indexOf(a),1)
 }
 emit(a,kind){
  const t=a.trip
  const event={actor:a.id,command:this.epoch+'-'+a.command,version:++a.rev,tick:this.tick,kind,position:a.position}
  if(t){event.goal=t.path.at(-1);event.run=t.run
   if(['preview','confirm','reroute','yield','slot'].includes(kind))event.path=t.path.slice()}
  a.lastEvent=event
  this.events.push(event)
  if(this.events.length>1024)this.events.splice(0,256)
 }
 stop(a,kind='cancel'){
  if(a.trip||kind==='leave'||kind==='fail')this.emit(a,kind)
  a.trip=null;a.wait=a.speed=0;a.idle(0)
 }
 request(a,p,{site=null,accept=false,meeting=null,byClick=false}={}){
  this.stop(a)
  a.command=++this.sequence;a.rev=0
  const d=dist(a.position,p)
  if(!meeting&&!site&&zone(d)==='turn'){
   if(d>1e-6)a.direction=bearing(minus(p,a.position),16)
   this.emit(a,'turn');return true
  }
  const plan=this.grid.plan(a.position,p,!site&&!meeting)
  if(!plan||!this.grid.clear(a.position,plan.path[0])){this.stop(a,'fail');return false}
  if(dist(a.position,plan.goal)<(meeting ? .04 : .18)){this.emit(a,'arrive');return true}
  // Lệnh gặp đã được cả hai đồng ý, kể cả đoạn đi bộ ngắn dưới 3 m.
  // Trên PC, khoảng cách từ chân tới điểm bấm quyết định kiểu di chuyển, kể cả khi phải đi vòng.
  const distance=byClick?d:Math.max(d,dist(a.position,plan.goal),plan.length)
  const run=meeting?meeting==='run':distance>12+1e-8
  a.trip={path:plan.path.slice(),goal:plan.goal,site,meeting,run,pending:run&&!accept,start:this.tick,stuck:false,
   avoidUntil:0,retry:0,queue:0}
  this.emit(a,a.trip.pending?'preview':'confirm')
  return true
 }
 confirm(a){
  if(!a.trip?.pending)return false
  a.trip.pending=false;a.trip.start=this.tick;this.emit(a,'confirm');return true
 }
 // Only settled feet count. No slot is reserved by a preview or a distant runner.
 chooseSlot(a){
  const t=a.trip,g=t.goal,p=a.position
  const parked=this.people.filter(b=>a!==b&&(!b.trip||b.trip.pending))
  const last=t.path.at(-1)
  if(!parked.some(b=>dist(b.position,last)<gap))return
  if(this.tick<t.queue||dist(p,g)>8)return
  t.queue=this.tick+9
  const candidates=[]
  // Search the same visible, accessible side of the door first.
  for(let r=.8;r<=8;r+=.2){
   const n=Math.ceil(2*Math.PI*r/.23)
   for(let j=0;j<n;j++){
    const q=plus(g,[Math.cos(j*tau/n),Math.sin(j*tau/n)],r)
    if(!this.grid.clear(g,q)||!this.grid.clear(p,q)||!clearOf(p,q,parked))continue
    if(this.people.some(b=>b!==a&&dist(q,b.position)<.77))continue
    candidates.push(q)
   }
   if(candidates.length)break
  }
  if(!candidates.length)return
  const q=candidates.sort((x,y)=>dist(p,x)-dist(p,y))[0]
  t.path=[q];t.slot=true;this.emit(a,'slot')
 }
 priority(a,b){
  // Hold right of way for an entrant. Ties use wait time, then stable ID.
  return (a.entered??Infinity)-(b.entered??Infinity)||b.wait-a.wait||stable(a,b)
 }
 sense(a){
  const t=a.trip,p=a.position
  if(!t||t.pending)return
  const d=ahead(a),s=right(d)
  let slow=1
  for(const b of a.near){
   const diff=minus(b.position,p),along=dot(diff,d),side=dot(diff,s)
   if(along<.001||Math.abs(side)>3.6)continue
   const f=b.trip&&!b.trip.pending?ahead(b):null
   const facing=f?dot(f,d):0
   if(f&&Math.abs(facing)<.75&&b.wait<4){
    const relative=minus(plus(zero,d,speed(a)),plus(zero,f,speed(b)))
    const time=dot(diff,relative)/(dot(relative,relative)||1)
    if(time>0&&time<.64&&dist(diff,plus(zero,relative,time))<1.05&&this.priority(a,b)>0)
     slow=Math.min(slow,clamp((along-.93)/1.15))
    continue
   }
   if(along>dist(p,t.path[0])+.6||Math.abs(side)>.85||lineDistance(b.position,p,t.path[0])>.84)continue
   const head=f&&facing<-.75,pass=f&&facing>.75
   if(lineDistance(b.position,p,t.path[0])>=gap-1e-6&&dist(p,t.path[0])<1.4)continue
   const need=pass?speed(a)>speed(b)+.5:true
   if(need&&along<(head?4.85:pass?3.5:2.9)&&this.tick>=t.avoidUntil){
    // Two shoulders of a shallow passing arc. Positive transverse offset
    // is right in the island's downward-positive coordinate system.
    const back=head?along*.5:along
    for(const sign of [1,-1]){
     const offset=sign*(head?.78:1.02)+side*(head?.5:1)
     if(Math.abs(offset)<.12)continue
     const q=plus(plus(p,d,Math.max(0,back-(head?1.15:.92))),s,offset)
     const r=plus(plus(p,d,along+(pass?2.3:.94)),s,offset)
     const end=t.path[0]
     if(dist(p,end)<along+.45||![q,r,end].every((x,j)=>this.grid.clear([p,q,r][j],x)))continue
     const still=a.near.filter(z=>!z.trip||z.trip.pending)
     if(!clearOf(p,q,still)||!clearOf(q,r,still)||!clearOf(r,end,still))continue
     t.path.unshift(q,r);t.avoidUntil=this.tick+Math.ceil(HZ*(dist(p,q)+dist(q,r))/speed(a))
     this.emit(a,'reroute');this.stats.detours++
     return .8
    }
    t.avoidUntil=this.tick+8
   }
   if(Math.abs(side)<gap&&along<2.1&&lineDistance(b.position,p,t.path[0])<gap-1e-6){
    const available=along-Math.sqrt(gap*gap-side*side)
    const pace=pass?b.speed/speed(a)*.94:0
    slow=Math.min(slow,available<.025?0:clamp(pace+available/1.1,.12,1))
   }
  }
  return slow
 }
 // A tight turn between a lamp and the quay edge can have only one
 // navigable row. Look behind each moving participant for a passing place.
 yieldAtBend(a){
  const t=a.trip,p=a.position
  if(t.bay||a.wait<90)return false
  const peer=a.near.find(b=>b.trip&&!b.trip.pending&&b.wait>20&&!b.trip.bay&&
   dist(p,b.position)<1.15&&dot(ahead(a),ahead(b))<-.25)
  if(!peer)return false
  if(this.priority(a,peer)<0&&a.wait<120)return false
  const bodies=this.people.filter(b=>a!==b)
  const ok=(u,v)=>this.grid.clear(u,v)&&clearOf(u,v,bodies)
  for(const axis of [ahead(peer),unit(minus(p,peer.position)),plus(zero,ahead(a),-1)]){
   for(const length of [1,1.6,2.3,3.2,4.2]){
    const outside=plus(p,axis,length)
    if(!ok(p,outside))continue
    for(const sign of [1,-1]){
     const bay=plus(outside,right(axis),sign*1.02)
     if(!ok(outside,bay)||lineDistance(bay,peer.position,peer.trip.path[0])<.9)continue
     t.path.unshift(outside,bay,outside,p)
     t.bay={bay,peer,axis,gate:p,threshold:length+.85,until:this.tick+240}
     this.emit(a,'yield')
     return true
    }
   }
  }
  return false
 }
 // A private walk can end in a cul-de-sac. Only the incoming walker can
 // reverse out to the wider access road. Never move a parked body.
 pullOut(a){
  const p=a.position,t=a.trip,g=this.grid
  if(t.bay)return false
  const lane=g.routes[g.owners[g.index(key(p))]]
  if(lane?.kind!=='private')return false
  const door=lane.path[0],gate=lane.path.at(-1),axis=unit(minus(gate,door))
  if(dot(ahead(a),axis)>-.65)return false
  const peer=a.near.find(b=>b.trip&&!b.trip.pending&&dot(ahead(b),axis)>.65&&
   dot(minus(b.position,p),axis)<0&&dist(p,b.position)<1.3)
  if(!peer)return false
  const obstacles=this.people.filter(b=>b!==a)
  const ok=(u,v)=>g.clear(u,v)&&clearOf(u,v,obstacles)
  if(!ok(p,gate)||!g.clear(gate,t.path[0]))return false
  for(const length of [1.4,2,2.5,3.2]){
   const outside=plus(gate,axis,length)
   if(!ok(gate,outside))continue
   for(const sign of [1,-1]){
    const bay=plus(outside,right(axis),sign*1.06)
    if(!ok(outside,bay))continue
    t.path.unshift(gate,outside,bay,outside,gate)
    t.bay={bay,peer,axis,gate}
    this.emit(a,'yield');return true
   }
  }
  return false
 }
 // Bounded A* over existing cells only. Never modify the shared road mask.
 bypass(a){
  const p=a.position,t=a.trip
  const blocks=this.people.filter(b=>a!==b&&dist(p,b.position)<10&&(!b.trip||b.trip.pending||b.wait>8))
  if(!blocks.length)return false
  const ok=(x,y)=>this.grid.clear(x,y)&&clearOf(x,y,blocks)
  // Discard obsolete avoidance points but preserve the original accepted goal.
  const base=this.grid.clear(p,t.path.at(-1))?[t.path.at(-1)]:t.path
  let goal=p,k=0
  for(const next of base){
   if(dist(next,p)>6){goal=mix(goal,next,Math.min(1,4/dist(goal,next)));break}
   goal=next;k++
   if(dist(goal,p)>3&&clearOf(goal,goal,blocks))break
  }
  if(!clearOf(goal,goal,blocks)){
   // A moving traveller is targeting a point occupied by another stalled
   // traveller. Only the lower priority traveller can volunteer to back off.
   const peer=blocks.find(b=>b.trip&&!b.trip.pending&&b.wait&&this.priority(a,b)>0&&dist(b.position,p)<1.3)
   if(peer){
    const dir=unit(minus(p,peer.position)),side=right(dir)
    for(const d of [side,plus(zero,side,-1),dir]){
     const q=plus(p,d,1.12)
     if(!ok(p,q)||!this.grid.clear(q,t.path[0]))continue
     t.path.unshift(q);t.avoidUntil=this.tick+10;this.emit(a,'yield')
     return true
    }
   }
   return false
  }
  const heap=new RoadHeap(),seen=new Map(),start=key(p)
  heap.push(start,0,0);seen.set(start,{q:p,cost:0})
  let budget=1400
  while(heap.items.length&&budget--){
   const {i,g}=heap.pop(),node=seen.get(i),q=node.q
   if(node.cost!==g)continue
   if(ok(q,goal)&&this.grid.clear(goal,base[k]||goal)){
    const line=[goal,...base.slice(k)]
    for(let cursor=node;cursor.prev;cursor=cursor.prev)line.unshift(cursor.q)
    const path=[]
    let last=p
    for(let j=0;j<line.length;){
     let end=j
     while(end+1<line.length&&ok(last,line[end+1]))end++
     last=line[end];path.push(last);j=end+1
    }
    t.path=path;t.avoidUntil=this.tick+30
    this.emit(a,'reroute');this.stats.reroutes++
    return true
   }
   for(const inc of [1,-1,4096,-4096,4097,-4097,4095,-4095]){
    const id=i+inc
    if(!this.grid.index(id))continue
    const x=center(id),cost=g+dist(q,x)
    if(cost>10||cost>=(seen.get(id)?.cost??Infinity)||!ok(q,x))continue
    seen.set(id,{q:x,cost,prev:node});heap.push(id,cost+dist(x,goal),cost)
   }
  }
  return false
 }
 propose(a){
  const t=a.trip
  if(!t||t.pending)return zero
  const p=a.position
  while(t.path.length&&dist(p,t.path[0])<1e-6)t.path.shift()
  if(!t.path.length){this.stats.arrived++;this.stop(a,'arrive');return zero}
  if(t.bay){
   const {bay,peer,axis,gate,threshold=2.5,until=Infinity}=t.bay
   if(dist(p,bay)<1e-6){
    if(peer.trip&&!peer.trip.pending&&this.tick<until&&this.people.includes(peer)&&dot(minus(peer.position,gate),axis)<threshold)return zero
    t.bay=null
   }
  }
  if(!t.meeting)this.chooseSlot(a)
  if(a.wait>=24&&this.tick>=t.retry){
   t.retry=this.tick+45
   if(!this.pullOut(a)&&!this.yieldAtBend(a))this.bypass(a)
  }
  const factor=this.sense(a),target=t.path[0],length=dist(p,target)
  const top=speed(a)
  const brake=t.path.length===1?Math.sqrt(2*top*length/.12):top
  const travel=Math.min(length,dt*Math.min(top*factor,a.speed+top*dt/.12,brake))
  return travel>1e-7?plus(zero,minus(target,p),travel/length):zero
 }
 resolve(a){
  if(a.want===zero)return zero
  const valid=u=>this.grid.clear(a.position,plus(a.position,u))&&
   a.near.every(b=>swept(a.position,u,b.position,b.step)>=gap-1e-8)
  if(valid(a.want))return a.want
  for(const factor of [.5,.25,.1]){
   const u=plus(zero,a.want,factor)
   if(valid(u))return u
  }
  return zero
 }
 audit(a,b){
  const s=this.stats,minimum=swept(a.position,a.step,b.position,b.step)
  s.sweeps++
  s.min=Math.min(s.min,minimum)
  s.overlap=Math.max(s.overlap,a.radius+b.radius-minimum)
  if(minimum<a.radius+b.radius-.000001)s.hits++
  if(dot(minus(a.position,b.position),minus(plus(a.position,a.step),plus(b.position,b.step)))<0)s.swaps++
 }
 commit(a){
  const u=a.step,length=Math.hypot(...u),t=a.trip
  if(!length){
   if(t&&!t.pending){
    if(++a.wait===1){this.stats.waits++;this.emit(a,'wait')}
    if(a.wait>=150&&!t.bay&&!t.stuck&&this.grid.clear(a.position,t.path[0])&&
       a.near.every(b=>lineDistance(b.position,a.position,t.path[0])>gap+.06)){
     this.stats.stuck++;t.stuck=true
    }
   }
   a.speed=0;a.idle(dt);return
  }
  if(a.wait)this.emit(a,'resume')
  a.wait=0;a.speed=length*HZ;a.moved+=length
  a.direction=bearing(u,16,a.direction)
  const clip=t.run?'Run':'Walk'
  if(a.state!==clip){a.state=clip;a.phase=0}
  const fps=a.animationFps?.[t.run?'run':'walk']
  const frames=fps===undefined?length*a.atlas.clips[clip]/a.cycleMetres(clip):dt*fps
  a.phase=(a.phase+frames)%a.atlas.clips[clip]
  a.position=plus(a.position,u)
  if(dist(a.position,t.path[0])<1e-6)t.path.shift()
  if(!t.path.length){this.stats.arrived++;this.stop(a,'arrive')}
 }
 step(){
  this.tick++
  if(this.backlog.length&&this.tick%15===0){
   const {a,options}=this.backlog.shift();this.spawn(a,options)
  }
  neighbours(this.people)
  for(const a of this.people){
   a.step=zero
   const cell=this.grid.index(key(a.position))
   const lane=this.grid.routes[this.grid.owners[cell]]
   if((a.near.length||lane?.kind==='private')&&a.trip&&!a.trip.pending)a.entered??=this.tick
   else a.entered=null
  }
  for(const a of this.people)a.want=this.propose(a)
  const order=this.people.slice().sort((a,b)=>this.priority(a,b))
  // Unresolved neighbours remain stationary. Subsequent proposals must pass
  // a relative sweep against the already accepted velocities.
  for(const a of order)a.step=this.resolve(a)
  for(const a of this.people)for(const b of a.near)if(a.rank<b.rank)this.audit(a,b)
  for(const a of this.people)this.commit(a)
 }
}