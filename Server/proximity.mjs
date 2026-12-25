import {randomUUID} from 'node:crypto'

// A speaker has a short-lived queue, not a replayable conversation history.
// The public identifier is deliberately unrelated to a session/meeting capability.
const words=new Intl.Segmenter('vi',{granularity:'sentence'})
const measure=word=>Array.from(word).reduce((n,ch)=>n+(/[\p{Extended_Pictographic}\p{Script=Han}]/u.test(ch)?1.1:/[MW@]/.test(ch)?.95:.63),0)
export function segments(text,c){
 const span=(c.width-26-c.stroke*2)/c.font
 const out=[]
 let line='',lines=[],size=0
 function flush(){
  if(line)lines.push(line)
  if(lines.length)out.push(lines.join('\n'))
  line='';lines=[];size=0
 }
 for(const {segment} of words.segment(text)){
  const tokens=segment.trim().split(/\s+/).filter(Boolean)
  if(!tokens.length)continue
  if(c.segment&&line&&measure(segment)>span*(c.lines-lines.length)-size)flush()
  for(const token of tokens){
   const w=measure(token)
   if(line&&size+.32+w>span){
    lines.push(line);size=0;line=''
    if(lines.length===c.lines)flush()
   }
   if(out.length>=c.queue||!c.segment&&out.length)return out
   size+=w+(line?.32:0)
   line+=(line?' ':'')+token
  }
 }
 flush()
 return out
}
export function field(w,h,level,c){
 const overview=Math.max((w+2)/1400,(h+2)/775,w<=780?0:Math.min((w-10)/1295,(h-110)/672.5))
 const scale=4*overview*c.zoom[level-1]
 return {scale,halfW:w/(2*scale),halfH:h/(2*scale)}
}
export class Proximity{
 queues=new Map()
 constructor(room){this.room=room}
 configure({island,camera,speech,revision}){
  if(!island||!camera||!speech||this.revision>=revision)return
  Object.assign(this,{island,camera,cfg:speech,revision})
  // Old geometry and consent cannot be retroactively applied to a new policy.
  this.queues.clear()
 }
 settings(p){
  if(!this.cfg||!p.speech)return
  const {debug,...common}=this.cfg
  this.room.send(p,{type:'speechSettings',seat:p.control,island:this.island,revision:this.revision,
   settings:p.m.role==='owner'?{...common,debug}:common})
 }
 viewport(p,b){
  const {w,h,level,x,y}=b
  if(!p.speech||![w,h,level].every(Number.isInteger)||w<1||w>10000||h<1||h>6000||level<2||level>4||
    ![x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<=750)){p.lens=null;return}
  p.lens={w,h,level,x,y}
  const {scale,px,py}=b
  if(p.m?.role==='owner'&&this.cfg?.debug&&[scale,px,py].every(Number.isFinite)&&scale>0&&scale<300)
   p.lens.measurement={scale,px,py}
 }
 active(m,now){
  const p=m?.owner
  return !!(!m.inside&&!m.savingHouse&&p&&p.uid===m.uid&&p.m===m&&p.outdoors&&p.social&&p.map===this.room.getWorld()?.map.version&&
   this.room.connected(p,now)&&this.room.human(m)&&this.room.members.get(m.id)===m)
 }
 inside(m,item,now){
  const p=m.owner,l=p?.lens,c=this.cfg
  if(!l||!this.active(m,now)||!p.speech)return false
  if(item.visibility==='private'&&!item.parties.includes(m))return false
  const a=m.actor,t=item.actor
  const area=a.interiorId??null,floor=a.floorId??null
  if((c.interior||area!==null||item.interior!==null)&&area!==item.interior)return false
  if((c.floor||area!==null||floor!==null||item.floor!==null)&&floor!==item.floor)return false
  const dx=a.position[0]-t.position[0],dy=a.position[1]-t.position[1]
  if(item.visibility==='public'&&Math.hypot(dx,dy)>c.distance)return false
  // NPC conversations always require the observer to see the speaker.
  if(!c.frustum&&!item.npcTalk)return true
  // Only CSS dimensions and an allowed stop are used while locked. Ignore
  // claims about the speaker's position, visibility, identity or distance.
  const cam=this.camera,day=this.phase?.(now)==='NIGHT'?'night':'day'
  const level=Math.max(2,cam[day+'Min'],Math.min(cam[day+'Max'],l.level))
  const {halfW,halfH,scale}=field(l.w,l.h,level,cam)
  const [x,y]=a.position,[tx,ty]=t.position
  const fixed=cam.lock&&cam[day+'Lock']||!cam.manualPan
  const cx=fixed?x-y+cam.offsetX/scale:l.x
  const cy=fixed?(x+y-(a.height??1.75)*(a.visualScale??1))*.53+cam.offsetY/scale:l.y
  return Math.abs(tx-ty-cx)<=halfW&&Math.abs((tx+ty)*.53-cy)<=halfH
 }
 add(session,actor,kind,text,mode,now=Date.now()){
  const c=this.cfg
  const visibility=mode==='public'?'public':'private'
  if(!c?.enabled||!c[visibility]||typeof text!=='string'||!text.trim())return
  const parties=session.m?[session.m]:[session.a,session.b]
  if(!parties.every(m=>this.active(m,now)))return
  session.speechId??=randomUUID()
  const key=actor.id+(visibility==='public'?':public':':'+session.speechId)
  const list=(this.queues.get(key)||[]).filter(i=>i.expiresAt>now)
  const parts=segments(text.slice(0,16000),c)
  for(const part of parts){
   if(list.length>=c.queue){
    if(list.length===1)break
    const removed=list.splice(1,1)[0]
    // Compact deadlines as well, otherwise bursts create an unbounded delay.
    for(const i of list.slice(1)){
     const dt=removed.expiresAt-removed.startAt
     i.startAt-=dt;i.expiresAt-=dt
    }
   }
   const startAt=Math.max(now,list.at(-1)?.expiresAt??0)
   const expiresAt=startAt+Math.max(c.minMs,Math.min(c.maxMs,Math.ceil(1000*Array.from(part).length/c.speed)))
   list.push({actor,instance:actor.instanceId,parties,npcTalk:!!session.m,kind,text:part,visibility,startAt,expiresAt,
    id:randomUUID(),conversation:session.speechId,interior:actor.interiorId??null,floor:actor.floorId??null,sent:new Set()})
  }
  if(list.length)this.queues.set(key,list)
 }
 end(session,now=Date.now()){
  if(!session.speechId)return
  for(const [key,list] of this.queues){
   const next=list.filter(i=>i.conversation!==session.speechId||i.startAt<=now)
   if(next.length)this.queues.set(key,next)
   else this.queues.delete(key)
  }
 }
 tick(now){
  if(!this.queues.size||now<this.next)return
  this.next=now+90
  for(const [key,list] of this.queues){
   while(list.length&&list[0].expiresAt<=now)list.shift()
   if(!list.length){this.queues.delete(key);continue}
   const item=list[0],a=item.actor
   if(a.instanceId!==item.instance||!this.room.getWorld().people.includes(a)||
     (a.interiorId??null)!==item.interior||(a.floorId??null)!==item.floor){
    this.queues.delete(key);continue
   }
   if(item.startAt>now||!item.parties.every(m=>this.active(m,now)))continue
   for(const m of item.visibility==='private'?item.parties:this.room.members.values()){
    const p=m.owner
    if(!p||item.sent.has(p.control)||!this.inside(m,item,now))continue
    item.sent.add(p.control)
    this.room.send(p,{type:'speech',seat:p.control,island:this.island,revision:this.revision,
      speaker:a.id,kind:item.kind,instance:item.instance,messageId:item.id,conversation:item.conversation,
      participant:item.parties.includes(m),visibility:item.visibility,text:item.text,interior:item.interior,
      floor:item.floor,startAt:item.startAt,expiresAt:item.expiresAt,serverTime:now})
   }
  }
 }
}
