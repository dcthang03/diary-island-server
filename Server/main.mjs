import {Occupancy} from './occupancy.mjs'
import {LocalSocial} from './local-social.mjs'
import {SpiritRoom} from './spirits.mjs'
import {Positions} from './positions.mjs'
import {Talks} from './talks.mjs'
import {NpcRoom,handleNpc} from './npcs.mjs'
import {ActionRoom} from './actions.mjs'
import {tagMessage} from './messages.mjs'
import {chatPayments,transfer} from './wallet.mjs'
import {nearby} from './rendezvous.mjs'
import {face} from './facing.mjs'
import {clientAnimation,simulationClip,setCharacter} from './car.mjs'
import http from 'node:http'
import {httpReadAuth,protectedReadPaths,internalReadAuth} from './http-auth.mjs'
import {randomUUID} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {World,build,model,HZ} from '../Shared/world.mjs'
import {Meetings,characterKey,socialFields} from './meetings.mjs'
import * as data from './read.mjs'
import {LiveSettings} from './settings.mjs'
import {IslandClock} from './island-clock.mjs'
import {ActivitySource,fingerprint} from './activities.mjs'
import {timeline} from './timeline.mjs'
let clock,activities
let settings,settingsTimer,npcs,npcTimer
function refreshNpcs(){
 clearTimeout(npcTimer)
 npcTimer=setTimeout(()=>{
  if(draining)return
  void npcs?.refresh(controllers()[0]?.owner.token)
  for(const p of peers)if(p.verified&&p.m?.owner===p)void talks.refresh(p)
 },200)
}
function refreshSettings(){
 clearTimeout(settingsTimer)
 settingsTimer=setTimeout(()=>settings?.refresh(),250)
}
const {port,bind,hosts,origins}=data.config
let draining=false
const epoch=randomUUID(),grace=10000
let world,ready=false,rebuilding,watchStop,watchTimer,mapTime=0,lastCheck=0
const peers=new Set(),members=new Map()
let rank=0,tickAt=performance.now(),debt=0,dirty=false,moving=false
const round=x=>Math.round(x*1e5)/1e5
function send(p,obj){
 if(p.ws.readyState!==1)return
 if(p.ws.bufferedAmount>512*1024){p.ws.terminate();return}
 const payload=JSON.stringify(tagMessage(obj))
 p.lastOutput=Date.now()
 p.ws.send(payload)
}
const connected=(p,now)=>p&&!p.closed&&p.ws.readyState===1&&p.verified&&p.synced&&p.deadline>now
// Một ghế mạng có thể vẫn kết nối ở chế độ quan sát. Chỉ ghế Human đã xác minh mới phát lệnh.
const human=m=>m?.controller==='Human'&&m.actor.instanceId===m.instanceId&&m.controlRevision>=(settings?.version??0)
let houseTimer
const occupancy=new Occupancy({world:()=>world,members,send,rpc:data.building,mark:()=>{dirty=true},
 online:(m,now)=>connected(m.owner,now),
 active:(m,now)=>connected(m.owner,now)&&human(m)&&m.owner.outdoors,
 retry:()=>{clearTimeout(houseTimer);houseTimer=setTimeout(refreshEntry,4500)}})
function refreshEntry(){
 if(!draining&&data.config.runtimeCredentials.email)void occupancy.refresh().catch(occupancy.retry)
}
const meetings=new Meetings(()=>world,members,connected,send,()=>{dirty=true},human)
const actions=new ActionRoom(()=>world,()=>settings,()=>{dirty=true})
const spirit=new SpiritRoom({world:()=>world,members,human,connected,actions,send,sync:data.spirit,mark:()=>{dirty=true}})
meetings.spirit=spirit
const speech=meetings.speech
speech.phase=now=>clock?.schedule.at(now)?.phase
let speechTimer,speechBusy=false,speechPending=false
function speechHint(){
 clearTimeout(speechTimer)
 speechTimer=setTimeout(async()=>{
  if(draining)return
  if(speechBusy){speechPending=true;return}
  speechBusy=true
  try{
   const row=await data.readSpeech()
   if(!row||row.island!==data.island)throw Error('speech')
   speech.configure(row)
   for(const p of peers)if(connected(p,Date.now()))speech.settings(p)
  }catch{
   // Fail closed while a permission or distance change cannot be verified.
   speech.queues.clear()
   if(speech.cfg)speech.cfg={...speech.cfg,public:false}
   speech.revision=0
   speechTimer=setTimeout(speechHint,12000)
  }finally{
   speechBusy=false
   if(speechPending){speechPending=false;speechHint()}
  }
 },200)
}
const talks=new Talks({speech,spirit,light:()=>clock?.schedule.at(Date.now()),world:()=>world,room:()=>npcs,send,human,connected,actions,access:data.npcAccess,project:data.config.project,mark:()=>{dirty=true}})
const localSocial=new LocalSocial({speech,talks,world:()=>world,room:()=>npcs,members:()=>controllers(),send})
let catalogTimer,carRevision=0
function catalogChanged(){
 refreshNpcs()
 carRevision++
 if(catalogTimer||draining)return
 catalogTimer=setTimeout(()=>{catalogTimer=null;refreshAssignments()},1500)
}
function refreshAssignments(){
 for(const m of members.values()){
  const p=m.owner
  if(!p||!p.verified||!p.token)continue
  if(p.checking)p.due=0
  else void check(p,p.token)
 }
}
function settingsChanged(){
 npcs?.rebind()
 actions.settingsChanged(Date.now())
 dirty=true
 if([...members.values()].some(m=>m.controlRevision<settings.version))refreshAssignments()
}
function controllers(){
 const now=Date.now()
 return [...members.values()].filter(m=>connected(m.owner,now))
}
const online=()=>controllers().length
function pingMs(p,now){
 const samples=p.samples.filter(s=>now-s.at<10000).map(s=>s.ms).sort((a,b)=>a-b)
 const i=samples.length>>1
 return samples.length?Math.round((samples[i]+samples[(samples.length-1)>>1])/2):null
}
function probe(p){
 const nonce=randomUUID(),now=performance.now()
 for(const [id,start] of p.probes)if(now-start>6500)p.probes.delete(id)
 p.probes.set(nonce,now)
 p.ws.ping(nonce)
}
function freshProbe(p){
 // A resumed or newly authenticated client must wait for a new round trip.
 p.samples.length=0;p.probes.clear()
 probe(p)
}
function pong(p,bytes){
 p.pong=Date.now() // Keep the transport watchdog independent of latency samples.
 const id=bytes.toString(),start=p.probes.get(id)
 if(start===undefined)return
 p.probes.delete(id)
 const at=performance.now()
 if(at-start<=6500){
  p.samples.push({at,ms:at-start})
  if(p.samples.length>5)p.samples.shift()
 }
}
function presence(){
 if(!ready||draining)return
 const now=performance.now(),roster=controllers().map(m=>[m.actor.id,pingMs(m.owner,now)])
 for(const p of peers)if(connected(p,Date.now())&&p.m)
  send(p,{type:'presence',epoch,map:world.map.version,seat:p.control,online:roster.length,ping:pingMs(p,now),roster,time:Date.now()})
}
let presenceQueued=false
function announce(){
 if(presenceQueued)return
 presenceQueued=true
 queueMicrotask(()=>{presenceQueued=false;presence()})
}
function publish(single=null,full=false){
 if(!ready||draining)return
 const users=online(),w=world,contacts=meetings.roster()
 const rows=w.people.map(a=>{
  const t=a.trip
  const status=!t?'idle':t.pending?'preview':t.bay?'yield':t.run?'run':'walk'
  const k=[a.command,a.rev,t?.path.length||0].join('.')
  const clip=simulationClip(a)
  const row=[a.id,a.rank,a.appearanceId,a.displayName,...a.position.map(round),a.direction,clip,clip===a.state?round(a.phase):0,a.wait,a.command,a.rev,status,!!t?.run,a.lastEvent?.kind||'',k,
   a.animationFps?.[clip.toLowerCase()]??null,a.motion.walkSpeed,a.motion.runSpeed]
  if(a.car)row.push(a.car.characterId,a.car.assetVersion,a.visualScale)
  return {a,k,row}
 })
 const instances={}
 for(const m of members.values()){
  const a=m.actor
  instances[a.id]={instanceId:m.instanceId,characterId:a.characterId,controller:
   m.controller==='Human'&&(!human(m)||!connected(m.owner,Date.now()))?'None':m.controller}
 }
 npcs?.describe(instances)
 if(!npcs?.loaded&&!instances[w.captain.id])instances[w.captain.id]={instanceId:w.captain.instanceId,characterId:w.captain.characterId,controller:'None'}
 const configVersion=w.people.every(a=>a.configVersion===settings.version)?settings.version:null
 for(const p of single?[single]:peers){
  if(!p.verified||!p.synced||!p.m||p.deadline<=Date.now())continue
  const own=p.m.actor.id,active=p.m.owner===p&&human(p.m)
  const f={type:'frame',epoch,map:w.map.version,no:++p.no,tick:w.tick,full,own,active,seat:p.control,online:users,people:[],routes:{},tracks:{},time:Date.now()}
  const packet=clock.forPeer(p,f.time,full)
  if(packet)f.clock=packet
  f.configVersion=configVersion
  // Bổ sung bên cạnh mảng people cũ, tuyệt đối không gửi ID tài khoản hoặc mã thành viên.
  f.instances=instances
  npcs?.profiles(p,f)
  if(p.buildings)occupancy.frame(p,f,full)
  if(full)p.paths.clear()
  for(const {a,k,row} of rows){
   if(!p.buildings&&a.id!==own&&a.inHouse)continue
   f.people.push(row)
   if(a.trip&&p.paths.get(a.id)!==k)f.routes[a.id]=a.trip.path
   if(!full&&a.trace?.length)f.tracks[a.id]=a.trace
   p.paths.set(a.id,k)
  }
  for(const id of p.paths.keys())if(!w.people.some(a=>a.id===id))p.paths.delete(id)
  if(p.social&&active)f.contacts=contacts
  actions.frame(p,f)
  if(full||p.sentOffers!==p.offers||p.sentActive!==active){
   f.npcAccess=active?p.offers??{}:{}
   f.npcTalk=active&&Object.values(f.npcAccess).some(x=>x.allowed)
   p.sentOffers=p.offers;p.sentActive=active
  }
  if(full){f.characterExit=1;f.spirit=1;f.hud=2;f.pace=1;f.chatPayments=chatPayments;f.face=true;f.social=true;f.pointNow=true;f.serverVersion="PORT-01";announce()}
  p.sentConfig=configVersion
  send(p,f)
  if(full){speech.settings(p);p.localSocial=null;localSocial.settings(p)}
  if(full&&active)talks.resume(p)
 }
 if(!single){for(const a of w.people)a.trace=[];dirty=false}
}
function dropActor(m){
 actions.clear(m)
 meetings.leave(m)
 talks.end(m)
 world.remove(m.actor)
 settings?.personal.delete(m.id)
 members.delete(m.id)
 dirty=true
}
function detach(p,immediate=false){
 if(p.m?.owner===p)spirit.leave(p.m)
 if(p.m?.owner===p){if(immediate)talks.end(p.m);else talks.suspend(p.m)}
 if(p.m)announce()
 const m=p.m
 p.synced=p.verified=false;p.token=null;p.m=null
 if(!m)return
 if(m.owner===p){
  actions.clear(m)
  meetings.leave(m,'Người kia đã ngắt kết nối.')
  world.stop(m.actor,'disconnect');m.owner=null;m.until=Date.now()+grace
  if(immediate){
   const next=[...peers].find(s=>s.m===m&&s.verified&&s.synced)
   if(next)take(next)
   else dropActor(m)
  }
  dirty=true
 }
}
function deny(p,why,now=true){
 if(p.closed)return
 p.closed=true
 send(p,{type:'error',reason:why})
 detach(p,now)
 p.ws.close(why==='network'?4010:4003)
}
function take(p){
 announce()
 const m=p.m,old=m.owner
 spirit.leave(m)
 if(old||!m.chat?.suspended)talks.end(m)
 actions.clear(m)
 meetings.leave(m,'Phiên điều khiển đã thay đổi.')
 if(old&&old!==p){world.stop(m.actor);old.control=randomUUID();send(old,{type:'watch'})}
 m.owner=p;m.until=0;p.control=randomUUID()
 dirty=true
}
function attach(p,u,revision){
 if(!['owner','manager','resident'].includes(u.role)||!u.instanceId||u.anchor||u.actor?.npc)throw Error('member')
 let m=members.get(u.member)
 if([...members.values()].some(other=>other.uid===u.uid&&other.id!==u.member))throw Error('member')
 if(m&&(m.uid!==u.uid||m.instanceId!==u.instanceId))throw Error('member')
 if([...members.values()].some(n=>n!==m&&(n.instanceId===u.instanceId)))throw Error('member')
 if([...npcs.rows.values()].some(n=>n.instanceId===u.instanceId))throw Error('member')
 if(m&&(m.cid!==characterKey(u)||m.actor.appearanceId!==u.model)){
  actions.clear(m)
  world.stop(m.actor)
  meetings.leave(m,'Nhân vật đã thay đổi.')
 }
 if(!m){
  if(rank===98)rank++
  const n=++rank
  m={uid:u.uid,id:u.member,rank:n,idInRoom:'r'+n,owner:null}
  m.actor=world.add(m.idInRoom,n,{name:u.name,model:u.model,anchor:false})
  // Never replay travel, meetings or actions from a previous session.
  const saved=u.saved
  if(saved?.instance===u.instanceId&&[saved.x,saved.y].every(v=>Number.isFinite(v)&&Math.abs(v)<384)&&
     Number.isInteger(saved.direction)&&saved.direction>=0&&saved.direction<m.actor.directionCount){
   const point=[saved.x,saved.y]
   if(world.free(point,m.actor))m.actor.position=point
   m.actor.direction=saved.direction
  }
  members.set(m.id,m)
 }else if(m.actor.appearanceId!==u.model){
  model(m.actor,u.model)
 }
 if(m.controller&&u.revision<m.controlRevision)throw Error('stale')
 if(m.controller&&m.controller!==u.controller){
  actions.clear(m)
  meetings.leave(m,'Quyền điều khiển vừa thay đổi.')
  world.stop(m.actor)
  for(const q of peers)if(q.m===m)q.control=randomUUID()
 }
 Object.assign(m,{name:u.name,role:u.role,instanceId:u.instanceId,
  controller:u.controller,controlRevision:u.revision})
 if(m.actor.car?.characterId!==u.car?.characterId||m.actor.car?.assetVersion!==u.car?.assetVersion){
  if(m.actor.car?.characterId!==u.car?.characterId)world.stop(m.actor)
  m.actor.configModel=null
 }
 if(!m.occupancyLoaded){m.occupancyLoaded=true;occupancy.restore(m)}
 setCharacter(m,u.car)
 m.cid=characterKey(u)
 m.carRevision=revision
 actions.catalog(m)
 p.m=m;p.uid=u.uid;p.verified=true;p.deadline=Math.min(Date.now()+90000,u.expiry)
 p.due=Date.now()+55000
 if(!m.owner)take(p)
 dirty=true
}
function pause(p){
 announce()
 p.verified=false
 if(p.m?.owner===p){talks.suspend(p.m);meetings.leave(p.m,'Đang xác minh lại quyền điều khiển.');world.stop(p.m.actor);dirty=true}
 send(p,{type:'checking'})
}
async function check(p,token,force=false){
 if(p.closed||p.checking||p.m?.departing||!ready||draining)return
 let timeout
 p.checking=true
 const before=p.m,revision=carRevision
 if(force&&before)pause(p)
 try{
  const u=await Promise.race([data.verify(token,!before),new Promise((_,bad)=>{timeout=setTimeout(()=>bad(Error('timeout')),12000).unref()})])
  if(p.closed||p.pending||draining)return
  if(before&&(u.uid!==before.uid||u.member!==before.id))return deny(p,'changed')
  if(!ready)return deny(p,'network',false)
  // Đọc NPC trước khi gán cá thể cá nhân, không lấy ghế của NPC làm dự phòng.
  if(!npcs?.loaded&&npcs){
   npcs.initial??=npcs.refresh(token).finally(()=>{npcs.initial=null})
   await npcs.initial
   if(p.closed||p.pending||draining||!ready)return
  }
  const offers=u.controller==='Human'?await talks.readOffers(token):{}
  if(p.closed||p.pending||draining||!ready)return
  await occupancy.join(u)
  if(p.closed||p.pending||draining||!ready)return
  attach(p,u,revision)
  p.offers=offers
  p.token=token
  if(!before||p.m.actor.configVersion!==settings.version||p.m.actor.configModel!==u.model){
   settings.bind(p.m)
   p.m.actor.configModel=u.model
  }
  if(revision!==carRevision||p.m.controlRevision<(settings.version??0))p.due=0
  if(p.map===world.map.version){
   p.synced=true;publish(p,true)
  }else requestMap(p)
 }catch(e){
  const reason=['member','expired','permission','character','island','name'].includes(e.message)?e.message:'network'
  if(reason==='member'||reason==='character'){
   for(const q of peers)if(before&&q.m===before)deny(q,reason)
  }
  deny(p,reason,reason!=='network')
 }finally{
  clearTimeout(timeout)
  p.checking=false
  if(p.pending&&!p.closed){const value=p.pending;p.pending=null;check(p,value,true)}
 }
}
function requestMap(p){
 if(p.m?.owner===p){meetings.leave(p.m);actions.clear(p.m)}
 p.synced=false;p.until=Date.now()+30000
 send(p,{type:'map',map:world.map.version,social:true,pointer:true,actions:1,speech:1})
}
async function reload(){
 if(draining)return
 if(rebuilding)return rebuilding
 rebuilding=(async()=>{
  try{
   const raw=await data.load()
   if(draining)return
   if(world?.map.key!==raw.key){
    ready=false
    for(const m of members.values()){spirit.leave(m);actions.clear(m);meetings.leave(m,'Bản đồ vừa thay đổi.')}
    for(const p of peers)if(p.verified){p.synced=false;send(p,{type:'loading'})}
    const map=build(raw)
    if(data.config.runtimeCredentials.email)await occupancy.refresh()
    if(!world){
     world=new World(map,epoch)
     world.captain.instanceId=world.idleInstance=randomUUID()
     clock=new IslandClock(data.island,data.readClock,()=>{dirty=true})
     activities=new ActivitySource(clock.schedule,data.readActivities)
     void clock.refresh()
     settings=new LiveSettings(data.island,world,members,data.settings,settingsChanged)
     npcs=new NpcRoom(world,settings,actions,data,controllers,()=>{dirty=true})
     npcs.positions=new Positions(npcs,talks)
     void settings.refresh()
     startWatching();speechHint()
    }
    else{speech.queues.clear();world.changeMap(map)}
    tickAt=performance.now();debt=0
    console.log('Map ready')
   }
   mapTime=Date.now();ready=true
   for(const p of peers)if(p.verified&&!p.synced)requestMap(p)
  }catch{
   ready=false;mapTime=Date.now()
   if(draining)return
   console.log('Map unavailable. Retrying.')
   for(const p of peers)deny(p,'network',false)
  }
 })()
 try{await rebuilding}finally{rebuilding=null}
}
function refreshMembers(){
 if(Date.now()-lastCheck<3000)return
 lastCheck=Date.now()
 for(const p of peers)if(p.verified)check(p,p.token,true)
}
function startWatching(){
 if(draining||watchStop)return
 watchStop=data.watch(refreshMembers,()=>{clearTimeout(watchTimer);watchTimer=setTimeout(()=>reload(),1200)},refreshSettings,catalogChanged,refreshNpcs,()=>clock.hint(),()=>spirit.hint(),speechHint,refreshEntry)
}
// One exit per controlling seat. The database commits the server snapshot, Spirit
// settlement and any NPC close together before the last frame is acknowledged.
async function exitCharacter(p,b){
 const m=p.m,seat=p.control
 const receipt=saved=>send(p,{type:'characterExit',seat,seq:b.seq,saved})
 if(m.owner!==p||!human(m)||m.departing||!m.spirit||p.checking||
   Object.keys(b).some(k=>!['op','map','epoch','id','seq','seat'].includes(k)))return receipt(false)
 const frame=m.departing=spirit.checkpoint(m)
 const chat=m.chat,trip=m.actor.trip,command=m.actor.command,map=world.map
 if(chat)talks.cancelGreeting(chat)
 // Pause the route at the position being saved. Dispose of it only on success.
 if(trip){m.actor.trip=null;dirty=true}
 try{
  if(chat?.opening){
   await chat.opening
   if(m.chat===chat)frame.dialog={session:chat.id,npc:chat.npc,delivered:chat.delivered}
  }
  if(!connected(p,Date.now())||p.control!==seat||m.owner!==p||!await spirit.saveExit(m,frame))
   throw Error('Save not confirmed')
  world.stop(m.actor)
  talks.end(m,'',true)
  // Park other observer sockets for this character before detach can promote one.
  for(const q of peers)if(q!==p&&q.m===m){
   send(q,{type:'characterOffline',seat:q.control})
   q.closed=true;detach(q,true);q.ws.close(1000)
  }
  p.closed=true
  detach(p,true)
  publish()
  receipt(true)
  p.ws.close(1000)
 }catch{
  if(!p.closed&&p.m===m&&p.control===seat){
   if(trip&&world.map===map&&!m.actor.trip&&m.actor.command===command&&human(m)&&m.actor.spiritBand?.walking!==false){
    m.actor.trip=trip
    dirty=true
   }
   receipt(false)
  }
 }finally{
  if(m.departing===frame)delete m.departing
 }
}
function receive(p,b){
 if(p.closed)return
 const now=Date.now()
 p.allow=Math.min(30,p.allow+(now-p.time)*.015);p.time=now
 if(--p.allow<0||!b||Array.isArray(b)||typeof b!=='object')return deny(p,'format',false)
 if(p.m?.departing&&p.m.owner===p&&['auth','logout','ready','sync'].includes(b.op))return
 if(b.op==='auth'&&typeof b.token==='string'&&b.token.length>0&&Object.keys(b).length===2){
  if(!ready)return deny(p,'network',false)
  if(p.authAt&&now-p.authAt<1000)return deny(p,'rate',false)
  p.authAt=now
  if(p.checking){p.pending=b.token;pause(p)}
  else check(p,b.token,true)
  return
 }
 if(!p.m)return deny(p,'login')
 if(b.op==='logout'){p.closed=true;detach(p,true);p.ws.close(1000);return}
 if(!p.verified||!ready||now>=p.deadline)return
 if(clientAnimation(b))return deny(p,'format',false)
 if(b.op==='ready'){
  if(b.map!==world.map.version)return requestMap(p)
  if(p.synced&&p.m.owner===p){spirit.cancel(p.m);meetings.leave(p.m);spirit.hint()}
  p.buildings=b.buildings===1;p.roofs=null
  p.social=b.social===true
  p.speech=p.social&&b.speech===1;p.lens=null
  p.pointer=b.pointer===true
  p.outdoors=p.social&&b.outdoors===true
  p.actions=p.social&&b.actions===1
  if(p.m.owner===p&&!p.outdoors&&p.m.actor.trip?.run)world.stop(p.m.actor)
  if(p.m.owner===p&&(!p.outdoors||!p.actions))actions.clear(p.m)
  p.map=b.map;p.synced=true
  startWatching()
  freshProbe(p)
  publish(p,true);dirty=true
  return
 }
 if(!p.synced)return
 if(b.op==='buildingView'){
  if(b.epoch===epoch&&b.seat===p.control&&p.buildings&&Array.isArray(b.keys)&&b.keys.length<=56&&
    b.keys.every(k=>typeof k==='string'&&/^p[0-9]{1,12}$/.test(k))){
   p.roofs=new Set(b.keys);dirty=true
  }
  return
 }
 if(b.op==='speechView'){
  if(b.epoch===epoch&&b.seat===p.control&&p.speech&&p.m?.owner===p&&p.map===world.map.version)
   speech.viewport(p,b)
  return
 }
 if(b.op==='configAck'){
  if(b.epoch===epoch&&b.version===p.sentConfig&&b.version===settings.version&&Number.isSafeInteger(b.version))p.configAck=b.version
  return
 }
 if(b.op==='sync'){freshProbe(p);publish(p,true);return}
 const m=p.m,a=m.actor
 const social=typeof b.op==='string'&&Object.hasOwn(socialFields,b.op)
 const action=b.op==='actionStart'||b.op==='actionStop'
 const reject=reason=>{
  if(action)return send(p,{type:'actionResult',seat:p.control,seq:b.seq,reason})
  if(b.op==='face')return send(p,{type:'faceResult',seq:b.seq,reason})
  if(social)return send(p,{type:'social',event:'problem',seat:p.control,seq:b.seq,message:'Thao tác không còn phù hợp.'})
  send(p,{type:'reject',reason,seq:b.seq})
 }
 if(b.epoch!==epoch||b.map!==world.map.version||b.seat!==p.control||b.id!==a.id)return reject('stale')
 if(!Number.isSafeInteger(b.seq)||b.seq!==p.seq+1)return reject('order')
 p.seq=b.seq
 if(b.op==='carSwitch'||a.npc||a===world.captain||members.get(m.id)!==m||a.instanceId!==m.instanceId||m.uid!==p.uid)return reject('readonly')
 if(m.savingHouse)return reject('busy')
 if(b.op==='characterExit')return void exitCharacter(p,b)
 if(m.departing)return reject('busy')
 if(b.op==='building'){
  if(!p.buildings||m.owner!==p||!human(m)||m.switching||m.meeting||m.chat||m.action||m.spirit?.home||
    Object.keys(b).some(k=>!['op','id','seat','epoch','map','seq','task','house'].includes(k)))return reject('busy')
  if(b.task==='exit'&&m.inside)return occupancy.exit(m)
  if(b.task!=='enter'||m.inside||!p.outdoors||a.spiritBand?.walking===false||a.spiritBand?.interactions===false)return reject('readonly')
  spirit.cancel(m)
  return occupancy.enter(m,b.house)
 }
 if(m.inside&&!['take','wall'].includes(b.op))return reject('readonly')
 if(b.op==='spirit')return spirit.command(p,b,now)
 if(m.owner===p){
  const band=a.spiritBand
  if(['point','pointNow','door','confirm'].includes(b.op)){
   if(band?.walking===false||b.pace==='run'&&!band?.running)return reject('readonly')
   spirit.cancel(m)
  }
  if(b.op==='scene'&&b.outdoors)spirit.cancel(m)
  if(band&&!band.interactions&&(['actionStart','approach','greet','say'].includes(b.op)||
   b.op==='answer'&&b.accept||b.op==='npcTalk'&&!['end','cancel'].includes(b.task)))return reject('readonly')
 }
 if(b.op==='localChat'){
  void localSocial.say(p,b,now).catch(()=>localSocial.tell(p,'unavailable',b.seq))
  return
 }
 if(b.op==='npcTalk'){
  void talks.command(p,b).catch(()=>{if(m.owner===p)send(p,{type:'npcTalk',event:'problem',seat:p.control,message:'Dịch vụ hội thoại tạm thời không khả dụng.'})})
  return
 }
 if(b.pace==='run'&&m.chat)return reject('busy')
 if(m.chat&&m.owner===p){
  if(['point','pointNow','door'].includes(b.op)||b.op==='scene'&&!b.outdoors){
   if(!m.chat.ambient||!m.chat.walking||b.op==='door'||b.op==='scene')talks.end(m)
  }
  else if(action||b.op==='face'||social&&b.op!=='scene')return reject('busy')
 }
 if(!human(m)&&b.op!=='wall')return reject('readonly')
 if(action){
  if(b.op==='actionStart'&&m.carRevision!==carRevision)return reject('stale')
  const error=actions.command(p,b,now)
  if(error)return reject(error)
  publish()
  return
 }
 if(b.op==='face'){
  if(m.owner!==p||!p.outdoors||meetings.locked(m))return reject('readonly')
  const error=face(p,b,now)
  if(error)return reject(error)
  publish()
  return
 }
 if(social){
  if(!p.social||m.owner!==p||Object.keys(b).some(k=>!['op','epoch','map','id','seq','seat',...socialFields[b.op]].includes(k)))return reject('format')
  if(b.op==='scene'&&b.outdoors===false){actions.clear(m);if(a.trip?.run)world.stop(a)}
  if(b.op==='payment')return void transfer(meetings,p,b,data.config.project,data.island)
  return meetings.command(p,b,now)
 }
 const fields={wall:['house'],take:[],point:['goal'],pointNow:['goal','pace','target','targetInstance'],door:['house'],confirm:['cmd','rev'],cancel:['cmd','rev']}
 if(!Object.hasOwn(fields,b.op)||Object.keys(b).some(k=>!['op','epoch','map','id','seq','seat',...fields[b.op]].includes(k)))return reject('format')
 if(b.op==='wall'){
  const site=world.map.list.find(e=>e.parcel.parcelId===b.house)
  if(!site||now-(p.wall||0)<1000)return reject('door')
  p.wall=now
  const reply=items=>{
   if(p.verified&&p.synced&&p.m===m&&p.deadline>Date.now())send(p,{type:'wall',items})
  }
  data.wall(p.token,site).then(reply,()=>reply(['Không tải được tường.']))
  return
 }
 if(b.op==='take'){
  if(m.owner!==p){take(p);publish()}
  return
 }
 if(m.owner!==p)return reject('readonly')
 if(meetings.locked(m)){
  send(p,{type:'social',event:'blocked',seat:p.control,seq:b.seq,message:'Hãy kết thúc tương tác trước khi di chuyển.'})
  return
 }
 if(m.action&&!m.action.interruptible)return reject('locked')
 let ok=false
 if(b.op==='point'||b.op==='pointNow'){
  if(b.pace!==undefined&&!['walk','run'].includes(b.pace))return reject('format')
  const run=b.pace==='run'
  if(run&&(!p.social||!p.outdoors||!p.pointer||m.switching||m.meeting||m.chat))return reject('readonly')
  let goal=b.goal
  if(b.target!==undefined||b.targetInstance!==undefined){
   if(!run||goal!==undefined||typeof b.targetInstance!=='string')return reject('format')
   const target=world.people.find(other=>other!==a&&!other.inHouse&&other.id===b.target&&other.instanceId===b.targetInstance)
   if(!target)return reject('point')
   // Resolve one free destination. No meeting, target tracking or NPC interaction.
   goal=nearby(world,a,target)
   if(!goal)return reject('route')
  }
  if(!Array.isArray(goal)||goal.length!==2||!goal.every(x=>Number.isFinite(x)&&Math.abs(x)<384))return reject('point')
  if(run&&!world.nav.walkable(goal))return reject('point')
  ok=world.request(a,goal,{byClick:true,pace:b.pace})
 }else if(b.op==='door'){
  const site=p.pointer&&b.house==='port'?'port':world.map.list.find(e=>e.parcel.parcelId===b.house)
  if(!site)return reject('door')
  const d=world.nav.door(site)
  ok=d&&world.request(a,d,{site,accept:true})
 }else{
  if(!a.trip||a.command!==b.cmd||a.rev!==b.rev)return reject('rev')
  if(b.op==='confirm'){if(!a.trip.pending)return reject('rev');ok=world.confirm(a)}
  else{world.stop(a);ok=true}
 }
 if(ok&&a.trip)actions.cancel(m)
 publish()
 if(!ok)return reject('route')
 send(p,{type:'ok',seq:b.seq,rev:a.rev,seat:p.control,cmd:a.command,follow:!!a.trip?.run&&!a.trip.pending})
}
// Bound anonymous reads even when the listener sits behind a shared proxy.
let credit=120,updated=performance.now()
const sockets=new WeakMap()
function allowRead(socket){
 const now=performance.now(),b=sockets.get(socket)||{at:now,left:8}
 credit=Math.min(120,credit+(now-updated)*.012);updated=now
 b.left=Math.min(8,b.left+(now-b.at)*.001);b.at=now
 sockets.set(socket,b)
 if(credit<1||b.left<1)return false
 credit--;b.left--
 return true
}
const verifyHttpRead=httpReadAuth(data.httpUser)
const verifyInternalRead=internalReadAuth(data.transportKey)
const requireHttpReadAuth=true
const server=http.createServer(async(req,res)=>{
 const end=(status,body)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  res.end(body && JSON.stringify(body))
 }
 if(req.url==='/spirit-ticket'&&hosts.has(req.headers.host)&&!draining&&ready)return void spirit.claim(req,end)
 if(req.method==='GET'&&/^\/spirit-calendar\?from=\d{13}$/.test(req.url)&&hosts.has(req.headers.host)&&ready){
  if(!allowRead(req.socket))return end(429)
  if(!await verifyInternalRead(req.headers['x-diary-internal']))return end(401)
  const from=Number(req.url.split('=')[1]),now=Date.now()
  if(from<clock.schedule.firstMs||from>now+60000)return end(400)
  return end(200,clock.schedule.windows(from,now+86400000).map(w=>[w.startMs,w.endMs,w.phase==='DAY']))
 }
 if(req.url==='/speech-view'&&hosts.has(req.headers.host)&&!draining&&ready){
  if(req.headers.origin!=='https://control.rivebase.com')return end(403)
  res.setHeader('Access-Control-Allow-Origin',req.headers.origin)
  res.setHeader('Access-Control-Allow-Headers','authorization')
  res.setHeader('Access-Control-Allow-Methods','GET')
  if(req.method==='OPTIONS')return end(204)
  if(req.method!=='GET'||!allowRead(req.socket))return end(429)
  const token=req.headers.authorization?.match(/^Bearer ([\w.-]{20,7000})$/)?.[1]
  if(!token)return end(403)
  return void data.inspectSpeech(token).then(ok=>{
   if(ok!==true)return end(403)
   const p=controllers().find(m=>m.role==='owner')?.owner
   if(!p?.outdoors||!p.lens?.measurement||!speech.cfg?.debug)return end(404)
   const {w,h,level,measurement}=p.lens
   end(200,{w,h,level,...measurement})
  },()=>end(403))
 }
 if(req.url==='/npc-ticket'&&hosts.has(req.headers.host)&&!draining&&ready)return void talks.claim(req,end)
 if((req.url==='/npc-control'||req.url==='/npc-position'||req.url==='/npc-life-status')&&hosts.has(req.headers.host)&&!draining&&ready)return void handleNpc(req,res,npcs,end,allowRead)
 const readPath=req.url.split('?',1)[0]
 if(protectedReadPaths.has(readPath)){
  if(!hosts.has(req.headers.host))return end(403)
  const origin=req.headers.origin
  const control=origin==='https://control.rivebase.com'
  const allowed=control?['/character-config','/clock-config','/island-timeline'].includes(readPath):
   origins.has(origin)&&(readPath!=='/character-config'||bind==='127.0.0.1')
  if(origin!==undefined&&!allowed)return end(403)
  if(origin){
   res.setHeader('Access-Control-Allow-Origin',origin)
   res.setHeader('Vary','Origin, Authorization')
   res.setHeader('Access-Control-Allow-Headers','authorization')
   res.setHeader('Access-Control-Allow-Methods','GET, HEAD, OPTIONS')
  }
  if(req.method==='OPTIONS')return end(origin?204:403)
  if(!['GET','HEAD'].includes(req.method))return end(405)
  if(requireHttpReadAuth){
   if(!req.headers.authorization)return end(401)
   if(!allowRead(req.socket))return end(429)
   if(!await verifyHttpRead(req.headers.authorization))return end(401)
  }
 }
 if(!['GET','HEAD'].includes(req.method))return end(405)
 if(req.url==='/health'||req.url==='/healthz'){
  const ok=ready&&!draining
  return end(ok?200:503,{ready:ok,version:'PORT-01',houseEnter:1,spirit:1,aiSpirit:1,privateSpirit:1,npcAI:7,npcAccess:1,npcRegistry:1,npcTalk:4,npcDialogue:1,localSocial:1,lifeActions:2,speech:1,npcPublicOnly:1,npcPosition:1,characterExit:1,hud:2,npcMemory:1,npcPrompt:1,clock:3,cycleNumber:true,groundClick:2,pace:1})
 }
 if(!hosts.has(req.headers.host))return end(403)
 if(req.url==='/clock05-fingerprint'){
  if(!allowRead(req.socket))return end(429)
  if(!await verifyInternalRead(req.headers['x-diary-internal']))return end(401)
  return end(200,fingerprint)
 }
 if(req.url.split('?',1)[0]==='/island-timeline'){
  if(req.url.length>256)return end(400)
  const origin=req.headers.origin
  if(origin){
   if(!origins.has(origin)&&origin!=='https://control.rivebase.com')return end(403)
   res.setHeader('Access-Control-Allow-Origin',origin)
   res.setHeader('Vary','Origin')
  }
  if(!ready||draining||!activities)return end(503)
  if(!requireHttpReadAuth&&!allowRead(req.socket)){res.setHeader('Retry-After','30');return end(429)}
  return void timeline(new URL(req.url,'http://localhost'),activities)
   .then(([status,body])=>end(status,body),()=>end(503))
 }
 if(req.url==='/character-config'||req.url==='/clock-config'){
  const origin=req.headers.origin
  if(origin){
   const islandClockRead=req.url==='/clock-config'&&origins.has(origin)
   if(origin!=='https://control.rivebase.com'&&!islandClockRead&&!(bind==='127.0.0.1'&&origins.has(origin)))return end(403)
   res.setHeader('Access-Control-Allow-Origin',origin)
   res.setHeader('Vary','Origin')
  }
  if(!ready||draining)return end(503)
  if(req.url==='/clock-config'){
   const snapshot=clock.snapshot()
   return snapshot?end(200,snapshot):end(503)
  }
  const version=settings.version,now=Date.now()
  const synced=version!==null&&world.people.every(a=>a.configVersion===version)&&
    [...peers].every(p=>!connected(p,now)||(p.sentConfig===version&&p.configAck===version))
  return end(200,{ready:true,island:data.island,version,synced})
 }
 const port=req.url==='/island?port=1'
 if(!port&&req.url!=='/island'&&req.url!=='/presence')return end(404)
 const origin=req.headers.origin
 if(origin!==undefined){
  if(!origins.has(origin))return end(403)
  res.setHeader('Access-Control-Allow-Origin',origin)
  res.setHeader('Vary','Origin')
 }
 if(!ready||draining)return end(503)
 if(req.url==='/presence'){
  if(!requireHttpReadAuth&&!allowRead(req.socket)){res.setHeader('Retry-After','30');return end(429)}
  return end(200,{online:online(),clock:clock.snapshot()})
 }
 const {version,signature,legacySignature,houses}=world.map
 return end(200,{version,signature:port?signature:legacySignature,houses})
})
server.headersTimeout=15000
server.requestTimeout=20000
const hub=new WebSocketServer({noServer:true,maxPayload:8192,perMessageDeflate:false,clientTracking:false})
server.on('upgrade',(req,socket,head)=>{
 const reject=status=>socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
 if(req.url!=='/mp'||!origins.has(req.headers.origin)||!hosts.has(req.headers.host)||req.headers['sec-websocket-protocol'])return reject('403 Forbidden')
 if(!ready||draining)return reject('503 Service Unavailable')
 if(peers.size>=32||[...peers].filter(p=>!p.verified).length>=5)return reject('429 Too Many Requests')
 hub.handleUpgrade(req,socket,head,ws=>{
  const p={ws,samples:[],probes:new Map(),control:randomUUID(),paths:new Map(),seq:0,no:0,time:Date.now(),pong:Date.now(),allow:30,until:Date.now()+15000}
  peers.add(p)
  ws.on('pong',bytes=>pong(p,bytes))
  ws.on('message',(bytes,binary)=>{
   if(binary||p.m&&bytes.length>1024&&!bytes.toString().startsWith('{"op":"npcTalk",')&&!p.checking&&!bytes.toString().startsWith('{"op":"auth"'))return deny(p,'format',false)
   try{receive(p,JSON.parse(bytes.toString('utf8')))}catch{deny(p,'format',false)}
  })
  ws.on('error',()=>ws.terminate())
  ws.on('close',()=>{p.closed=true;peers.delete(p);detach(p);p.pending=null})
 })
})
const heartbeat=setInterval(()=>{
 const now=Date.now()
 for(const p of peers){
  if(p.closed)continue
  if(now-p.pong>6500||!p.synced&&now>p.until){p.ws.terminate();continue}
  if(p.ws.readyState===1){probe(p);if(p.verified&&p.synced&&now-p.lastOutput>3500)send(p,{type:'beat'})}
  if(p.m&&p.verified&&now>=p.deadline)deny(p,'expired')
  else if(p.m&&p.verified&&p.due<=now&&!p.checking)check(p,p.token)
 }
 clock?.poll(now)
 if(peers.size)presence()
 if(peers.size&&npcs&&now-(npcs.lastPoll??0)>25000){npcs.lastPoll=now;refreshNpcs()}
 if(settings&&now-(settings.lastPoll??0)>45000){
  if(settings.lastPoll){void settings.refresh();if(peers.size)refreshEntry()}
  settings.lastPoll=now
 }
 if((!ready||[...peers].some(p=>p.verified))&&now-mapTime>=(ready?45000:15000))reload()
},2000)
const simulation=setInterval(()=>{
 const t=performance.now(),now=Date.now()
 debt+=Math.min(t-tickAt,500)*HZ/1000;tickAt=t
 if(!members.size&&speech.queues.size)speech.queues.clear()
 if(!ready||!members.size&&!dirty&&!world.people.some(a=>a.npc&&a.trip)){debt=0;return}
 for(const m of members.values())if(!m.owner&&m.until<=now){
  const s=[...peers].find(p=>p.m===m&&p.verified&&p.synced)
  if(s)take(s);else dropActor(m)
 }
 occupancy.step(now)
 spirit.step(now)
 localSocial.step(now)
 talks.step(now)
 npcs?.tick(now)
 actions.step(now)
 meetings.step(now)
 speech.tick(now)
 if(dirty)publish()
 while(debt>=1){
  debt--
  const before=world.events.at(-1)
  const live=world.people.some(a=>a.trip&&!a.trip.pending)
  if(live){
   world.step()
   for(const a of world.people)if(a.step?.some(v=>v)){
    a.trace??=[];a.trace.push(a.position.map(round))
   }
   if(world.events.at(-1)!==before||world.tick%3===0)publish()
  }else{
   world.tick++
   for(const a of world.people)if(a.animationFps?.idle)a.idle(1/HZ)
   if(moving)publish()
  }
  moving=live
 }
},8)

async function shutdown(){
 if(draining)return
 for(const m of members.values())talks.end(m)
 draining=true;ready=false
 clearInterval(simulation);clearInterval(heartbeat)
 clearTimeout(settingsTimer);clearTimeout(catalogTimer);clearTimeout(npcTimer)
 clock?.stop()
 if(settings)settings.stopped=true
 clearTimeout(speechTimer)
 clearTimeout(watchTimer)
 const force=setTimeout(()=>{for(const p of peers)p.ws.terminate();process.exit(0)},7000)
 const httpClosed=new Promise(done=>server.close(done))
 const closing=[...peers].map(p=>new Promise(done=>{
  p.closed=true;p.verified=false;p.token=p.pending=null
  p.ws.once('close',done)
  p.ws.close(1012,'Restart')
 }))
 hub.close()
 if(watchStop)closing.push(watchStop())
 await Promise.allSettled([httpClosed,...closing])
 clearTimeout(force)
 process.exit(0)
}
process.once('SIGTERM',shutdown)
process.once('SIGINT',shutdown)
server.on('error',()=>{console.error('Server could not listen');process.exit(1)})
server.listen(port,bind,()=>{
 console.log('Diary Island Server FIN-01 listening on port',port)
 reload()
})


