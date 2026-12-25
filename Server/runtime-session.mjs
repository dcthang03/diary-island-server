// AUTH-API-01B. The dedicated account is not a resident and cannot control a character.
export function runtimeSession(auth, credentials, onVerified=()=>{}) {
 let pending, logged=false
 const valid=session=>!!session?.access_token && session.user?.app_metadata?.diary_runtime===true
 return function ensureRuntime(){
  if(pending)return pending
  pending=(async()=>{
   if(!credentials?.email||!credentials?.password)throw Error('Runtime authentication is required')
   const current=await auth.getSession()
   let session=current.data?.session
   if(current.error||!session){
    const signed=await auth.signInWithPassword(credentials)
    if(signed.error)throw Error('Runtime authentication failed')
    session=signed.data?.session
   }
   if(!valid(session))throw Error('Invalid runtime account')
   if(!logged){logged=true;onVerified()}
  })().finally(()=>{pending=null})
  return pending
 }
}
