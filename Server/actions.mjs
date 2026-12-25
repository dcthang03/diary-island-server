import {eligibleLifeClip} from './life-actions.mjs'
import {turnToward} from './facing.mjs'
import {randomUUID} from 'node:crypto'
import {resolveAction} from './settings.mjs'

const key=s=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,95}$/.test(s)
const positive=n=>Number.isFinite(n)&&n>0
const version=n=>Number.isSafeInteger(n)&&n>0
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const file=(s,ext)=>typeof s==='string'&&s.endsWith(ext)&&!s.includes('..')&&!/[\s\\]/.test(s)
const blocked=/^(?:idle|walk|run|movement|locomotion|system|internal|transition|automatic|group|paired|object|building)(?:_|$)/
const reserved=/(?:^|_)(?:internal|system|transition)(?:_|$)/
const individual=new Set(['action','gesture','emote','expression','personal'])
const fields=new Set(['op','epoch','map','id','seat','seq'])
const label=(s,fallback)=>typeof s==='string'&&s.trim()?s.trim().slice(0,96):fallback

// Chỉ dùng mô tả đã xuất bản từ RPC của thành viên. Trình duyệt còn kiểm tra từng byte và khung atlas.
export function actionCatalog(car,includeLife=false){
 const rows=new Map(),duplicates=new Set()
 if(car?.status!=='published'||car.visibility!=='members'||!car.characterId||car.enabled===false||
    !version(car.assetVersion)||!Array.isArray(car.animations))return rows
 for(const clip of car.animations){
  if(!clip||clip.characterId!==car.characterId||clip.enabled!==true||clip.status!=='published'||
     !clip.animationId||!version(clip.assetVersion)||clip.directions!==16||clip.metadata?.format!=='car-atlas-v1'||
     !version(clip.frameCount)||!version(clip.sourceFps)||!positive(clip.duration)||
     Math.abs(clip.sourceFps*clip.duration-clip.frameCount)>=1.00001||typeof clip.loop!=='boolean'||
     !digest(clip.checksum)||!file(clip.spriteJsonUrl,'.json')||!Array.isArray(clip.pages)||
     !clip.pages.length||!clip.pages.every(p=>file(p?.path,'.webp')&&digest(p.checksum)))continue
  const info=clip.metadata,meta=info.action??info,animationKey=clip.animationKey
  const actionKey=meta.actionKey??clip.actionKey??animationKey
  const lifeOnly=includeLife&&eligibleLifeClip(clip)
  const source=String(clip.animationCategory??'').toLowerCase()
  const category=label(meta.category??clip.category,source||'action').toLowerCase()
  if(!key(animationKey)||!key(actionKey)||!lifeOnly&&([source,category,animationKey,actionKey].some(s=>blocked.test(s)||reserved.test(s))||
     info.action===false||info.active===false||info.enabled===false||info.internal||info.system||info.transition||
     meta.enabled===false||meta.active===false||meta.internal||meta.system||meta.transition||
     (animationKey!=='talk'&&!individual.has(source)&&info.action?.enabled!==true&&info.active!==true)))continue
  const catalogKey=lifeOnly?animationKey:actionKey
  if(rows.has(catalogKey))duplicates.add(catalogKey)
  const order=meta.sortOrder??clip.sortOrder
  rows.set(catalogKey,{actionKey:catalogKey,animationKey,lifeOnly,assetVersion:clip.assetVersion,checksum:clip.checksum,
   displayName:label(meta.displayName??clip.displayName??clip.animationName,actionKey),
   icon:label(meta.icon??clip.icon,'✦'),category,sortOrder:Number.isFinite(order)?order:100,
   duration:clip.duration,sourceFps:clip.sourceFps,loop:clip.loop,interruptible:lifeOnly||(meta.interruptible??clip.interruptible)!==false,
   animationPlaybackSpeed:positive(clip.defaultAnimationPlaybackSpeed)?clip.defaultAnimationPlaybackSpeed:1,enabled:true})
 }
 for(const k of duplicates)rows.delete(k)
 return rows
}

export const elapsed=(s,now)=>s.offset+Math.max(0,now-s.anchorAt)*s.playbackSpeed/1000
function deadline(s){
 s.endsAt=s.limit==null?null:s.anchorAt+Math.ceil((s.limit-s.offset)*1000/s.playbackSpeed)
}

// Một đồng hồ chung của phòng. Không lưu lịch sử, không tạo tác vụ hẹn giờ theo nhân vật.
export class ActionRoom{
 active=new Set()
 revision=0
 constructor(world,settings,changed){Object.assign(this,{world,settings,changed})}
 touch(m,state){
  m.action=state
  if(state){state.revision=++this.revision;this.active.add(m)}
  else{this.revision++;this.active.delete(m)}
  this.changed()
 }
 clear(m){
  // Không có bản ghi trong tập đang phát tương ứng với NONE.
  if(m.action)this.touch(m,null)
 }
 cancel(m){
  if(m.action&&m.action.state!=='CANCELLED')this.touch(m,{...m.action,state:'CANCELLED'})
 }
 catalog(m){
  const c=m.actor.car,rows=actionCatalog(c,!!m.record)
  const stamp=JSON.stringify([m.instanceId,c?.characterId,c?.assetVersion,...rows.values()])
  if(stamp!==m.actionStamp){
   m.actionStamp=stamp
   m.actionToken=randomUUID()
   m.actionRows=rows
   const s=m.action,clip=rows.get(s?.actionKey)
   if(s&&(!clip||s.characterId!==c.characterId||s.characterInstanceId!==m.instanceId||
      s.assetVersion!==clip.assetVersion||s.checksum!==clip.checksum||s.animationKey!==clip.animationKey))this.clear(m)
   this.changed()
  }
 }
 frame(p,f){
  if(!p.actions){if(f.full)f.actionKeys=[];return}
  const m=p.m,token=f.active&&p.outdoors?m.actionToken:null
  if(f.full)f.actionProtocol=1
  if(f.full||p.sentCatalog!==token){
   p.sentCatalog=f.actionCatalog=token
   f.actionOptions=token?[...m.actionRows.values()].filter(r=>!r.lifeOnly&&r.animationKey!=='talk'&&r.actionKey!=='talk'):[]
   f.actionKeys=f.actionOptions.map(x=>x.actionKey)
  }
  // Khi trường actions có mặt, thay toàn bộ tập đang phát. Bản rỗng xóa trạng thái cũ.
  if(f.full||p.sentActions!==this.revision){
   p.sentActions=this.revision
   f.actions=Object.fromEntries([...this.active].map(a=>[a.actor.id,a.action]))
  }
 }
 speed(m,row){
  const live=this.settings()
  const snapshot=live.personal.get(m.id)??live.current??{rules:new Map()}
  const {animationPlaybackSpeed}=resolveAction(m.actor,snapshot,m.id,row.animationKey)
  return (positive(animationPlaybackSpeed)?animationPlaybackSpeed:row.animationPlaybackSpeed)*(m.actor.spiritBand?.playback??1)
 }
 settingsChanged(now){
  this.step(now)
  for(const m of this.active){
   const s=m.action,playbackSpeed=this.speed(m,m.actionRows.get(s.actionKey))
   if(playbackSpeed===s.playbackSpeed)continue
   // Chốt số giây nguồn đã phát trước khi thay hệ số, kể cả khi đang chờ hết vòng.
   s.offset=elapsed(s,now)
   s.anchorAt=Math.max(now,s.startedAt)
   s.playbackSpeed=playbackSpeed
   deadline(s)
   this.touch(m,s)
  }
 }
 command(p,b,now){
  const m=p.m,a=m.actor,s=m.action,start=b.op==='actionStart'
  if(!p.actions||!p.outdoors||m.owner!==p||m.controller!=='Human'||a.instanceId!==m.instanceId||
     m.switching||m.meeting)return 'readonly'
  if(Object.keys(b).some(k=>!fields.has(k)&&!(start?k==='actionKey'||k==='catalog'||k==='look':k==='actionInstanceId')))return 'format'
  if(!start){
   if(!s||s.state==='CANCELLED'||b.actionInstanceId!==s.actionInstanceId)return 'stale'
   if(s.interruptible){this.cancel(m);return}
   if(!s.loop||s.limit!=null)return 'locked'
   s.limit=(Math.floor(elapsed(s,now)/s.duration)+1)*s.duration
   s.state='FINISHING'
   deadline(s)
   this.touch(m,s)
   return
  }
  if(s&&!s.interruptible)return 'locked'
  if(!key(b.actionKey)||!m.actionToken||b.catalog!==m.actionToken)return 'stale'
  const row=m.actionRows.get(b.actionKey)
  if(!row||row.lifeOnly||row.animationKey==='talk'||row.actionKey==='talk'||a.car?.characterId!==a.characterId)return 'unavailable'
  // Điểm nhìn chỉ tham chiếu cá thể công khai. Ghế phát động tác vẫn lấy từ kết nối.
  let target
  if(b.look!==undefined){
   if(!Array.isArray(b.look)||b.look.length!==3||!b.look.every(x=>typeof x==='string'&&x.length>0))return 'format'
   const [id,instance,asset]=b.look
   target=this.world().people.find(x=>x.id===id&&x.instanceId===instance&&(x.characterId??x.appearanceId)===asset)
   if(!target||target===a)return 'stale'
  }
  const error=this.start(m,row,now)
  if(!error&&target)turnToward(a,target.position)
  return error
 }
 // Tái sử dụng đồng hồ và đồng bộ của NPC-4J, chỉ sau khi đã xác minh nguồn lệnh.
 start(m,row,now){
  const a=m.actor
  if(m.action&&!m.action.interruptible)return 'locked'
  if(now-(m.lastAction??-Infinity)<200)return 'rate'
  const playbackSpeed=this.speed(m,row),startedAt=now+80
  const action={state:'STARTING',actionInstanceId:randomUUID(),actorId:a.id,characterInstanceId:m.instanceId,
   characterId:a.characterId,actionKey:row.actionKey,animationKey:row.animationKey,assetVersion:row.assetVersion,
   checksum:row.checksum,sourceFps:row.sourceFps,startedAt,anchorAt:startedAt,offset:0,duration:row.duration,
   playbackSpeed,movementSpeed:0,loop:row.loop,interruptible:row.interruptible,limit:row.loop?null:row.duration}
  deadline(action)
  this.world().stop(a)
  a.trace=[]
  m.lastAction=now
  this.touch(m,action)
 }
 step(now){
  for(const m of this.active){
   const s=m.action
   if(s.state==='CANCELLED'||s.endsAt!=null&&now>=s.endsAt){this.clear(m);continue}
   if(now<s.startedAt)continue
   const state=s.limit!=null&&(s.loop||now>=s.endsAt-80)?'FINISHING':'PLAYING'
   if(s.state!==state){s.state=state;this.touch(m,s)}
  }
 }
}
