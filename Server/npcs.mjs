import {onDeck} from '../Shared/world.mjs'
import {lifeOwned,cancelLife} from './life-actions.mjs'
import {pilot,scheduled,lifeTick} from './life.mjs'
import {configure} from './settings.mjs'

// Chỉ xử lý ý định. Tọa độ thực tế luôn do World và lưới điều hướng quyết định.
const lifeAnchors=Object.fromEntries(Object.entries({home:[22,65],sea:[-67,61],office:[-37,61],cafe:[-45,56],park:[-15,51],sunset:[-73,66]}).map(([k,p])=>[k,onDeck(p)]))
const steps=new Set(['Walk','Run','MoveToLocation'])
const point=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<384)
const usable=c=>c?.visibility==='members'&&c.status==='published'&&['idle','walk','run'].every(key=>
 c.animations.some(a=>a.animationKey===key&&a.enabled&&a.status==='published'&&a.directions===16&&a.pages?.length))
const authority=n=>n.mode==='HYBRID'?(n.takeover?'MANUAL':'AI_AUTONOMOUS'):n.mode
const canDo=(a,key)=>a.car.animations.some(c=>c.enabled&&c.animationKey===key)

export class NpcRoom{
 rows=new Map()
 revision=-1
 carRevision=-1
 next=0
 number=1000000
 constructor(world,settings,actions,api,peers,changed){
  Object.assign(this,{world,settings,actions,api,peers,changed})
 }
 get loaded(){return this.revision>=0}
 async refresh(token){
  if(!token||this.busy){if(this.busy)this.again=true;return}
  this.busy=true
  try{
   const [npc,life,social]=await Promise.all([this.api.npcWorld(token),Promise.resolve().then(()=>this.api.npcLife(token)).catch(()=>null),Promise.resolve().then(()=>this.api.npcSocial(token)).catch(()=>null)])
   if(social?.island===this.api.island&&Number.isSafeInteger(social.version)&&(!this.socialConfig||social.version>=this.socialConfig.version)){this.socialConfig=social;this.socialGood=Date.now()}
   this.apply(npc)
   if(life?.island===this.api.island&&Number.isSafeInteger(life.version)&&Array.isArray(life.schedule)&&life.schedule.length&&life.anchors){
    if(!this.lifeConfig||life.version>=this.lifeConfig.version){this.lifeConfig=life;this.lifeGood=Date.now()}
   }
  }catch{
   // Không xóa cá thể hoặc làm rớt phiên người chơi khi RPC tạm gián đoạn.
  }finally{
   this.busy=false
   if(this.again){this.again=false;queueMicrotask(()=>this.refresh(this.peers()[0]?.owner.token))}
  }
 }
 apply(data){
  const w=this.world
  if(data?.island!==this.api.island||!Number.isSafeInteger(data.revision)||!Number.isSafeInteger(data.carRevision)||
    data.revision<this.revision||data.carRevision<this.carRevision||!Array.isArray(data.npcs))return
  if(!this.loaded&&[...this.settings.members.values()].some(m=>m.actor===w.captain))return
  const models=new Map(data.characters.filter(usable).map(c=>[c.characterId,c]))
  const desired=new Map(data.npcs.filter(n=>models.has(n.asset)).map(n=>[n.id,n]))
  for(const [id,m] of this.rows)if(!desired.has(id)){
   this.actions.clear(m)
   if(w.people.includes(m.actor))w.remove(m.actor)
   this.rows.delete(id)
  }
  if(!data.npcs.some(n=>n.legacy===w.captain.id&&desired.has(n.id))&&w.people.includes(w.captain))w.remove(w.captain)
  this.revision=data.revision;this.carRevision=data.carRevision
  this.lastGood=Date.now()
  for(const [id,n] of desired){
   const car=models.get(n.asset)
   let m=this.rows.get(id)
   if(!m){
    const legacy=n.legacy===w.captain.id
    let actor
    try{
     if(legacy){
      actor=w.captain
      if(!w.people.includes(actor)&&!w.spawn(actor,[actor.position,...w.options(actor.rank)])){
       w.backlog=w.backlog.filter(x=>x.a!==actor);continue
      }
     }else{
      actor=w.add('npc-'+n.instanceId,++this.number,{name:n.name,model:w.captain.appearanceId})
     }
    }catch{continue}
    m={actor,instanceId:n.instanceId,index:0,due:0}
    this.rows.set(id,m)
   }
   const a=m.actor,old=m.record
   if(old&&(authority(old)!==authority(n)||old.asset!==n.asset||JSON.stringify(n.script)!==JSON.stringify(old.script))){
    cancelLife(m,this.actions);this.actions.clear(m);w.stop(a);m.index=0;m.due=0;delete m.life
   }
   m.record=n
   a.npc=n;a.instanceId=n.instanceId;a.displayName=n.name;a.characterId=n.asset;a.car=car
   this.actions.catalog(m)
   this.configure(m)
   this.positions?.load(m,n.placement)
  }
  this.actions.settingsChanged(Date.now())
  this.changed()
 }
 profiles(peer,frame){
  if(!this.loaded||!frame.full&&peer.npcRevision===this.revision)return
  peer.npcRevision=this.revision
  frame.npcProfiles=Object.fromEntries([...this.rows.values()].map(m=>[m.actor.id,m.record.profile]))
 }
 configure(m){configure(m.actor,this.settings.current??{version:null,rules:new Map()})}
 rebind(){for(const m of this.rows.values())this.configure(m)}
 describe(instances){
  for(const m of this.rows.values()){
   const n=m.record
   instances[m.actor.id]={instanceId:n.instanceId,characterId:n.asset,npcId:n.id,occupation:n.occupation,
    talkReady:!!n.talk,talkBusy:!!(m.pendingPoint&&!m.positionError||m.action&&!lifeOwned(m)&&!m.users)||(m.users||0)>=(n.talk?.max??1),
    ...(scheduled(n)&&m.life?{life:{state:m.life.state,activity:m.life.activity??null,lod:m.life.lod??3}}:{}),
    controlMode:n.mode,version:n.version,controller:authority(n)==='MANUAL'?'Human':n.mode==='SCRIPTED'?'Script':'AI'}
  }
 }
 execute(m,b,source){
  const a=m.actor,n=m.record,w=this.world
  if(m.users||authority(n)!==source||!b||typeof b!=='object'||Array.isArray(b))return false
  if(!['SCRIPTED','MANUAL'].includes(source))return false
  let ok=false
  if(m.action?.interruptible===false&&!['Idle','Stop'].includes(b.type))return false
  if(steps.has(b.type)){
   const dest=b
   if(!dest||!point([dest.x,dest.y])||!canDo(a,b.type==='Run'?'run':'walk'))return false
   if(!w.nav.walkable([dest.x,dest.y]))return false
   ok=w.request(a,[dest.x,dest.y],{accept:true})
   if(ok&&a.trip&&b.type!=='MoveToLocation')a.trip.run=b.type==='Run'
  }else if(b.type==='Stop'||b.type==='Idle'){
   w.stop(a);ok=true
  }else if(b.type==='LookAt'&&Number.isInteger(b.direction)&&b.direction>=0&&b.direction<16){
   w.stop(a);a.direction=b.direction;ok=true
  }else if(b.type==='PlayAnimation'){
   const row=m.actionRows.get(b.animationKey)
   if(!row||row.lifeOnly)return false
   return !this.actions.start(m,row,Date.now())
  }
  if(ok){this.actions.clear(m);this.changed()}
  return ok
 }
 async manual(jwt,b){
  if(!b||typeof b.id!=='string'||!Number.isSafeInteger(b.version)||typeof b.action?.type!=='string')return false
  const data=await this.api.guardNpc(jwt,b)
  if(data.owner!==true)return false
  this.apply(data)
  const m=this.rows.get(b.id)
  return !!m&&m.record.version===b.version&&this.execute(m,b.action,'MANUAL')
 }
 tick(now){
  if(now<this.next)return
  this.next=now+500
  for(const m of this.rows.values())if(m.pendingPoint)this.positions?.flush(m)
  const live=this.peers()
  if(!live.length||!this.loaded||now-this.lastGood>60000)return
  for(const m of this.rows.values()){
   const n=m.record
   if(scheduled(n)&&(this.lifeConfig?.enabled||m.life)){
    const cfg=now-(this.lifeGood??0)<=60000?this.lifeConfig:null
    lifeTick(m,this.world,cfg,now,live,authority(n),lifeAnchors,this.changed,this.actions)
    if(this.lifeConfig?.enabled)continue
   }
   if(m.users||m.due>now||m.actor.trip)continue
   if(authority(n)==='SCRIPTED'&&n.script.length){
    const step=n.script[m.index++%n.script.length]
    m.due=now+Math.max(1,Number(step.wait)||5)*1000
    this.execute(m,step,'SCRIPTED')
   }
  }
 }
}

export async function handleNpc(req,res,room,end,allow){
 const origin=req.headers.origin
 if(origin!=='https://control.rivebase.com')return end(403)
 res.setHeader('Access-Control-Allow-Origin',origin)
 res.setHeader('Access-Control-Allow-Headers','authorization,content-type')
 res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS')
 res.setHeader('Vary','Origin')
 if(req.method==='OPTIONS')return end(204)
 if(req.method!=='POST'||!room||!allow(req.socket))return end(429)
 const token=req.headers.authorization?.match(/^Bearer ([-\w]+\.[-\w]+\.[-\w]+)$/)?.[1]
 if(!token||token.length>7000||!req.headers['content-type']?.startsWith('application/json'))return end(403)
 try{
  let raw=''
  for await(const chunk of req){raw+=chunk;if(raw.length>4096)return end(413)}
  if(req.url==='/npc-life-status'){
   const verified=await room.api.npcWorld(token)
   if(verified.owner!==true||verified.island!==room.api.island)return end(403)
   const m=[...room.rows.values()].find(x=>pilot(x.record))
   return end(200,{online:room.loaded,onlineResidents:room.peers().length,configVersion:room.lifeConfig?.version??null,configFresh:Date.now()-(room.lifeGood??0)<=60000,mode:m?authority(m.record):null,status:m?.life?.state??'waiting',activity:m?.life?.activity??null,lod:room.peers().length?m?.life?.lod??3:3,position:m?.actor.position??null,clip:m?.life?.clip??null,prop:m?.life?.prop??null,available:m?[...m.actionRows.values()].filter(r=>r.lifeOnly).map(r=>r.animationKey):[]})
  }
  if(req.url==='/npc-position'){
   const data=await room.positions.request(token,JSON.parse(raw))
   return end(data.ok?200:409,data)
  }
  const ok=await room.manual(token,JSON.parse(raw))
  return end(ok?200:409,{ok})
 }catch{return end(403,{ok:false})}
}
