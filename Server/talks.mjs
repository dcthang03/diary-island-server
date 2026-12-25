import {lifeOwned,cancelLife} from './life-actions.mjs'
import {whereabouts} from './positions.mjs'
import {randomUUID} from 'node:crypto'
import {nearby,face} from './rendezvous.mjs'

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const fields={start:['offer','target','language','targetInstance','targetVersion'],end:['session'],say:['session','request','text','retry','visibility'],cancel:['session','request']}
const accepted='CONVERSATION_ACTIVE'
// Only safe categories are sent to residents. Keep keys, identifiers, limits and USD inside ICC.
const hints={
 personal_locked:['Quyền dùng AI của bạn đang bị khóa.','Your AI access is locked.'],
 personal_unconfigured:['Bạn chưa được cấp Personal Spirit.','Personal Spirit is not configured.'],
 personal_spirit_exhausted:['Personal Spirit của bạn đã cạn.','Your Personal Spirit is empty.'],
 personal_insufficient:['Personal Spirit còn lại không đủ cho lượt này.','Not enough Personal Spirit for this turn.'],
 reservation_pending:['Spirit đang được giữ cho lượt khác.','Spirit is reserved for another turn.'],
 usage_reconciliation_pending:['Lượt trước đang chờ đối soát.','Previous usage is pending reconciliation.']
}
const errors={
 ...hints,
 "access":"Dịch vụ hội thoại chưa khả dụng cho bạn.",
 "paid_off":"Dịch vụ trả phí chưa khả dụng.",
 "consent_required":"Giá đã thay đổi. Vui lòng xác nhận lại trước khi gửi.",
 "insufficient":"Số dư khả dụng không đủ cho lượt này.",
 "service_limit":"Lượt này vượt mức phí cho phép.",
 "sponsor":"Hạn mức tài trợ đã hết hoặc chưa được cấp.",
 "resident_rate":"Bạn đã đạt giới hạn lượt trò chuyện mỗi phút.",
 "resident_sessions":"Bạn đã đạt giới hạn phiên đồng thời.",
 "resident_tokens":"Bạn đã đạt giới hạn token hôm nay.",
 "resident_budget":"Bạn đã đạt hạn mức chi tiêu hôm nay.",
 "resident_month":"Bạn đã đạt hạn mức chi tiêu tháng này.",
 "busy": "NPC đang bận.",
 "duplicate":"Tin nhắn này đã được xử lý hoặc đang chờ trả lời.",
 "unavailable":"Chúng ta nói chuyện tiếp sau nhé.",
 "cooldown":"Bạn đợi tôi một chút nhé.",
 "cancelled":"Đã hủy phản hồi.",
 // Mã nội bộ chỉ phục vụ điều phối thử lại. Không gửi nguyên nhân hoặc hóa đơn về client.
 ...Object.fromEntries(['provider','timeout','incomplete','provider_rate','quota','npc_rate','connection_rate',
  'npc_daily','connection_daily','pricing','per_call','npc_budget','connection_budget','global_budget','provider_budget',
  'openai_quota','billing','api_key','model','permission','bad_request','parameters','prompt_budget','output_limit',
  'usage','accounting','public_locked','public_unconfigured','npc_daily_token_limit','npc_monthly_token_limit',
  'npc_daily_budget_exceeded','npc_monthly_budget_exceeded'].map(code=>[code,'Chúng ta nói chuyện tiếp sau nhé.']))
}
export class Talks{
 tickets=new Map()
 sessions=new Map()
 constructor(deps){Object.assign(this,deps)}
 async readOffers(token){
  try{
   const offers=await this.access(token)
   if(!offers||typeof offers!=='object'||Array.isArray(offers))return {}
   return Object.fromEntries(Object.entries(offers).map(([id,row])=>{
    if(row?.allowed!==true||!['FREE','SPONSORED','PAID'].includes(row.billing))
     return [id,{allowed:false,error:['paid_off','sponsor'].includes(row?.error)?row.error:'access'}]
    const item={allowed:true,billing:row.billing,session:row.session??null}
    if(item.billing==='PAID'){
     const {method,version,fixed,rates}=row.price??{}
     if(!Number.isSafeInteger(version)||!['METERED','CUSTOM_TOKEN_PRICE','FIXED_REQUEST_PRICE'].includes(method)||
       ![row.paid,row.maximum,row.available??'0'].every(x=>typeof x==='string'&&/^\d+(\.\d{1,8})?$/.test(x)))return [id,{allowed:false,error:'paid_off'}]
     item.price={method,version}
     if(method==='FIXED_REQUEST_PRICE')item.price.fixed=fixed
     if(method==='CUSTOM_TOKEN_PRICE')item.price.rates={input:rates.input,output:rates.output,cached:rates.cached,write30:rates.write30}
     Object.assign(item,{paid:row.paid,maximum:row.maximum,available:row.available??'0'})
    }
    return [id,item]
   }))
  }catch{return {}}
 }
 async refresh(p){
  const {m,token,control}=p,seq=p.offerSeq=(p.offerSeq??0)+1
  const offers=await this.readOffers(token)
  if(seq!==p.offerSeq||p.token!==token||p.control!==control||p.m!==m||m.owner!==p||!this.connected(p,Date.now()))return false
  p.offers=offers;this.mark()
  const s=this.sessions.get(m)
  if(s&&!s.suspended&&(!offers[s.npc]?.allowed||s.phase===accepted&&offers[s.npc].session!==s.id))this.end(m,errors.access)
  return true
 }
 error(s,reason){
  // Chẩn đoán kỹ thuật chỉ có trong ICC, kể cả khi Owner chơi trên đảo.
  const en=/^en(?:-|$)/i.test(s.language||'')
  if(Object.hasOwn(hints,reason))return hints[reason][en?1:0]
  if(['api_key','model','billing','provider_rate','openai_quota','provider','timeout','permission'].includes(reason)){
   const vi=reason==='timeout'?'Phản hồi quá thời gian, đang kiểm tra lượt dùng.':
    reason==='provider_rate'?'Dịch vụ AI đang giới hạn tốc độ.':'Dịch vụ AI bên ngoài tạm thời không khả dụng.'
   return en?'Sorry, the AI service is unavailable. Please talk later.':'Xin lỗi, '+vi
  }
  if(['access','insufficient','consent_required','cooldown','duplicate','busy','cancelled'].includes(reason))return errors[reason]
  return /^en(?:-|$)/i.test(s.language||'')?"I'm sorry, I can't chat right now. Let's talk later.":
   'Xin lỗi, lúc này tôi chưa thể tiếp tục trò chuyện. Chúng ta nói chuyện tiếp sau nhé.'
 }
 private(s,event,extra={}){
  if(s.ambient){
   if(event==='failure'&&s.p.m===s.m&&s.m.owner===s.p&&s.p.control===s.seat)this.send(s.p,{type:'localSocialStatus',seat:s.seat,code:'ai_unavailable'})
   return
  }
  const {p,m}=s
  if(p.m===m&&m.owner===p&&p.control===s.seat&&this.connected(p,Date.now()))
   this.send(p,{type:'npcTalk',event,session:s.id,seat:s.seat,target:s.n.actor.id,...extra})
 }
 state(s,phase,extra={}){
  s.phase=phase
  this.private(s,'state',{phase,...extra})
  this.mark()
 }
 near(s){
  const a=s.m.actor.position,b=s.n.actor.position
  return dist(a,b)<=s.settings.distance&&this.world().grid.clear(a,b)
 }
 valid(s){
  const {p,m,n}=s
  return this.sessions.get(m)===s&&this.connected(p,Date.now())&&p.m===m&&m.owner===p&&p.control===s.seat&&
   p.outdoors&&this.human(m)&&!m.meeting&&m.instanceId===s.instance&&this.room().rows.get(s.npc)===n&&
   n.record.version===s.version&&!!n.record.talk&&!n.record.takeover&&p.offers?.[s.npc]?.allowed===true&&
   p.map===this.world().map.version
 }
 // Vé chỉ luân chuyển giữa hai backend. Mỗi yêu cầu phải quay về đúng mô phỏng còn hiệu lực.
 async claim(req,end){
  if(req.method!=='POST'||req.headers.origin||!req.headers['content-type']?.startsWith('application/json'))return end(403)
  try{
   let raw=''
   for await(const part of req){raw+=part;if(raw.length>240)return end(413)}
   const {ticket,user}=JSON.parse(raw),entry=this.tickets.get(ticket)
   if(!entry||Date.now()>entry.until)return end(403)
   if(entry.task.op==='position'){
    if(!entry.user||entry.user!==user||!entry.valid())return end(403)
    this.tickets.delete(ticket)
    return end(200,entry.task)
   }
   if(entry.s.m.uid!==user)return end(403)
   this.tickets.delete(ticket)
   const {s,task}=entry
   if(task.op!=='close'&&(!this.valid(s)||!this.near(s)||task.op==='say'&&s.inflight?.request!==task.request))return end(403)
   // The existing NPC ticket already forwards place alongside CLOCK-02 realWorld.
   // Attach the scene at claim time, never from a client message or civil hour.
   if(task.place&&(task.op==='open'||task.op==='say')){
    const {phase,cycleNumber}=this.light?.()??{}
    const place={...task.place}
    delete place.cycleNumber
    delete place.islandLight
    delete place.scenery
    if(phase==='DAY'||phase==='NIGHT'){
     place.islandLight=phase
     place.scenery=phase==='DAY'?'Trên đảo đang sáng':'Trên đảo đang tối'
     if(Number.isSafeInteger(cycleNumber)&&cycleNumber>0)place.cycleNumber=cycleNumber
    }
    place.timeContext='Ngày, thứ, giờ, lễ và tuổi theo ngày dùng realWorld GMT+7. Sáng tối theo islandLight, chu kỳ theo cycleNumber khi được hỏi. Thiếu dữ liệu thì không suy đoán từ islandTime.'
    return end(200,{...task,place})
   }
   return end(200,task)
  }catch{return end(403)}
 }
 async edge(s,op,extra={},abort){
  const ticket=randomUUID()
  // Receipts come only from a timer in this room, never from a resident payload.
  const task={op,session:s.id,npc:s.npc,version:s.version,instance:s.instance,language:s.language,
   ...(s.delivered?{delivered:s.delivered}:{}),...extra}
  this.tickets.set(ticket,{s,task,until:Date.now()+16000})
  try{
   const timeout=AbortSignal.timeout(op==='close'?19000:55000)
   const response=await fetch(this.project.url+'/functions/v1/npc-ai',{method:'POST',redirect:'error',
    headers:{apikey:this.project.publishableKey,Authorization:'Bearer '+(s.p.token||s.token),'Content-Type':'application/json'},
    body:JSON.stringify({ticket}),signal:abort?AbortSignal.any([timeout,abort.signal]):timeout})
   if(!response.ok){
    const e=await response.json().catch(()=>({}))
    throw Error(Object.hasOwn(errors,e.error)?e.error:'unavailable')
   }
   if(op!=='say')return await response.json()
   const turn=s.inflight
   // A successful edge admission is the earliest public display boundary.
   if(!s.ambient&&!extra.retry&&this.valid(s)&&this.near(s)&&!abort.signal.aborted)
    this.speech?.add(s,s.m.actor,'resident',extra.text,'public')
   let pending=''
   for await(const chunk of response.body.pipeThrough(new TextDecoderStream())){
    pending+=chunk
    const rows=pending.split('\n');pending=rows.pop()
    for(const line of rows){
     if((!s.suspended&&!this.valid(s))||!this.near(s)||abort.signal.aborted)throw Error('cancelled')
     const event=JSON.parse(line)
     if(event.error)throw Error(Object.hasOwn(errors,event.error)?event.error:'provider')
     if(event.done)return
     if(typeof event.delta!=='string')throw Error('provider')
     if(!turn.started){turn.started=true;if(!s.ambient){this.actions.clear(s.m);this.animate(s.m,'listen');if(s.n.action?.animationKey==='listen')this.actions.clear(s.n);this.animate(s.n)}}
     turn.answer+=event.delta
     this.private(s,'delta',{request:extra.request,delta:event.delta})
    }
   }
   throw Error('provider')
  }finally{this.tickets.delete(ticket)}
 }
 animate(m,key='talk'){
  const row=[...m.actionRows.values()].find(r=>r.animationKey===key)
  if(row&&!m.action)this.actions.start(m,row,Date.now())
 }
 async accept(s){
  const {m,n}=s,w=this.world()
  this.state(s,'CONVERSATION_REQUEST')
  if(!s.ambient){this.actions.clear(n);this.actions.clear(m);face(w,m.actor,n.actor);face(w,n.actor,m.actor)}
  s.opening=this.edge(s,'open',{place:whereabouts(w,n.actor)})
  try{
   const result=await s.opening
   if(!this.sessions.has(m)||this.sessions.get(m)!==s)return
   if((!s.suspended&&!this.valid(s))||!this.near(s))return this.end(m)
   if(typeof result.greeting!=='string')throw Error('unavailable')
   this.state(s,'CONVERSATION_ACCEPTED')
   s.last=Date.now()
   if(s.ambient)s.nextAccess=s.last+5000
   s.history=[]
   // Release the input before any static greeting. Older Edge builds can still return a committed opening.
   const legacy=!s.ambient&&!Object.hasOwn(result,'delay')&&result.greeting
   if(legacy)s.history.push({text:legacy,side:'npc'})
   this.state(s,accepted,{greeting:legacy||''})
   if(!s.ambient&&!legacy)this.scheduleGreeting(s,result)
   else if(legacy)this.speech?.add(s,n.actor,'npc',legacy,'public')
   if(!s.suspended&&!s.ambient)void this.refresh(s.p)
  }catch(e){if(this.sessions.get(m)===s)this.end(m,this.error(s,e.message))}
 }
 scheduleGreeting(s,{greeting,greetingId,delay}){
  if(!greeting||!uuid.test(greetingId)||!Number.isInteger(delay)||delay<0||delay>30000||
     s.greetingTimer||s.delivered||s.suspended||s.history.length)return
  s.greetingTimer=setTimeout(()=>{
   s.greetingTimer=null
   if(s.suspended||s.phase!==accepted||s.history.length||s.inflight||s.delivered||!this.valid(s)||!this.near(s))return
   s.delivered=greetingId
   s.history.push({text:greeting,side:'npc'})
   this.private(s,'greeting',{greeting})
   this.speech?.add(s,s.n.actor,'npc',greeting,'public')
  },delay)
 }
 cancelGreeting(s){
  clearTimeout(s.greetingTimer);s.greetingTimer=null
 }
 async say(s,b){
  this.cancelGreeting(s)
  const turn={request:b.request,answer:'',abort:new AbortController()}
  if(!b.retry)s.history.push({side:'me',text:b.text})
  s.history=s.history.slice(-20)
  s.inflight=turn;s.last=Date.now()
  if(!s.ambient){this.actions.clear(s.n);this.animate(s.m);this.animate(s.n,'listen')}
  const spiritAt=Date.now()
  this.private(s,'thinking',{request:b.request})
  try{
   await this.edge(s,'say',{place:whereabouts(this.world(),s.n.actor),request:b.request,text:b.text,retry:b.retry},turn.abort)
   s.history.push({side:'npc',text:turn.answer})
   if(!s.suspended&&this.valid(s)&&this.near(s)&&!turn.abort.signal.aborted)
    this.speech?.add(s,s.n.actor,'npc',turn.answer,'public')
   this.spirit?.effect(s.m,'npc',b.request,(Date.now()-spiritAt)/1000)
   this.private(s,'done',{request:b.request})
  }catch(e){
   const cancelled=turn.abort.signal.aborted
   const retryable=!cancelled&&!b.retry&&e.message==='provider_rate'
   if(retryable)s.retry={id:b.request,text:b.text,publicOnly:true}
   this.private(s,'failure',{request:b.request,retryable,pause:!cancelled&&!['access','consent_required','insufficient','cooldown','duplicate','busy','cancelled'].includes(e.message),message:cancelled?'Đã hủy phản hồi.':this.error(s,e.message)})
   if(['access','paid_off'].includes(e.message))this.end(s.m,this.error(s,e.message))
  }finally{
   if(this.sessions.get(s.m)===s&&!s.ambient){
    this.actions.clear(s.m)
    if(s.n.action&&s.n.users===1)this.actions.clear(s.n)
   }
   s.inflight=null;s.last=Date.now()
   if(!s.suspended&&s.p.offers?.[s.npc]?.billing==='PAID')void this.refresh(s.p)
  }
 }
 async ambient(p,n,text,language,config,now){
  const m=p.m
  const valid=()=>this.connected(p,Date.now())&&m.owner===p&&this.human(m)&&p.outdoors&&!m.meeting&&!m.action&&!m.departing&&
   this.room().rows.get(n.record.id)===n&&n.record.talk&&!n.record.takeover&&['FREE','SPONSORED'].includes(p.offers?.[n.record.id]?.billing)&&
   Math.hypot(...m.actor.position.map((x,i)=>x-n.actor.position[i]))<=Math.min(config.radius,n.record.talk.distance)&&this.world().grid.clear(m.actor.position,n.actor.position)
  if(!valid())return false
  let s=this.sessions.get(m)
  if(s&&(!s.ambient||s.n!==n||s.phase!==accepted||s.inflight||!this.valid(s)))return false
  if(!s){
   if(!await this.refresh(p)||!valid()||this.sessions.has(m)||n.users||n.action&&!lifeOwned(n)||n.pendingPoint)return false
   s={id:randomUUID(),m,n,p,instance:m.instanceId,version:n.record.version,seat:p.control,token:p.token,npc:n.record.id,
    settings:{...n.record.talk,distance:Math.min(config.radius,n.record.talk.distance),timeout:Math.min(n.record.talk.timeout,config.sessionMs/1000)},
    last:now,seen:new Set(),language,ambient:true,walking:config.walking}
   if(lifeOwned(n)||n.lifeSequence)cancelLife(n,this.actions)
   n.users=(n.users||0)+1;n.beforeTalk=n.actor.direction
   this.world().stop(n.actor)
   m.chat=s;this.sessions.set(m,s)
   await this.accept(s)
   if(this.sessions.get(m)===s&&!await this.refresh(p))this.end(m)
  }
  if(!this.valid(s)||!this.near(s)||s.phase!==accepted||s.inflight||!valid()){if(this.sessions.get(m)===s&&!s.inflight)this.end(m);return false}
  const request=randomUUID()
  s.seen.add(request);void this.say(s,{request,text,retry:0})
  return true
 }
 async command(p,b){
  const m=p.m,s=this.sessions.get(m),now=Date.now()
  const fail=message=>this.send(p,{type:'npcTalk',event:'problem',seat:p.control,message})
  if(typeof b.task!=='string'||!this.connected(p,now)||m.owner!==p||!this.human(m)||!p.outdoors||!Object.hasOwn(fields,b.task)||
    Object.keys(b).some(k=>!['op','map','epoch','seat','id','seq','task',...fields[b.task]].includes(k)))return fail('Không có quyền hội thoại.')
  if(b.task==='start'){
   if(s&&s.n.actor.id===b.target&&this.valid(s))return this.resume(p)
   if(s||m.meeting||m.action||now-(m.lastTalk||0)<1200)return fail('Hãy kết thúc tương tác hiện tại.')
   m.lastTalk=now
   const n=[...this.room().rows.values()].find(x=>x.actor.id===b.target)
   if(!n?.record.talk||n.record.takeover)return fail(errors.unavailable)
   // Recheck before reserving a physical slot. SQL checks again when the character arrives.
   if(!await this.refresh(p))return fail(errors.access)
   const offer=p.offers[n.record.id]
   if(!offer?.allowed)return fail(errors[offer?.error]||errors.access)
   if(offer.billing==='PAID'&&(b.offer!==offer.price.version||!/[1-9]/.test(offer.available)))
    return fail(b.offer!==offer.price.version?errors.consent_required:errors.insufficient)
   if(m.departing||this.sessions.has(m)||m.meeting||m.action||!p.outdoors||!this.human(m)||p.map!==this.world()?.map.version||
      this.room()?.rows.get(n.record.id)!==n||
      !n.record.talk||n.record.takeover)return fail(errors.unavailable)
   if((b.targetInstance!==undefined||b.targetVersion!==undefined)&&
      (b.targetInstance!==n.instanceId||b.targetVersion!==n.record.version))return fail(errors.unavailable)
   if(n.pendingPoint&&!n.positionError||n.users>=n.record.talk.max||n.action&&!lifeOwned(n)&&!n.users)return fail(errors.busy)
   const chat={id:randomUUID(),m,n,p,instance:m.instanceId,version:n.record.version,seat:p.control,token:p.token,
    npc:n.record.id,settings:n.record.talk,last:now,seen:new Set(),
    language:typeof b.language==='string'&&/^[a-zA-Z-]{2,24}$/.test(b.language)?b.language:'vi'}
   const w=this.world()
   if(!this.near(chat)){
    const goal=nearby(w,m.actor,n.actor,chat.settings.distance)
    if(!goal||!w.request(m.actor,goal,{meeting:'walk',accept:true}))return fail('Không có đường đến gần NPC.')
   }else w.stop(m.actor)
   if(lifeOwned(n)||n.lifeSequence)cancelLife(n,this.actions)
   if(!n.users)n.beforeTalk=n.actor.direction
   n.users=(n.users||0)+1
   w.stop(n.actor)
   m.chat=chat
   this.sessions.set(m,chat)
   this.state(chat,'APPROACHING')
   return
  }
  if(!s||s.id!==b.session||!this.valid(s))return fail('Phiên đã kết thúc.')
  if(b.task==='end')return this.end(m)
  if(s.phase!==accepted||!this.near(s))return this.end(m,'Ngoài phạm vi trò chuyện.')
  if(b.task==='cancel'){
   if(s.inflight&&s.inflight.request===b.request)s.inflight.abort.abort()
   return
  }
  // A stale client can still show a private composer. Never publish that draft
  // or retry a pre-cutover request. Only a new turn can create a world event.
  if((Object.hasOwn(b,'visibility')&&b.visibility!=='public')||(b.retry===1&&!s.retry?.publicOnly))
   return fail(s.language==='en'?'Please update the game. Message not sent.':'Hãy cập nhật game. Tin nhắn chưa được gửi.')
  if(s.inflight||typeof b.request!=='string'||!uuid.test(b.request)||typeof b.text!=='string'||!b.text.trim()||b.text.length>1200||
     ![0,1].includes(b.retry)||(b.retry===1?(s.retry?.id!==b.request||s.retry?.text!==b.text):s.seen.has(b.request)))
   return fail('Tin nhắn trùng hoặc không hợp lệ.')
  // Giữ cửa sổ chống lặp cục bộ. SQL vẫn kiểm tra toàn bộ ID của phiên.
  if(s.seen.size>=300)s.seen.delete(s.seen.values().next().value)
  s.seen.add(b.request);s.retry=null
  void this.say(s,b)
 }
 end(m,message='',committed=false){
  const s=this.sessions.get(m)
  if(!s)return
  const {n}=s
  if(s.phase==='APPROACHING')this.world().stop(m.actor)
  this.cancelGreeting(s)
  this.state(s,'CONVERSATION_ENDING',{message})
  this.speech?.end(s)
  this.sessions.delete(m);m.chat=null
  s.inflight?.abort.abort()
  n.users=Math.max(0,n.users-1)
  if(!n.users){
   this.actions.clear(n)
   if(Number.isInteger(n.beforeTalk))n.actor.direction=n.beforeTalk
   this.room().positions?.flush(n)
  }
  if(!s.ambient)this.actions.clear(m)
  this.state(s,'IDLE')
  if(s.opening&&!committed)void s.opening.then(()=>this.edge(s,'close',s.suspended||m.departing?{departure:true}:{})).catch(()=>{})
 }
 suspend(m){
  const s=this.sessions.get(m)
  if(s){this.cancelGreeting(s);s.suspended=Date.now()+15000}
 }
 resume(p){
  const m=p.m,s=this.sessions.get(m)
  if(!s||p!==m.owner||p.uid!==m.uid||m.instanceId!==s.instance||!this.connected(p,Date.now()))return
  if(s.suspended){
   if(s.suspended<Date.now())return this.end(m)
   s.p=p;s.token=p.token;s.seat=p.control;delete s.suspended
  }
  if(!this.valid(s)||s.phase===accepted&&p.offers[s.npc].session!==s.id)return this.end(m,errors.access)
  if(s.ambient)return
  this.private(s,'restore',{phase:s.phase,history:s.history??[],
   pending:s.inflight?{request:s.inflight.request,answer:s.inflight.answer}:null})
 }
 step(now){
  for(const [m,s] of this.sessions){
   if(m.departing||s.suspended&&now<s.suspended)continue
   if(!this.valid(s)){this.end(m,'Phiên điều khiển đã thay đổi.');continue}
   if((!s.ambient||s.phase===accepted)&&(!s.nextAccess||s.nextAccess<=now)){
    s.nextAccess=now+5000
    if(!s.checkingAccess)s.checkingAccess=this.refresh(s.p).finally(()=>{s.checkingAccess=null})
   }
   if(s.phase==='APPROACHING'){
    if(now-s.last>600000){this.end(m,'Không thể tới gần NPC.');continue}
    if(!m.actor.trip){
     if(!this.near(s))this.end(m,'Chưa đến được vị trí hội thoại.')
     else void this.accept(s)
    }
   }else if(!this.near(s)||!s.inflight&&now-s.last>s.settings.timeout*1000)this.end(m,'Hội thoại đã kết thúc.')
  }
 }
}
