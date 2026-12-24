import {whereabouts} from './positions.mjs'
import {randomUUID} from 'node:crypto'
import {nearby,face} from './rendezvous.mjs'

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const fields={start:['offer','target','language','targetInstance','targetVersion'],end:['session'],say:['session','request','text','retry'],cancel:['session','request']}
const accepted='CONVERSATION_ACTIVE'
const errors={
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
 "quota": "Hạn mức hội thoại cũ đã hết.",
 "duplicate": "Tin nhắn này đã được xử lý hoặc đang chờ trả lời.",
 "unavailable": "NPC chưa được cấu hình hoặc phiên không còn hợp lệ.",
 "provider": "Chưa nhận đủ phản hồi từ OpenAI.",
 "cooldown": "NPC đang nghỉ giữa hai lượt. Vui lòng chờ rồi gửi lại.",
 "npc_rate": "Đã đạt giới hạn request/phút của NPC.",
 "connection_rate": "Đã đạt giới hạn request/phút của kết nối ICC.",
 "resident_daily": "Bạn đã đạt giới hạn lượt trò chuyện hôm nay.",
 "npc_daily": "NPC đã đạt giới hạn request/ngày.",
 "connection_daily": "Kết nối ICC đã đạt giới hạn request/ngày.",
 "pricing": "Model chưa có đơn giá hợp lệ hoặc đang tắt trong ICC.",
 "per_call": "Dự phòng vượt trần chi phí mỗi lượt của kết nối ICC.",
 "npc_budget": "Ngân sách ICC của NPC không đủ cho lượt mới.",
 "connection_budget": "Ngân sách kết nối ICC không đủ cho lượt mới.",
 "openai_quota": "OpenAI báo hết quota của dự án hoặc tài khoản.",
 "billing": "OpenAI từ chối vì tín dụng hoặc thiết lập thanh toán.",
 "api_key": "OpenAI từ chối API Key.",
 "model": "Không tìm thấy hoặc không được phép dùng Model ID trên OpenAI.",
 "provider_rate": "OpenAI đang giới hạn tốc độ yêu cầu.",
 "permission": "OpenAI từ chối quyền truy cập của dự án.",
 "bad_request": "OpenAI từ chối tham số yêu cầu.",
 "prompt_budget": "Prompt và ngữ cảnh vượt ngân sách token của model. ICC đã dừng trước khi gọi AI.",
 "incomplete": "Phản hồi OpenAI chưa hoàn tất.",
 "output_limit": "Phản hồi chạm giới hạn token đầu ra.",
 "timeout": "Hết thời gian chờ OpenAI.",
 "usage": "OpenAI chưa trả đủ dữ liệu token để tính phí.",
 "cancelled": "Đã hủy phản hồi.",
 "accounting": "Không thể ghi nhận usage của phản hồi."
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
  if(s.m.role!=='owner'&&!['access','insufficient','consent_required','cooldown','duplicate','busy','sponsor','paid_off','service_limit','timeout','cancelled'].includes(reason)&&!reason?.startsWith('resident_'))
   return 'Dịch vụ hội thoại tạm thời không khả dụng. Vui lòng thử lại sau.'
  return errors[reason]||errors.unavailable
 }
 private(s,event,extra={}){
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
  const task={op,session:s.id,npc:s.npc,version:s.version,instance:s.instance,language:s.language,...extra}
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
     if(!turn.started){turn.started=true;this.actions.clear(s.m);this.animate(s.n)}
     turn.answer+=event.delta
     this.private(s,'delta',{request:extra.request,delta:event.delta})
    }
   }
   throw Error('provider')
  }finally{this.tickets.delete(ticket)}
 }
 animate(m){
  const row=[...m.actionRows.values()].find(r=>r.animationKey==='talk')
  if(row&&!m.action)this.actions.start(m,row,Date.now())
 }
 async accept(s){
  const {m,n}=s,w=this.world()
  this.state(s,'CONVERSATION_REQUEST')
  this.actions.clear(n);this.actions.clear(m)
  face(w,m.actor,n.actor);face(w,n.actor,m.actor)
  s.opening=this.edge(s,'open',{place:whereabouts(w,n.actor)})
  try{
   const result=await s.opening
   if(!this.sessions.has(m)||this.sessions.get(m)!==s)return
   if((!s.suspended&&!this.valid(s))||!this.near(s))return this.end(m)
   if(typeof result.greeting!=='string')throw Error('unavailable')
   this.state(s,'CONVERSATION_ACCEPTED')
   this.animate(n)
   s.last=Date.now()
   s.history=[{text:result.greeting,side:'npc'}]
   this.state(s,accepted,{greeting:result.greeting})
   if(!s.suspended)void this.refresh(s.p)
  }catch(e){if(this.sessions.get(m)===s)this.end(m,this.error(s,e.message))}
 }
 async say(s,b){
  const turn={request:b.request,answer:'',abort:new AbortController()}
  if(!b.retry)s.history.push({side:'me',text:b.text})
  s.history=s.history.slice(-20)
  s.inflight=turn;s.last=Date.now()
  this.actions.clear(s.n);this.animate(s.m)
  this.private(s,'thinking',{request:b.request})
  try{
   await this.edge(s,'say',{place:whereabouts(this.world(),s.n.actor),request:b.request,text:b.text,retry:b.retry},turn.abort)
   s.history.push({side:'npc',text:turn.answer})
   this.private(s,'done',{request:b.request})
  }catch(e){
   const cancelled=turn.abort.signal.aborted
   const retryable=!cancelled&&!b.retry&&['provider','provider_rate','timeout','incomplete'].includes(e.message)
   if(retryable)s.retry={id:b.request,text:b.text}
   this.private(s,'failure',{request:b.request,retryable,message:cancelled?'Đã hủy phản hồi.':this.error(s,e.message)})
   if(['access','paid_off'].includes(e.message))this.end(s.m,this.error(s,e.message))
  }finally{
   if(this.sessions.get(s.m)===s){
    this.actions.clear(s.m)
    if(s.n.action&&s.n.users===1)this.actions.clear(s.n)
   }
   s.inflight=null;s.last=Date.now()
   if(!s.suspended&&s.p.offers?.[s.npc]?.billing==='PAID')void this.refresh(s.p)
  }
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
   if(this.sessions.has(m)||m.meeting||m.action||!p.outdoors||!this.human(m)||p.map!==this.world()?.map.version||
      this.room()?.rows.get(n.record.id)!==n||
      !n.record.talk||n.record.takeover)return fail(errors.unavailable)
   if((b.targetInstance!==undefined||b.targetVersion!==undefined)&&
      (b.targetInstance!==n.instanceId||b.targetVersion!==n.record.version))return fail(errors.unavailable)
   if(n.pendingPoint&&!n.positionError||n.users>=n.record.talk.max||n.action&&!n.users)return fail(errors.busy)
   const chat={id:randomUUID(),m,n,p,instance:m.instanceId,version:n.record.version,seat:p.control,token:p.token,
    npc:n.record.id,settings:n.record.talk,last:now,seen:new Set(),
    language:typeof b.language==='string'&&/^[a-zA-Z-]{2,24}$/.test(b.language)?b.language:'vi'}
   const w=this.world()
   if(!this.near(chat)){
    const goal=nearby(w,m.actor,n.actor,chat.settings.distance)
    if(!goal||!w.request(m.actor,goal,{meeting:'walk',accept:true}))return fail('Không có đường đến gần NPC.')
   }else w.stop(m.actor)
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
  if(s.inflight||typeof b.request!=='string'||!uuid.test(b.request)||typeof b.text!=='string'||!b.text.trim()||b.text.length>1200||
     ![0,1].includes(b.retry)||(b.retry===1?(s.retry?.id!==b.request||s.retry?.text!==b.text):s.seen.has(b.request)))
   return fail('Tin nhắn trùng hoặc không hợp lệ.')
  // Giữ cửa sổ chống lặp cục bộ. SQL vẫn kiểm tra toàn bộ ID của phiên.
  if(s.seen.size>=300)s.seen.delete(s.seen.values().next().value)
  s.seen.add(b.request);s.retry=null
  void this.say(s,b)
 }
 end(m,message=''){
  const s=this.sessions.get(m)
  if(!s)return
  const {n}=s
  if(s.phase==='APPROACHING')this.world().stop(m.actor)
  this.state(s,'CONVERSATION_ENDING',{message})
  this.sessions.delete(m);m.chat=null
  s.inflight?.abort.abort()
  n.users=Math.max(0,n.users-1)
  if(!n.users){
   this.actions.clear(n)
   if(Number.isInteger(n.beforeTalk))n.actor.direction=n.beforeTalk
   this.room().positions?.flush(n)
  }
  this.actions.clear(m)
  this.state(s,'IDLE')
  if(s.opening)void s.opening.then(()=>this.edge(s,'close')).catch(()=>{})
 }
 suspend(m){
  const s=this.sessions.get(m)
  if(s)s.suspended=Date.now()+15000
 }
 resume(p){
  const m=p.m,s=this.sessions.get(m)
  if(!s||p!==m.owner||p.uid!==m.uid||m.instanceId!==s.instance||!this.connected(p,Date.now()))return
  if(s.suspended){
   if(s.suspended<Date.now())return this.end(m)
   s.p=p;s.token=p.token;s.seat=p.control;delete s.suspended
  }
  if(!this.valid(s)||s.phase===accepted&&p.offers[s.npc].session!==s.id)return this.end(m,errors.access)
  this.private(s,'restore',{phase:s.phase,history:s.history??[],
   pending:s.inflight?{request:s.inflight.request,answer:s.inflight.answer}:null})
 }
 step(now){
  for(const [m,s] of this.sessions){
   if(s.suspended&&now<s.suspended)continue
   if(!this.valid(s)){this.end(m,'Phiên điều khiển đã thay đổi.');continue}
   if(!s.nextAccess||s.nextAccess<=now){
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
