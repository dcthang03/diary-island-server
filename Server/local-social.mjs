// SOCIAL-01–12. All positions, recipients and NPC selection come from the room.
import {randomUUID} from 'node:crypto'
import {lifeOwned} from './life-actions.mjs'
export const defaults={enabled:false,pilot:['npc_001'],radius:18,cooldownMs:3500,sessionMs:25000,groupMs:90000,
 walking:true,groups:true,aiEnabled:true,aiCooldownMs:12000,maxMessages:5,windowMs:5000}
const d=(a,b)=>Math.hypot(a.position[0]-b.position[0],a.position[1]-b.position[1])
const strings={
 vi:{greeting:['Chào bạn.','Ồ, chào bạn.','Rất vui gặp bạn.','Chào, khỏe chứ?'],thanks:['Không có gì.','Rất vui được giúp.'],bye:['Hẹn gặp lại.','Chúc bạn một ngày tốt lành.'],walk:['Tôi đang dạo quanh đảo.','Hôm nay tôi đi dạo một chút.'],group:['Chào bạn, hôm nay thế nào?','Biển hôm nay thật yên bình.','Chúc một ngày tốt lành.'],groupReply:['Cảm ơn, bạn cũng vậy.','Ừ, thật dễ chịu.','Hẹn gặp lại ở cảng.']},
 en:{greeting:['Hello there.','Ah, good to see you.','Good day, my friend.','Hello, how are you?'],thanks:['You’re welcome.','Glad I could help.'],bye:['See you later.','Have a good day.'],walk:['I’m taking a little walk.','Just stretching my legs around the island.'],group:['Good day, my friend.','The sea looks peaceful today.','Have a fine day.'],groupReply:['And to you.','A lovely day indeed.','See you by the harbour.']}
}
export function cleanLocal(value){
 if(typeof value!=='string'||!value.isWellFormed())return ''
 const s=value.normalize('NFC').replace(/[\p{C}]/gu,' ').replace(/\s+/g,' ').trim()
 return s.length&&Array.from(s).length<=240&&Buffer.byteLength(s)<=760&&/[^\s\p{M}]/u.test(s)?s:''
}
export function topic(text){
 const s=text.toLowerCase().replace(/[.!?,;:]+$/,'').trim()
 if(/^(hi|hey|hello|hello there|good (morning|afternoon|evening)|xin chào|chào|chào ông|chào bác|chào thuyền trưởng|chào arthur)( arthur)?$/u.test(s))return 'greeting'
 if(/^(thanks|thank you|cảm ơn|cám ơn)( ông| bác| bạn)?$/u.test(s))return 'thanks'
 if(/^(bye|goodbye|see you|see you later|tạm biệt|hẹn gặp lại)$/u.test(s))return 'bye'
 return null
}
export function validLocal(c){
 return c&&typeof c.enabled==='boolean'&&Array.isArray(c.pilot)&&c.pilot.length<=32&&c.pilot.every(x=>typeof x==='string'&&/^[a-z0-9_-]{1,96}$/.test(x))&&
 new Set(c.pilot).size===c.pilot.length&&['walking','groups','aiEnabled'].every(x=>typeof c[x]==='boolean')&&
 [['radius',3,35],['cooldownMs',1500,30000],['sessionMs',5000,120000],['groupMs',30000,600000],['aiCooldownMs',5000,120000],['maxMessages',1,10],['windowMs',5000,30000]].every(([k,a,b])=>Number.isSafeInteger(c[k])&&c[k]>=a&&c[k]<=b)
}
export function eligible(n,c){
 return !!(n?.actor&&n.record&&c.pilot.includes(n.record.id.toLowerCase())&&!n.record.takeover&&n.record.mode!=='MANUAL'&&
 !n.pendingPoint&&!n.saving&&(!n.action||lifeOwned(n))&&n.life?.activityId!=='sleep')
}
export function candidate(rows,m,config,world,prior,offers){
 const list=[...rows.values()].filter(n=>eligible(n,config)&&(!n.users||n===prior)&&offers?.[n.record.id]?.allowed===true&&
 d(n.actor,m.actor)<=config.radius&&world.grid.clear(n.actor.position,m.actor.position)&&
 (n.actor.interiorId??null)===(m.actor.interiorId??null)&&(n.actor.floorId??null)===(m.actor.floorId??null))
 return list.includes(prior)?prior:list.sort((a,b)=>d(a.actor,m.actor)-d(b.actor,m.actor)||a.record.id.localeCompare(b.record.id))[0]
}
export class LocalSocial{
 rates=new Map(); contexts=new Map(); npcNext=new Map(); next=0; groupNext=0; stats={messages:0,templates:0,aiTurns:0,groups:0,blocked:0}
 constructor(deps){Object.assign(this,deps)}
 config(now=Date.now()){
  const r=this.room()
  return r&&now-(r.socialGood??0)<65000&&validLocal(r.socialConfig?.config)&&r.socialConfig.config.enabled&&this.speech.cfg?.enabled&&this.speech.cfg.public?r.socialConfig.config:null
 }
 settings(p){
  const c=this.config()
  const value=c?{enabled:true,aiEnabled:c.aiEnabled}: {enabled:false,aiEnabled:false}
  const key=JSON.stringify(value)
  if(p.localSocial!==key){p.localSocial=key;this.send(p,{type:'localSocialSettings',seat:p.control,...value})}
 }
 tell(p,code,seq){this.send(p,{type:'localSocialStatus',seat:p.control,code,seq})}
 template(n,m,t,language,ctx){
  const values=strings[language][t]
  if(!values)return null
  const old=ctx.used[t]??[]
  const options=values.filter(x=>!old.includes(x))
  if(!options.length)return null
  const result=options[Math.floor(Math.random()*options.length)]
  ctx.used[t]=[...old,result].slice(-values.length)
  return result
 }
 async say(p,b,now){
  const m=p.m,w=this.world(),c=this.config(now)
  const block=code=>{this.stats.blocked++;this.tell(p,code,b.seq)}
  if(!c||!p.speech||!p.social||!p.outdoors||!this.speech.active(m,now)||m.actor.spiritBand?.interactions===false||m.meeting||m.action||
   m.chat&&!m.chat.ambient||Object.keys(b).some(k=>!['op','map','epoch','seat','id','seq','text','language','ai'].includes(k))||
   typeof b.ai!=='boolean'||!['vi','en'].includes(b.language))return block('unavailable')
  const text=cleanLocal(b.text)
  if(!text)return block('invalid')
  const attempts=(this.rates.get(m.uid)||[]).filter(t=>now-t<c.windowMs)
  if(attempts.length>=c.maxMessages)return block('rate')
  this.rates.set(m.uid,[...attempts,now])
  let ctx=this.contexts.get(m)
  if(!ctx||ctx.until<now)ctx={until:now+c.sessionMs,used:{},lastText:null,next:0,aiNext:0,npc:null,speechId:randomUUID()}
  if(ctx.lastText===text&&now-ctx.lastAt<c.cooldownMs)return block('duplicate')
  ctx.lastText=text;ctx.lastAt=now;ctx.until=now+c.sessionMs
  this.contexts.set(m,ctx)
  this.speech.add({m,speechId:ctx.speechId},m.actor,'resident',text,'public',now)
  this.stats.messages++;this.tell(p,'sent',b.seq)
  const n=candidate(this.room().rows,m,c,w,ctx.npc,p.offers)
  if(!n||ctx.next>now||(this.npcNext.get(n.record.id)??0)>now)return
  if(m.chat?.ambient&&m.chat.n!==n)return
  ctx.npc=n;ctx.next=now+c.cooldownMs
  this.npcNext.set(n.record.id,now+c.cooldownMs)
  const category=topic(text)
  const reply=category&&this.template(n,m,category,b.language,ctx)
  if(reply){
   this.speech.add({m,speechId:ctx.speechId},n.actor,'npc',reply,'public',now)
   this.stats.templates++
   if(category==='bye'&&m.chat?.ambient)this.talks.end(m)
   return
  }
  // A wallet-priced offer must use the existing per-turn confirmation UI.
  const offer=p.offers?.[n.record.id]
  if(!category&&b.ai&&c.aiEnabled&&n.record.talk&&['FREE','SPONSORED'].includes(offer?.billing)&&ctx.aiNext<=now){
   ctx.aiNext=now+c.aiCooldownMs
   if(await this.talks.ambient(p,n,text,b.language,c,now))this.stats.aiTurns++
   else this.tell(p,'ai_unavailable',b.seq)
  }
 }
 step(now){
  if(now<this.next)return
  this.next=now+1000
  const c=this.config(now),w=this.world(),room=this.room()
  for(const [m,ctx] of this.contexts)if(!c||ctx.until<=now&&!m.chat?.inflight||!this.speech.active(m,now)||ctx.npc&&d(ctx.npc.actor,m.actor)>c.radius){
   this.contexts.delete(m)
   if(m.chat?.ambient)this.talks.end(m)
  }
  for(const [uid,times] of this.rates)if(times.at(-1)<now-30000)this.rates.delete(uid)
  for(const [id,until] of this.npcNext)if(until<now)this.npcNext.delete(id)
  const people=this.members()
  for(const m of people)if(m.owner)this.settings(m.owner)
  if(!c?.groups||now<this.groupNext||!w)return
  this.groupNext=now+c.groupMs
  const rows=[...room.rows.values()].filter(n=>eligible(n,c)&&!n.users&&!this.npcNext.has(n.record.id))
  for(const a of rows)for(const b of rows){
   if(a===b||d(a.actor,b.actor)>c.radius||!w.grid.clear(a.actor.position,b.actor.position))continue
   const witness=people.find(m=>this.speech.active(m,now)&&d(m.actor,a.actor)<=c.radius&&d(m.actor,b.actor)<=c.radius)
   if(!witness)continue
   const session={m:witness,speechId:randomUUID()},i=Math.floor(Math.random()*strings.vi.group.length)
   this.speech.add(session,a.actor,'npc',strings.vi.group[i],'public',now)
   this.speech.add(session,b.actor,'npc',strings.vi.groupReply[i],'public',now+2500)
   this.npcNext.set(a.record.id,now+c.cooldownMs+2500);this.npcNext.set(b.record.id,now+c.cooldownMs+2500)
   this.stats.groups++;return
  }
 }
}
