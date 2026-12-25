import {center} from '../Shared/world.mjs'
// Physical entry is a room operation. The existing traffic controller owns
// every metre of the approach. A saved instance survives replacement seats.
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
export function permitted(policy,member){
 if(!policy?.config.enabled)return false
 const c=policy.config
 return member===policy.owner||c.permission==='residents'||c.permission==='selected'&&c.grants.includes(member)
}
const point=(w,p)=>p&&w.nav.walkable(p)&&w.grid.safe(p)
export function doorway(w,site,c){
 const door=w.nav.door(site)
 if(!door)return null
 const entry=c.entry??door,exit=c.exit??entry
 if(![entry,exit].every(p=>distance(p,door)<=6&&point(w,p)&&w.grid.clear(door,p)))return null
 return {entry,exit}
}
// Deterministic alternatives along the same walk. Never jump across a wall.
export function landing(w,a,origin,removed=false){
 const valid=p=>point(w,p)&&w.free(p,a,.04)&&(removed||w.grid.clear(origin,p))
 if(valid(origin))return origin
 for(let n=1;n<=(removed?80:12);n++){
  for(let j=0;j<24;j++){
   const angle=j*Math.PI/12,r=n*.25
   const p=[origin[0]+r*Math.cos(angle),origin[1]+r*Math.sin(angle)]
   if(valid(p))return p
  }
 }
 if(removed){
  // The private walk may have been demolished. Use the closest free lane
  // on the surviving map, not a random spawn or the previous login point.
  let best=null,range=Infinity
  for(const cell of w.grid.keys){
   if(!cell)continue
   const p=center(cell),d=distance(p,origin)
   if(d<range&&valid(p)){best=p;range=d}
  }
  return best
 }
 return null
}
export class Occupancy {
 policies=new Map()
 saved=new Map()
 pending=new Map()
 generation=0
 constructor(deps){Object.assign(this,deps)}
 async refresh(){
  const generation=++this.generation
  const {houses,people}=await this.rpc()
  if(generation!==this.generation)return
  this.policies=new Map(houses.map(h=>[h.id,h]))
  for(const row of people){
   const old=this.saved.get(row.instance)
   if(!old||row.revision>=old.revision)this.saved.set(row.instance,row)
  }
  for(const m of this.members.values()){
   if(!m.savingHouse&&this.saved.get(m.instanceId)?.revision!==m.occupancyRevision)this.restore(m)
  }
  this.mark()
 }
 policy(site){return this.policies.get(site?.remote?.id)}
 site(id){return this.world().map.list.find(e=>e.remote.id===id)}
 doors(m,site){
  const policy=this.policy(site)
  return permitted(policy,m.id)&&doorway(this.world(),site,policy.config)
 }
 restore(m){
  const row=this.saved.get(m.instanceId)
  m.occupancyRevision=row?.revision
  if(!row)return
  const w=this.world(),a=m.actor
  w.stop(a)
  if(row.inside){
   const site=this.site(row.house)
   m.inside={house:row.house,entry:row.entry_point,exit:row.exit_point,enteredAt:row.entered_at,
    site,phase:'INSIDE_BUILDING'}
   a.inHouse=true
   a.position=row.entry_point
  }else{
   m.inside=null;a.inHouse=false
   if(row.resume)a.position=landing(w,a,row.exit_point,true)??a.position
  }
 }
 async join(m){
  // A user may reconnect on a different WebSocket before a previous commit returns.
  if(this.pending.has(m.instanceId))await this.pending.get(m.instanceId)
 }
 tell(m,reason){
  if(m.owner)this.send(m.owner,{type:'buildingResult',seat:m.owner.control,reason})
 }
 enter(m,key){
  const w=this.world(),site=w.map.list.find(e=>e.parcel.parcelId===key)
  const doors=this.doors(m,site)
  if(!doors)return this.tell(m,'access')
  if(!w.request(m.actor,doors.entry,{site,accept:true}))return this.tell(m,'route')
  m.walkIn={site,command:m.actor.command,seat:m.owner.control,revision:this.policy(site).revision}
  this.mark()
 }
 exit(m,forced=false){
  const b=m.inside
  if(b?.phase!=='INSIDE_BUILDING'||m.savingHouse)return
  const site=this.site(b.house),c=this.policy(site)?.config
  const origin=(c&&doorway(this.world(),site,c)?.exit)||b.exit
  const spot=landing(this.world(),m.actor,origin,!site||!point(this.world(),origin))
  if(!spot){
   if(forced)b.retry=Date.now()+1500
   else this.tell(m,'blocked')
   return
  }
  // Reserve the landing in traffic until persistence confirms the exit.
  m.actor.position=spot;m.actor.inHouse=false
  this.commit(m,b,false,spot,c?.exitMs??300)
 }
 commit(m,b,inside,exit,duration){
  const a=m.actor,instance=m.instanceId
  m.savingHouse=true
  const task=this.rpc({instance,house:b.house,inside,entry:b.entry,exit,duration,
   revision:m.occupancyRevision??0,policy:this.policy(b.site)?.revision}).then(row=>{
   this.saved.set(instance,{...row,resume:true})
   if(this.members.get(m.id)!==m)return
   m.occupancyRevision=row.revision
   m.inside={...b,exit,enteredAt:row.entered_at,phase:inside?'ENTERING_BUILDING':'EXITING_BUILDING',start:Date.now(),duration}
   a.inHouse=false
   a.trace=[];a.step=[0,0]
  }).catch(async()=>{
   // A timed-out write may already have committed. Resolve its revision before
   // restoring control. A retry can never apply a second transition.
   if(!inside){a.inHouse=true;b.retry=Date.now()+2500}
   this.tell(m,'retry')
   try{
    await this.refresh()
    if(this.members.get(m.id)===m&&m.occupancyRevision!==this.saved.get(instance)?.revision)this.restore(m)
   }catch{this.retry()}
  }).finally(()=>{
   m.savingHouse=false;this.pending.delete(instance);this.mark()
  })
  this.pending.set(instance,task)
 }
 step(now){
  for(const m of this.members.values()){
   const a=m.actor,walk=m.walkIn,b=m.inside
   if(m.savingHouse)continue
   if(walk){
    if(!this.active(m,now)||m.owner.control!==walk.seat||a.command!==walk.command||m.chat||m.meeting||
       m.action||m.departing||!this.world().map.list.includes(walk.site)||this.policy(walk.site)?.revision!==walk.revision){
     m.walkIn=null;continue
    }
    if(a.trip||now<walk.retry)continue
    m.walkIn=null
    const doors=this.doors(m,walk.site),c=this.policy(walk.site)?.config
    if(!doors||a.lastEvent?.kind!=='arrive') {this.tell(m,'route');continue}
    if(distance(a.position,doors.entry)>c.distance){
     // Another arrival can temporarily occupy the doorway. Replan only
     // after yielding and only while the original seat still owns the walk.
     if((walk.attempt??0)<6&&this.world().request(a,doors.entry,{site:walk.site,accept:true})){
      m.walkIn={...walk,attempt:(walk.attempt??0)+1,command:a.command,retry:now+450};this.mark()
     }else this.tell(m,'blocked')
     continue
    }
    this.commit(m,{...doors,site:walk.site,house:walk.site.remote.id},true,doors.exit,c.enterMs)
   }
   if(!b)continue
   if(b.phase==='INSIDE_BUILDING'){
    if(b.site!==this.site(b.house))b.site=this.site(b.house)
    if(!(now<b.retry)&&(!b.site||!permitted(this.policy(b.site),m.id)))this.exit(m,true)
   }else if(now>=b.start+b.duration){
    if(b.phase==='ENTERING_BUILDING'){b.phase='INSIDE_BUILDING';a.inHouse=true}
    else{m.inside=null;a.inHouse=false}
    this.mark()
   }
  }
 }
 // Interested peers learn only actor IDs already in the public roster and
 // presentation settings. No account IDs, ACL, private positions or ledgers.
 frame(p,f,full){
  const m=p.m,w=this.world()
  if(full||p.entryGeneration!==this.generation||p.entryMap!==w.map){
   f.entry=w.map.list.filter(e=>this.doors(m,e)).map(e=>e.parcel.parcelId)
   p.entryGeneration=this.generation;p.entryMap=w.map
  }
  const groups=[],hidden=[]
  for(const n of this.members.values()){
   const b=n.inside
   if(!b)continue
   const key=b.site?.parcel.parcelId,c=this.policy(b.site)?.config
   if(n!==m&&!p.roofs?.has(key)){hidden.push(n.actor.id);continue}
   const group={id:n.actor.id,key,state:b.phase}
   if(b.phase==='INSIDE_BUILDING'){
    if(c?.indicator&&this.online(n,f.time))group.badge=[c.size,c.offsetX,c.offsetY,c.limit,c.names]
   }else{group.start=b.start;group.duration=b.duration}
   groups.push(group)
  }
  const mask=hidden.join(',')
  if(full||p.hiddenResidents!==mask){p.hiddenResidents=mask;f.sheltered=hidden}
  const next=JSON.stringify(groups)
  if(full||p.occupants!==next){p.occupants=next;f.occupants=groups}
 }
}
