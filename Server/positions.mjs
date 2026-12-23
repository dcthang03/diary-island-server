import '../Shared/world.mjs'
import {randomUUID} from 'node:crypto'
import {center,key,DECK} from '../Shared/owner/lanes.js?v=468131b5aa81654e'
import {pedestrian} from '../Shared/owner/rules.js?v=319cf9f418560d6a'

const actual=m=>[...m.actor.position,m.actor.direction]
const coordinate=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&
 Math.abs(p[0])<384&&Math.abs(p[1])<384&&Number.isInteger(p[2])&&p[2]>=0&&p[2]<16
export function checkSpot(w,m,pt,occupied=true){
 if(!coordinate(pt))return 'bounds'
 const p=pt.slice(0,2)
 if(!w.nav.walkable(p)||!w.grid.safe(p))return 'blocked'
 if(occupied&&!w.free(p,m.actor))return 'occupied'
 return null
}
export function whereabouts(w,a){
 const [x,y]=a.position
 return {scene:'OUTDOOR',area:w.grid.types[w.grid.index(key(a.position))]===DECK?'Thương cảng':'Đường trên đảo',
  x:+x.toFixed(2),y:+y.toFixed(2)}
}
// Các đoạn ngang liên tiếp trong LaneGrid theo mét. Không gửi nhà riêng hay hồ sơ cư dân.
const cache=new WeakMap()
function preview(w){
 const grid=w.grid
 if(cache.has(grid))return cache.get(grid)
 const cells=grid.keys.slice(1).sort(),runs=[]
 for(let i=0;i<cells.length;i++){
  const [x,y]=center(cells[i])
  while(cells[i+1]===cells[i]+1&&cells[i]>>12===cells[i+1]>>12)i++
  runs.push(x,y,center(cells[i])[0])
 }
 const result={runs,cell:pedestrian.cell,quay:[quayBox.x/4,quayBox.y/4,quayBox.width/4,quayBox.height/4]}
 cache.set(grid,result)
 return result
}

export class Positions{
 constructor(room,talks){this.room=room;this.talks=talks}
 load(m,placement){
  if(!m.location){
   const p=actual(m)
   m.location={revision:0,scene:'OUTDOOR',current:p,home:p,spawn:p}
  }
  if(!placement||placement.scene!=='OUTDOOR'||placement.revision<=m.location.revision)return
  const old=m.location
  m.location=placement
  if(!old.revision||placement.current.some((v,i)=>v!==old.current[i]))m.pendingPoint=placement.current
  this.flush(m)
 }
 flush(m){
  const p=m.pendingPoint,w=this.room.world
  if(!p||m.users||m.actor.trip?.meeting)return
  const error=checkSpot(w,m,p)
  if(error){
   m.positionError=error
   // Khi bản đồ đổi, chỉ phục hồi trên điểm xuất hiện đã kiểm tra lại.
   if(error!=='occupied'&&!m.recovered&&!checkSpot(w,m,m.location.spawn)){
    this.move(m,m.location.spawn);m.recovered=true
   }
   return
  }
  this.move(m,p)
  delete m.pendingPoint;delete m.positionError;delete m.recovered
 }
 move(m,p){
  const a=m.actor,w=this.room.world
  this.room.actions.clear(m);w.stop(a)
  a.position=p.slice(0,2);a.direction=p[2];a.homeDirection=p[2];a.trace=[]
  a.command=++w.sequence
  w.emit(a,'position')
  this.room.changed()
 }
 state(m,map){
  const w=this.room.world
  return {ok:true,map:w.map.version,scene:'OUTDOOR',building:null,floor:null,revision:m.location.revision,
   current:actual(m),home:m.location.home,spawn:m.location.spawn,pending:m.pendingPoint??null,
   waiting:m.pendingPoint?(m.users?'conversation':m.positionError):null,
   ...(map?{preview:preview(w)}:{})}
 }
 async persist(m,jwt,user,task){
  const {tickets,project}=this.talks,ticket=randomUUID(),room=this.room
  tickets.set(ticket,{user,task,until:Date.now()+16000,valid:()=>room.rows.get(task.npc)===m&&
   m.record.version===task.version&&m.location.revision===task.revision&&room.world.map.version===task.map&&
   !checkSpot(room.world,m,task.current)})
  try{
   const r=await fetch(project.url+'/functions/v1/npc-ai',{method:'POST',redirect:'error',
    headers:{apikey:project.publishableKey,Authorization:'Bearer '+jwt,'Content-Type':'application/json'},
    body:JSON.stringify({ticket}),signal:AbortSignal.timeout(20000)})
   const saved=await r.json()
   return r.ok&&saved.revision===task.revision+1?saved.revision:0
  }finally{tickets.delete(ticket)}
 }
 async request(jwt,b){
  if(!b||!['inspect','apply','home','return','spawn','cancel'].includes(b.op)||
   Object.keys(b).some(k=>!['op','id','version','revision','map','scene','point'].includes(k))||
   typeof b.id!=='string'||!Number.isSafeInteger(b.version))return {error:'invalid'}
  const room=this.room,w=room.world,data=await room.api.npcWorld(jwt)
  if(data.owner!==true||data.island!==room.api.island)throw Error('owner')
  room.apply(data)
  const m=room.rows.get(b.id)
  if(!m||!data.npcs.some(n=>n.id===b.id&&n.instanceId===m.instanceId&&n.version===b.version)||
    m.record.version!==b.version||!m.location)return {error:'stale'}
  if(b.op==='inspect')return this.state(m,b.map!==w.map.version)
  const {revision,home,spawn,current}=m.location
  if(m.saving||b.revision!==revision||b.map!==w.map.version||b.scene!=='OUTDOOR')return {error:'stale'}
  const next=b.op==='return'?home:b.op==='apply'?b.point:b.op==='cancel'?actual(m):m.pendingPoint??(m.users?current:actual(m))
  const base=b.op==='home'?b.point:home,initial=b.op==='spawn'?b.point:spawn
  const error=checkSpot(w,m,next)||checkSpot(w,m,base,false)||checkSpot(w,m,initial,false)
  if(error)return {error}
  const task={op:'position',npc:b.id,version:b.version,instance:m.instanceId,revision,map:b.map,
   scene:b.scene,current:next,home:base,spawn:initial}
  m.saving=true
  try{
   // Supabase đã xác minh JWT bằng npcWorld. Ràng buộc vé với đúng tài khoản đó.
   const user=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url')).sub
   const rev=await this.persist(m,jwt,user,task)
   if(!rev||room.rows.get(b.id)!==m||m.location.revision>rev||w.map.version!==b.map)return {error:'stale'}
   m.location={revision:rev,current:next,home:base,spawn:initial,scene:'OUTDOOR'}
   if(b.op==='cancel')delete m.pendingPoint
   else if(['apply','return'].includes(b.op))m.pendingPoint=next
   this.flush(m)
   return this.state(m,false)
  }finally{m.saving=false}
 }
}
