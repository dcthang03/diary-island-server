import {Speech} from './speech.mjs'
import {randomUUID} from 'node:crypto'
import {nearby,seatPair,face,suitable} from './rendezvous.mjs'

export const socialFields={
 scene:['outdoors'], approach:['target','ticket','autoGreet'], greet:['target','ticket','autoGreet'],
 answer:['meeting','accept'], cancelMeet:['meeting'],
 payment:['meeting','request','amount'],say:['meeting','mid','text','visibility'], endChat:['meeting']
}
// Chỉ lấy danh tính đã xác minh. Với 4D, chính thực thể hiện hành giới hạn vòng đời.
export function characterKey(u){return u.cid??u.character_id??null}
const far='Hai bạn đã ở quá xa.'
const lost='Người kia đã rời cảnh hoặc đổi quyền điều khiển.'
const wait='Hãy đợi một lát trước khi chào lại.'
const busy='Người chơi đang bận.'
const noSpace='Chưa có chỗ đứng phù hợp.'
const pairKey=(m,n)=>m.id+'/'+n.id
const between=(m,n)=>dist(m.actor.position,n.actor.position)

export class Meetings{
 speech=new Speech(this)
 sessions=new Set()
 cooldown=new Map()
 attempts=new Map()
 constructor(getWorld,members,connected,send,mark,human){
  Object.assign(this,{getWorld,members,connected,send,mark,human})
 }
 available(m){
  const p=m?.owner
  return !!(!m?.inside&&!m?.savingHouse&&m?.actor?.spiritBand?.interactions!==false&&!m?.action&&!m?.chat&&!m?.switching&&m?.controller==='Human'&&this.human(m)&&!!p&&p.uid===m.uid&&!!m.ticket&&p.social&&p.outdoors&&p.m===m&&this.connected(p,Date.now())&&
   p.map===this.getWorld().map.version&&this.members.get(m.id)===m)
 }
 state(m){
  const s=m.meeting
  return !s?'free':s.phase==='chat'?'chat':'busy'
 }
 roster(){
  const rows=[]
  for(const m of this.members.values())if(this.available(m))rows.push([m.actor.id,m.ticket,this.state(m)])
  return rows
 }
 tell(m,event,data={}){
  const p=m.owner
  if(p?.social&&p.m===m&&!p.closed)this.send(p,{type:'social',seat:p.control,event,...data})
 }
 pin(m){return {member:m.id,uid:m.uid,character:m.cid,instance:m.instanceId,actor:m.actor,seat:m.owner.control,ticket:m.ticket}}
 valid(m,x){
  return this.available(m)&&x.member===m.id&&x.uid===m.uid&&x.character===m.cid&&
    x.instance===m.instanceId&&x.actor===m.actor&&x.seat===m.owner.control&&m.ticket===x.ticket
 }
 notify(s){
  const {a,b,phase,id}=s
  const emit=(m,other,side)=>this.tell(m,'meeting',{meeting:id,phase,side,
   target:other.actor.id,ticket:other.ticket,name:other.actor.displayName,model:other.actor.appearanceId})
  emit(a,b,'sender')
  if(phase!=='approach')emit(b,a,'receiver')
  this.mark()
 }
 open(a,b,phase,ms){
  const s={a,b,phase,id:randomUUID(),from:this.pin(a),to:this.pin(b),until:Date.now()+ms,retries:0}
  this.sessions.add(s)
  a.meeting=s
  if(phase!=='approach')b.meeting=s
  this.notify(s)
  return s
 }
 close(s,message='',cool=false){
  if(!s||!this.sessions.delete(s))return
  this.speech.end(s)
  const {a,b,id,phase}=s
  if(cool)this.cooldown.set(pairKey(a,b),Date.now()+30000)
  for(const m of [a,b]){
   if(m.meeting!==s)continue
   m.meeting=null
   if(phase==='approach'||phase==='walk')this.getWorld().stop(m.actor)
   this.tell(m,'closed',{meeting:id,message:cool?(m===a?b.actor.displayName+' chưa tiện trò chuyện.':''):message})
  }
  this.mark()
 }
 leave(m,message=lost){
  for(const s of this.sessions)if(s.a===m||s.b===m)this.close(s,message)
  m.ticket=randomUUID()
  this.mark()
 }
 locked(m){
  const s=m.meeting
  return !!s&&!(s.phase==='invite'&&s.b===m)
 }
 canInvite(a,b,now,commit=false){
  if(this.cooldown.get(pairKey(a,b))>now)return false
  const recent=(this.attempts.get(a.uid)||[]).filter(t=>now-t<30000)
  if(recent.length>=4)return false
  if(commit)this.attempts.set(a.uid,[...recent,now])
  return true
 }
 // Chuyển đúng phiên đã ghim sang lời chào một lần. Không tạo phiên thứ hai khi đến nơi.
 invite(s,now){
  const {a,b}=s
  if(!this.sessions.has(s)||s.phase!=='approach'||a.meeting!==s)return
  if(now>=s.until||!this.valid(a,s.from)||!this.valid(b,s.to)||a.uid===b.uid)return this.close(s,lost)
  if(b.meeting)return this.close(s,busy)
  if(between(a,b)>12)return this.close(s,far)
  if(!this.canInvite(a,b,now,true))return this.close(s,wait)
  this.getWorld().stop(a.actor)
  s.phase='invite';s.until=now+15000;b.meeting=s
  this.notify(s)
 }
 command(p,v,now){
  const a=p.m,w=this.getWorld()
  const fail=message=>this.tell(a,'problem',{message,seq:v.seq})
  if(!p.social||p!==a.owner)return
  if(v.op==='scene'){
   if(typeof v.outdoors==='boolean'&&p.outdoors!==v.outdoors){
    this.leave(a)
    p.outdoors=v.outdoors
   }
   return
  }
  if(!this.available(a))return fail(lost)
  const s=a.meeting
  if(v.op==='greet'||v.op==='approach'){
   const b=[...this.members.values()].find(m=>m.actor.id===v.target&&m.ticket===v.ticket)
   if(!this.available(b)||a===b||a.uid===b.uid)return fail(lost)
   if(s?.phase==='invite'&&s.a===b&&s.b===a)return now>=s.until?this.expire(s):fail('Bạn đã nhận lời chào.')
   if(v.autoGreet!==undefined&&typeof v.autoGreet!=='boolean')return fail(lost)
   if(s?.phase==='approach'&&s.b===b){
    if(v.op==='greet'&&between(a,b)<=12)return this.invite(s,now)
    return
   }
   if(b.meeting||s)return fail(busy)
   const near=between(a,b)<=12
   if(!near&&v.op==='greet'&&!v.autoGreet)return fail(far)
   if(near&&v.op==='approach'&&!v.autoGreet)return fail('Đã ở gần. Hãy chọn Xin chào.')
   if(!this.canInvite(a,b,now,near))return fail(wait)
   if(!near){
    if(a.actor.spiritBand?.walking===false)return fail(far)
    if(now-(a.lastApproach||0)<1200)return fail('Hãy chờ một chút.')
    a.lastApproach=now
    const goal=nearby(w,a.actor,b.actor)
    if(!goal||!w.request(a.actor,goal,{meeting:'walk',accept:true})){this.mark();return fail(noSpace)}
    const trip=this.open(a,b,'approach',600000)
    trip.autoGreet=v.autoGreet===true
    trip.aim=[...b.actor.position]
    return
   }
   w.stop(a.actor)
   this.open(a,b,'invite',15000)
   return
  }
  if(!s||s.id!==v.meeting){
   if(v.op==='endChat'||v.op==='cancelMeet')return this.tell(a,'closed',{meeting:typeof v.meeting==='string'?v.meeting:''})
   return fail(v.op==='say'?'Chưa gửi. Cuộc trò chuyện đã kết thúc.':'Cuộc gặp đã kết thúc.')
  }
  if(!this.valid(s.a,s.from)||!this.valid(s.b,s.to))return this.close(s,lost)
  if(now>=s.until)return this.expire(s)
  if(s.phase==='chat'&&(v.op==='say'||v.op==='endChat'))return this.speech.handle(s,a,v,now)
  if(v.op==='cancelMeet'&&s.phase!=='chat'){
   if(s.phase==='invite'&&s.b===a)return this.close(s,'',true)
   return this.close(s,s.phase==='invite'?'Lời chào đã được hủy.':'Đã hủy gặp.')
  }
  if(v.op==='answer'&&s.b===a&&s.phase==='invite'&&typeof v.accept==='boolean'){
   if(!v.accept)return this.close(s,'',true)
   if(between(s.a,s.b)>12)return this.close(s,far)
   w.stop(s.a.actor);w.stop(s.b.actor)
   s.phase='walk';s.id=randomUUID();s.until=now+45000;s.plans=0
   this.notify(s)
   return this.walk(s,now)
  }
  return fail('Thao tác không còn phù hợp.')
 }
 walk(s,now){
  const w=this.getWorld(),a=s.a.actor,b=s.b.actor
  if(!a.trip&&!b.trip&&suitable(w,a,b)){
   face(w,a,b);face(w,b,a)
   s.phase='chat';s.until=Infinity;s.chatStart=now
   this.notify(s)
   return
  }
  if(a.spiritBand?.walking===false||b.spiritBand?.walking===false)return this.close(s)
  if(s.plans>=3||now<s.nextPlan)return
  if((a.trip||b.trip)&&a.wait<25&&b.wait<25)return
  const points=seatPair(w,a,b,s.plans++)
  s.nextPlan=now+1800
  if(!points)return
  const move=(actor,target)=>w.request(actor,target,{meeting:'walk',accept:true})
  if(!move(a,points[0])||!move(b,points[1])){w.stop(a);w.stop(b)}
  this.mark()
 }
 expire(s){
  if(s.phase==='invite')return this.close(s,'',true)
  this.close(s,noSpace)
 }
 step(now){
  if(!this.sweep||this.sweep<=now){
   this.sweep=now+30000
   this.speech.sweep(now)
   for(const [key,t] of this.cooldown)if(t<=now)this.cooldown.delete(key)
   for(const [key,t] of this.attempts)if(t.at(-1)<=now-30000)this.attempts.delete(key)
  }
  if(!this.sessions.size||now<this.nextTick)return
  this.nextTick=now+75
  const w=this.getWorld()
  for(const s of this.sessions){
   const {a,b}=s
   if(!this.valid(a,s.from)||!this.valid(b,s.to)){this.close(s,lost);continue}
   if(now>=s.until){this.expire(s);continue}
   if(s.phase==='walk')this.walk(s,now)
   if(s.phase!=='approach')continue
   if(a.meeting!==s||b.meeting){this.close(s,busy);continue}
   if(s.autoGreet&&between(a,b)<=12){this.invite(s,now);continue}
   if(dist(s.aim,b.actor.position)>2.2&&between(a,b)>3.4){
    if(!s.autoGreet&&s.retries>=2){this.close(s,'Người chơi đã di chuyển.');continue}
    if(now<s.nextAim)continue
    const goal=nearby(w,a.actor,b.actor)
    if(!goal||!w.request(a.actor,goal,{meeting:'walk',accept:true})){this.close(s,noSpace);continue}
    s.retries++;s.nextAim=now+1500;s.aim=[...b.actor.position];this.mark()
   }else if(!a.actor.trip)this.close(s,between(a,b)>12?noSpace:'')
   else if(a.actor.wait>135)this.close(s,noSpace)
  }
 }
}
