import {createClient} from '@supabase/supabase-js'
import {runtime} from './runtime.mjs'
import {prepare} from '../Shared/world.mjs'
export const config=runtime(process.env)
const {project:cloud,allowedUsers}=config
const allowed=new Set(['POST /rest/v1/rpc/npc_runtime','POST /rest/v1/rpc/npc_command_guard','POST /rest/v1/rpc/car_owner_choice','POST /rest/v1/rpc/icc_runtime','POST /rest/v1/rpc/community_read','GET /auth/v1/user','GET /rest/v1/islands','GET /rest/v1/houses','GET /rest/v1/house_models','GET /rest/v1/island_members','POST /rest/v1/rpc/my_residence','POST /rest/v1/rpc/car_my_instance'])
export function permitted(u,method){return u.origin===cloud.url&&allowed.has(method+' '+u.pathname)}
function client(jwt){
 return createClient(cloud.url,cloud.publishableKey,{
  auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},
  realtime:{transport:globalThis.WebSocket},db:{retry:false},global:{headers:jwt?{Authorization:'Bearer '+jwt}:{},fetch:(url,opt={})=>{
   if(!permitted(new URL(url),opt.method||'GET'))throw Error('read-only')
   return fetch(url,{...opt,signal:AbortSignal.timeout(8500),redirect:'error'})
  }}
 })
}
const db=client()
export class Denied extends Error{}
async function read(query,code){
 const {data,error,status}=await query
 if(error){
  if(status===401)throw new Denied('expired')
  if(status===403||error.code==='42501'||error.code==='PGRST202')throw new Denied('permission')
  throw Error(code||'read')
 }
 return data
}
export let island
async function islandInfo(api){
 const row=await read(api.from('islands').select('id,map_key,map_version,world_config').eq('slug','diary-island').eq('status','active').eq('visibility','public').maybeSingle(),'island')
 const c=row?.world_config
 if(!row?.id||row.map_key!=='wilderness'||row.map_version!==13||c?.wild_seed!==wildSeed||c.unit!=='m'||c.rotation_step!==22.5||c.rotation_zero!=='N'||c.clockwise!==true||c.origin!=='parcel.center'||island&&island!==row.id)throw new Denied('island')
 return row
}
export async function load(){
 const info=await islandInfo(db),rows=[],catalog=new Map()
 for(;;){
  const batch=await read(db.from('houses').select('id,island_id,house_model_id,house_number,house_name,position_x,position_y,rotation_index,metadata,is_demo,version,created_at').eq('island_id',info.id).eq('visibility','public').eq('status','completed').order('id').range(rows.length,rows.length+249),'houses')
  rows.push(...batch)
  if(batch.length<250)break
 }
 const ids=[...new Set(rows.map(r=>r.house_model_id))]
 for(let i=0;i<ids.length;i+=40)for(const m of await read(db.from('house_models').select('id,model_code,name,asset_key,rotation_count,category,version').eq('is_active',true).in('id',ids.slice(i,i+40)),'models')){
  const model=models[m.model_code]
  if(!Object.hasOwn(models,m.model_code)||model.size!==m.category||model.modelId!==m.asset_key||m.rotation_count!==16)throw Error('catalog')
  catalog.set(m.id,m)
 }
 for(const h of rows){
  if(h.island_id!==info.id||!catalog.has(h.house_model_id)||!Number.isSafeInteger(h.house_number)||h.house_number<1||!Number.isInteger(h.rotation_index)||h.rotation_index<0||h.rotation_index>15||!Number.isSafeInteger(h.version)||h.version<1)throw Error('house')
  h.model=catalog.get(h.house_model_id)
 }
 const list=reconcileHomes([],rows,null)
 island=info.id
 return prepare(list,info.map_version)
}
export function settings(jwt){
 return read((jwt?client(jwt):db).rpc('icc_runtime'),'settings')
}
export function watch(onMember,onHouse,onSettings,onCatalog,onNpcs=()=>{}){
 const hint=fn=>({payload})=>{if(payload?.island_id===island)fn()}
 const channel=db.channel('houses:'+island,{config:{private:false}})
 channel.on('broadcast',{event:'membership_changed'},hint(onMember)).on('broadcast',{event:'house_changed'},hint(onHouse))
  .on('broadcast',{event:'character_settings_changed'},hint(onSettings))
  .on('broadcast',{event:'character_catalog_changed'},hint(onCatalog))
  .on('broadcast',{event:'npc_changed'},hint(onNpcs))
  .subscribe(status=>{if(status==='SUBSCRIBED'){onSettings();onNpcs()}})
 return ()=>db.removeChannel(channel)
}
export async function ownerChoice(token,member,id=null,version=null){
 const car=await read(client(token).rpc('car_owner_choice',{p_member:member,p_character:id,p_expected:version}),'car')
 if(!id&&!car)return null
 if(!car || (id && (car.characterId!==id||car.assetVersion!==version)) ||
    car.status!=='published' || car.visibility!=='members' || car.metadata?.ownerSelectable===false ||
    !['idle','walk','run'].every(key=>car.animations?.some(a=>a.enabled&&a.animationKey===key&&
     a.characterId===car.characterId&&a.directions===16&&a.metadata?.format==='car-atlas-v1')))throw Error('car')
 return car
}
export async function verify(token){
 if(typeof token!=='string'||token.length>7000||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))throw new Denied('expired')
 const api=client(token)
 const {data,error}=await api.auth.getUser(token)
 if(error&&![400,401,403].includes(error.status))throw Error('network')
 if(!data?.user?.id||error)throw new Denied('expired')
 const uid=data.user.id,expiry=Number(JSON.parse(Buffer.from(token.split('.')[1],'base64url')).exp)*1000
 if(!Number.isFinite(expiry)||expiry<=Date.now())throw new Denied('expired')
 if(allowedUsers.size&&!allowedUsers.has(uid.toLowerCase()))throw new Denied('member')
 const {id}=await islandInfo(api)
 const m=await read(api.from('island_members').select('id,island_id,user_id,role,status').eq('user_id',uid).eq('island_id',id).maybeSingle())
 if(!m?.id||m.user_id!==uid||m.island_id!==id||m.status!=='active'||!['owner','manager','resident'].includes(m.role))throw new Denied('member')
 const r=await read(api.rpc('my_residence').maybeSingle())
 if(!r||r.user_id!==uid||r.membership_id!==m.id||r.island_id&&r.island_id!==id||r.role&&r.role!==m.role)throw new Denied('member')
 // Xác minh người điều khiển và mẫu từ cùng một ảnh chụp có kiểm tra tư cách thành viên.
 const record=await read(api.rpc('car_my_instance',{p_member:m.id}))
 const {instanceId,controller,asset:car,revision}=record??{}
 if(!/^[a-f0-9-]{36}$/.test(instanceId)||!['Human','AI','Script','None'].includes(controller)||
    !Number.isSafeInteger(revision)||!car||car.status!=='published'||car.visibility!=='members'||
    record.characterId!==car.characterId)throw new Denied('character')
 // Ô thuyền trưởng có sẵn chỉ là điểm xuất hiện và bộ mô phỏng tương thích giao thức cũ.
 const anchor=m.role==='owner'
 const model=anchor?'NPC_001':car.metadata?.appearanceId
 if(!anchor&&!['RES_M001','RES_F001'].includes(model))throw new Denied('character')
 if(typeof r.display_name!=='string'||!r.display_name.trim()||r.display_name.includes('@')||[m.id,uid].includes(r.display_name))throw new Denied('name')
 return {uid,member:m.id,role:m.role,name:r.display_name,model,anchor,expiry,car,cid:car.characterId,instanceId,controller,revision}
}
export async function wall(jwt,site){
 const data=await read(client(jwt).rpc('community_read',{p_island:island,p_view:'wall',p_target:site.remote.id,p_before:null,p_cursor:null}))
 return (data?.items||[]).slice(0,16).map(x=>String(x.content).slice(0,3000))
}

export const npcWorld=jwt=>read(client(jwt).rpc('npc_runtime'),'npc')
export const guardNpc=(jwt,b)=>read(client(jwt).rpc('npc_command_guard',{
 p_npc:b.id,p_version:b.version,p_action:b.action.type
}),'npc')
export async function suggestNpc(token,npc,context){
 const response=await fetch(cloud.url+'/functions/v1/npc-ai',{
  method:'POST',headers:{Authorization:'Bearer '+token,apikey:cloud.publishableKey,'Content-Type':'application/json'},
  body:JSON.stringify({npc,context}),redirect:'error',signal:AbortSignal.timeout(35000)
 })
 if(!response.ok)throw Error('npc')
 return response.json()
}
