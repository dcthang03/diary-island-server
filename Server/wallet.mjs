// The room is the only authority for the participants of an active chat.
// The database independently authenticates the JWT, membership and room header.
const key=process.env.ISLAND_CHAT_KEY
export const chatPayments=/^[a-f0-9]{64}$/.test(key??'')
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
export async function transfer(room,p,v,project,island){
 const a=p.m,s=a.meeting,seat=p.control
 const reply=status=>{
  if(a.owner===p&&p.control===seat&&room.connected(p,Date.now()))
   room.tell(a,'payment',{request:v.request,status})
 }
 if(!chatPayments||typeof v.request!=='string'||!uuid.test(v.request)||
    typeof v.amount!=='string'||!/^\d{1,16}\.\d{8}$/.test(v.amount)||
    !s||s.phase!=='chat'||s.id!==v.meeting||!room.sessions.has(s)||Date.now()>=s.until||
    ![s.a,s.b].includes(a)||s.a.meeting!==s||s.b.meeting!==s||s.a.uid===s.b.uid||
    !room.valid(s.a,s.from)||!room.valid(s.b,s.to))return reply('chat_closed')
 const b=a===s.a?s.b:s.a
 if(BigInt(v.amount.replace('.',''))<1000000n)return reply('invalid_amount')
 if(a.payment)return reply('unknown')
 a.payment=v.request
 try{
  const response=await fetch(project.url+'/rest/v1/rpc/wallet_send',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(9500),
   headers:{'Content-Type':'application/json',apikey:project.publishableKey,
    Authorization:'Bearer '+p.token,'x-island-chat':key},
   body:JSON.stringify({p_island:island,p_member:a.id,p_channel:'chat',p_target:s.id,
    p_peer:b.id,p_request:v.request,p_amount:v.amount})
  })
  if(!response.ok)return reply('unknown')
  const result=await response.json()
  if(!['sent','invalid_recipient','insufficient','wallet_locked','limit_exceeded','chat_closed'].includes(result.status))return reply('unknown')
  reply(result.status)
  if(result.status==='sent'&&!result.repeat&&b.meeting===s&&room.valid(b,b===s.b?s.to:s.from))
   room.tell(b,'credit',{meeting:s.id,amount:v.amount})
 }catch{reply('unknown')}
 finally{a.payment=null}
}
