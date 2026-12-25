import {createHash,timingSafeEqual} from 'node:crypto'
export const protectedReadPaths=new Set(['/island','/presence','/clock-config','/character-config','/island-timeline'])
export function httpReadAuth(getUser,now=Date.now){
 const verified=new Map(),pending=new Map()
 return async authorization=>{
  const token=typeof authorization==='string'&&authorization.match(/^Bearer ([-\w]+\.[-\w]+\.[-\w]+)$/)?.[1]
  if(!token||token.length>7000)return false
  const hash=createHash('sha256').update(token).digest('hex')
  const cached=verified.get(hash)
  if(cached>now())return true
  verified.delete(hash)
  if(pending.has(hash))return pending.get(hash)
  if(pending.size>=32)return false
  const task=(async()=>{
   try{
    const u=await getUser(token)
    if(!u?.id||u.role!=='authenticated'||u.is_anonymous||String(u.app_metadata?.diary_runtime)==='true')return false
    const expiration=Number(JSON.parse(Buffer.from(token.split('.')[1],'base64url')).exp)*1000
    if(!Number.isFinite(expiration)||expiration<=now())return false
    if(verified.size>=256)verified.delete(verified.keys().next().value)
    verified.set(hash,Math.min(expiration,now()+30000))
    return true
   }catch{return false}
  })()
  pending.set(hash,task)
  try{return await task}finally{pending.delete(hash)}
 }
}


export function internalReadAuth(loadKey,now=Date.now){
 let key,expires=0,pending
 return async value=>{
  if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))return false
  try{
   if(!key||now()>=expires){
    if(!pending)pending=(async()=>{
     try{
      const current=await loadKey()
      if(typeof current!=='string'||!/^[a-f0-9]{64}$/.test(current))throw Error('Internal authentication unavailable')
      key=Buffer.from(current,'hex');expires=now()+60000
     }finally{pending=null}
    })()
    await pending
   }
   return timingSafeEqual(key,Buffer.from(value,'hex'))
  }catch{return false}
 }
}
