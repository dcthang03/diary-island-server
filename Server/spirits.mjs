import {randomUUID} from 'node:crypto'
import {applySpirit} from './settings.mjs'

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const near=(a,d)=>Math.hypot(a.position[0]-d[0],a.position[1]-d[1])<=.85
const fields=new Set(['op','id','map','epoch','seq','seat','task','house','request'])
// Indoor coordinates in metres from the door in the existing floor-one cutaway.
const station={left:[-1,1],center:[0,1],right:[1,1]}
export function activity(m){
 const a=m.actor
 if(m.action?.state==='PLAYING'&&m.action.actionKey==='rest')return 'resting'
 if(m.spirit?.home?.inside)return 'home'
 return !a.trip||a.trip.pending||a.wait?'idle':a.trip.run?'running':'walking'
}
// Issued only by the room. Neither balances nor coordinates are accepted from WebSocket commands.
function checkpoint(m){
 const a=m.actor
 return {instance:m.instanceId,x:a.position[0],y:a.position[1],direction:a.direction,
  activity:activity(m),at:Date.now()}
}
export class SpiritRoom{
 tickets=new Map()
 constructor(deps){Object.assign(this,deps)}
 valid(x){
  const {p,m,seat}=x
  return m.spirit===x&&m.owner===p&&p.m===m&&p.control===seat&&p.uid===m.uid&&this.human(m)&&this.connected(p,Date.now())
 }
 tell(x,error,done){
  if(!this.valid(x))return
  const {snapshot,home}=x
  const view=snapshot&&{...snapshot,config:{...snapshot.config,rules:undefined}}
  this.send(x.p,{type:'spirit',seat:x.seat,instance:x.m.instanceId,snapshot:view,
   inside:home?.inside?home.house:null,task:home?.job?.task??(home&&!home.inside?'enter':null),error,done})
 }
 clear(x){
  if(!x)return
  if(x.home&&!x.home.inside&&x.home.command===x.m.actor.command&&x.m.actor.trip)this.world().stop(x.m.actor)
  if(x.home?.job?.clip&&x.m.action?.actionInstanceId===x.home.job.clip)this.actions.clear(x.m)
  x.home=null
 }
 cancel(m){
  if(m.spirit?.home){this.clear(m.spirit);this.tell(m.spirit,'cancel')}
 }
 leave(m){
  const x=m?.spirit
  if(!x)return
  x.final=checkpoint(m)
  x.token=x.p.token;this.clear(x);delete m.spirit
  applySpirit(m.actor,null)
  if(x.saved)return
  x.leaving=true
  if(!x.busy)void this.flush(x)
 }
 hint(){
  const now=Date.now()
  for(const m of this.members.values())if(m.spirit)m.spirit.due=Math.min(m.spirit.due,Math.max(now,m.spirit.last+1500))
 }
 effect(m,kind,id,seconds){
  const x=m.spirit
  if(!x||!this.valid(x)||!x.snapshot?.config.rules[kind]?.enabled||!uuid.test(id)||x.events.length>=64)return
  x.events.push({kind,id,seconds:Math.max(0,seconds),at:Date.now()})
  x.due=Math.min(x.due,Math.max(Date.now(),x.last+1500))
 }
 atHome(x){
  const {home:h,m,p}=x
  return h&&h.inside&&!p.outdoors&&!m.actor.trip&&!m.meeting&&!m.chat&&!m.switching&&
   this.world().map.list.includes(h.site)&&near(m.actor,h.door)&&h.site.remote.version===h.revision
 }
 command(p,b,now){
  const m=p.m,x=m.spirit
  if(!x||x.p!==p||!this.valid(x))return
  const fail=code=>this.tell(x,code)
  if(Object.keys(b).some(k=>!fields.has(k))||!uuid.test(b.request)||!uuid.test(b.house)||
   !['enter','inhale','refill','primary','exit'].includes(b.task))return fail('invalid')
  if(b.task==='exit')return this.cancel(m)
  const a=m.actor,s=x.snapshot,world=this.world()
  if(!s||x.lastCommand+350>now||m.chat||m.meeting||m.switching||x.home?.job||m.action)return fail('busy')
  x.lastCommand=now
  const r=s.houses.find(v=>v.house===b.house)
  if(!r)return fail('ownership')
  const c=s.config
  if(b.task==='primary'){
   if(x.busy)return fail('busy')
   return void this.flush(x,{task:b.task,house:b.house,revision:r.revision,request:b.request,version:s.version})
  }
  if(!p.social||p.outdoors||!s.band.interactions||!c.reservoir.enabled||!c.reservoir.interaction)return fail('location')
  if(b.task==='enter'){
   const site=world.map.list.find(v=>v.remote?.id===b.house),door=site&&world.nav.door(site)
   if(!door||site.remote.version!==r.revision||!s.band.walking&&!near(a,door))return fail('location')
   if(!near(a,door)&&!world.request(a,door,{site,accept:true}))return fail('route')
   if(near(a,door))world.stop(a)
   x.home={site,door,revision:r.revision,house:b.house,inside:!a.trip,position:[0,0],command:a.command}
   this.mark();return this.tell(x)
  }
  const home=x.home,task=b.task,rule=c[task]
  if(!this.atHome(x)||home.house!==b.house)return fail('location')
  if(!rule.enabled)return fail('disabled')
  if(task==='refill'&&(!rule.testEnabled||rule.source!=='test'))return fail('source')
  if(task==='inhale'&&(!r.available||s.energy>=c.energy.maximum))return fail(r.available?'full':'empty')
  const pos=station[c.reservoir.placement],dist=Math.hypot(pos[0]-home.position[0],pos[1]-home.position[1])
  const walk=Math.max(0,dist-Math.min(rule.distance,c.reservoir.distance)*.8)
  if(walk&&!s.band.walking)return fail('location')
  home.job={task,request:b.request,version:s.version,pos,start:now+Math.ceil(1000*walk/a.motion.walkSpeed)}
  this.tell(x)
 }
 step(now){
  for(const m of this.members.values()){
   const p=m.owner
   if(!this.connected(p,now)||!this.human(m)||!p.token){if(m.spirit)this.leave(m);continue}
   let x=m.spirit
   if(!x)x=m.spirit={m,p,seat:p.control,moves:[],events:[],due:0,last:0,lastCommand:0}
   if(!this.valid(x)){this.leave(m);continue}
   if(m.departing)continue
   const a=m.actor,h=x.home
   if(a.trip&&a.spiritBand?.walking===false)this.world().stop(a)
   else if(a.trip?.run&&a.spiritBand?.running===false)a.trip.run=false
   if(h){
    if(!h.inside&&!a.trip&&near(a,h.door)){h.inside=true;this.tell(x)}
    if(h.inside?!this.atHome(x):p.outdoors||!a.trip||a.command!==h.command)this.cancel(m)
    else if(h.job&&now>=h.job.start){
     const j=h.job,rule=x.snapshot.config[j.task]
     if(!j.began){
      j.began=now;h.position=j.pos
      const row=m.actionRows?.get(rule.animationId)
      if(row&&!this.actions.start(m,row,now))j.clip=m.action?.actionInstanceId
     }
     if(now-j.began>=rule.duration*1000&&!x.busy){
      if(j.clip&&m.action?.actionInstanceId===j.clip)this.actions.clear(m)
      void this.flush(x,j)
     }
    }
   }
   const act=activity(m)
   if(act!==x.activity){
    x.activity=act;x.moves.push({at:now,activity:act})
    if(x.moves.length>=100)x.due=Math.min(x.due,now)
    if(x.moves.length>1024)x.moves.shift()
   }
   if(now>=x.due&&!x.busy)void this.flush(x)
  }
 }
 async saveExit(m,frame){
  const x=m.spirit
  if(!x||!this.valid(x))return false
  if(x.busy)await x.pending
  if(!this.valid(x)||x.busy||x.leaving||m.departing!==frame)return false
  frame.at=Date.now()
  const ok=await this.flush(x,null,frame)
  if(!ok||!this.valid(x))return false
  x.saved=true
  return true
 }
 checkpoint(m){return checkpoint(m)}
 flush(x,job,exit){
  return x.pending=this.commit(x,job,exit)
 }
 async commit(x,job,exit){
  const {m,p}=x,leave=!!x.leaving
  if(leave&&!x.snapshot&&!x.moves.length)return
  if(!p.token&&!x.token)return
  x.busy=true;x.last=Date.now();x.due=x.last+30000
  const ticket=randomUUID(),entry={x,job,leave,exit,until:x.last+9000}
  this.tickets.set(ticket,entry)
  try{
   const result=await this.sync((leave?x.token:p.token),ticket)
   if(!entry.claimed||!result?.band)throw Error('Spirit proof')
   if(exit&&result.characterSaved!==ticket)throw Error('Missing save receipt')
   x.moves.splice(0,entry.moves);x.events.splice(0,entry.events)
   if(exit)return true
   if(!this.valid(x))return
   if(job&&x.home?.job===job)x.home.job=null
   if(x.home&&(!result.houses.some(h=>h.house===x.home.house&&h.revision===x.home.revision)||x.snapshot?.version!==result.version))this.clear(x)
   const prev=x.snapshot?.band
   x.snapshot=result
   if(prev?.id!==result.band.id||prev?.walking!==result.band.walking||prev?.running!==result.band.running||
     prev?.interactions!==result.band.interactions||prev?.playback!==result.band.playback||prev?.speed!==result.band.speed||x.changed!==result.version){
    x.changed=result.version;this.mark()
    applySpirit(m.actor,result.band)
    this.actions.settingsChanged(Date.now())
   }
   if(!result.band.walking&&m.actor.trip)this.world().stop(m.actor)
   else if(!result.band.running&&m.actor.trip?.run)m.actor.trip.run=false
   this.tell(x,result.error,job&&!result.error?job.task:null)
  }catch{
   x.due=Date.now()+8000
   if(exit)return false
   if(job&&x.home?.job===job)x.home.job=null
   if(job||!x.snapshot&&!leave)this.tell(x,'unavailable')
  }finally{
   this.tickets.delete(ticket);x.busy=false
   if(x.leaving&&!leave)void this.flush(x)
   if(leave)x.token=null
  }
 }
 async claim(req,end){
  if(req.method!=='POST'||req.headers.origin||!req.headers['content-type']?.startsWith('application/json'))return end(403)
  try{
   let raw=''
   for await(const chunk of req){raw+=chunk;if(raw.length>240)return end(413)}
   const {ticket,user}=JSON.parse(raw),entry=this.tickets.get(ticket)
   if(!entry||entry.until<Date.now()||entry.x.m.uid!==user)return end(403)
   this.tickets.delete(ticket)
   const {x,job,leave,exit}=entry,{m,home}=x
   if(exit&&m.departing!==exit)return end(403)
   if(leave?m.spirit!=null:!this.valid(x))return end(403)
   const body={member:m.id,moves:x.moves.slice(),events:x.events.slice(),leave:leave||!!exit,
    character:exit||x.final||checkpoint(m)}
   if(job){
    if(job.task==='primary')Object.assign(body,job)
    else{
     if(!this.atHome(x)||home.job!==job||!job.began||job.version!==x.snapshot.version)return end(403)
     const seconds=(Date.now()-job.began)/1000
     if(seconds<x.snapshot.config[job.task].duration)return end(403)
     Object.assign(body,{house:home.house,revision:home.revision,task:job.task,inside:true,version:job.version,
      distance:Math.hypot(...job.pos.map((v,i)=>v-home.position[i])),seconds,request:job.request})
    }
   }
   entry.moves=body.moves.length;entry.events=body.events.length;entry.claimed=true
   return end(200,body)
  }catch{return end(403)}
 }
}
