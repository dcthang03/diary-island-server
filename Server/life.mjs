import {cancelLife,leaveLife,lifeOwned,performLife,recipes} from './life-actions.mjs'
// LIFE pilot: deterministic daily routine, no AI / database writes in tick.
export const pilot=n=>n?.id?.toLowerCase()==='npc_001'
// Chỉ xét bản ghi NPC được gán CAR, không xét nhân vật do người chơi điều khiển.
export const scheduled=n=>pilot(n)||['T_Pose_Worker','The_Rugged_Foreman'].includes(n?.asset)
const hash=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0}
export function activityAt(schedule,now,id='npc_001'){
 const date=new Date(now+7*3600000),day=date.toISOString().slice(0,10),minute=date.getUTCHours()*60+date.getUTCMinutes()
 let selected=schedule[0],start=0
 for(let i=0;i<schedule.length;i++){
  const row=schedule[i],prev=schedule[i-1]?.minute??-1,next=schedule[i+1]?.minute??1440
  const key=day+':'+id+':'+i
  const offset=hash(key+':time')%(row.jitter*2+1)-row.jitter
  const at=Math.max(prev+1,Math.min(next-1,row.minute+offset,1439),0)
  // Keep adjacent jittered slots chronological even for tightly spaced custom events.
  const bounded=Math.max(Math.floor((prev+row.minute)/2)+1,Math.min(Math.floor((row.minute+next-1)/2),at))
  if(bounded<=minute&&hash(key+':chance')%100<row.chance){selected=row;start=bounded}
 }
 return {...selected,key:day+':'+selected.minute,start,day}
}
export function lod(actor,live){
 if(!live.length)return 3
 const d=Math.min(...live.map(m=>m.actor?.position?Math.hypot(m.actor.position[0]-actor.position[0],m.actor.position[1]-actor.position[1]):Infinity))
 return d<=25?0:d<=80?1:2
}
export function lifeTick(m,w,config,now,live,mode,defaults,changed,actions){
 const a=m.actor
 const status=m.life??={next:0,state:'waiting',key:null}
 function state(value){if(status.state!==value){status.state=value;changed()}}
 if(!config?.enabled||!['SCRIPTED','AI_AUTONOMOUS'].includes(mode)){
  if(actions)cancelLife(m,actions)
  if(status.moving&&a.trip&&!m.users)w.stop(a)
  status.moving=false;state(!config?.enabled?'disabled':'manual');return
 }
 if(m.users||m.saving||m.pendingPoint||m.action&&!lifeOwned(m)){if(actions)cancelLife(m,actions);state(m.users?'conversation':'paused');status.next=0;return}
 const level=lod(a,live);status.lod=level
 if(level===3){state('sleeping-room');return}
 if(now<status.next&&!m.lifeSequence)return
 status.next=now+[1000,5000,15000][level]
 const slot=activityAt(config.schedule,now,m.record.id)
 const key=config.version+':'+slot.key
 if(status.key!==key){if(actions&&leaveLife(m,actions,now)){state('transition');return}if(status.moving&&a.trip)w.stop(a);status.key=key;status.activity=slot.label;status.activityId=slot.id;status.anchor=slot.anchor;status.start=slot.start;status.moving=false;changed()}
 if(a.trip){state('walking');return}
 status.moving=false
 const interaction=config.interactions?.[slot.id]
 const anchor=interaction&&[interaction.x,interaction.y].every(Number.isFinite)&&Number.isInteger(interaction.direction)&&interaction.direction>=0&&interaction.direction<16&&recipes[slot.id]?.kind===interaction.kind?interaction:null
 const target=(anchor?[anchor.x,anchor.y]:null)??config.anchors[slot.anchor]??(slot.anchor==='home'?m.location?.home?.slice(0,2):null)??defaults[slot.anchor]
 if(!target||!w.nav.walkable(target)||!w.grid.safe(target)){if(actions)cancelLife(m,actions);status.clip=null;state('blocked');status.next=now+30000;return}
 if(Math.hypot(a.position[0]-target[0],a.position[1]-target[1])<1.5){
  if(anchor&&Math.hypot(a.position[0]-target[0],a.position[1]-target[1])<=0.65&&actions){
   if(!w.free(target,a)){cancelLife(m,actions);status.clip=null;status.prop=null;state('occupied');status.next=now+15000;return}
   if(a.direction!==anchor.direction){a.direction=anchor.direction;changed()}
   status.clip=performLife(m,actions,slot,anchor,now);status.prop=/^(drink_|read_|eat_)/.test(status.clip)?recipes[slot.id]?.prop??null:null
  }else{if(actions)cancelLife(m,actions);status.clip=anchor?'alignment_needed':recipes[slot.id]?'anchor_missing':'idle';status.prop=null}
  state('activity');return
 }
 if(actions)cancelLife(m,actions);status.clip=null;status.prop=null
 if(!w.free(target,a)){state('occupied');status.next=now+15000;return}
 const ok=w.request(a,target,{accept:true})
 if(ok&&a.trip){a.trip.run=false;status.moving=true;state('walking')}
 else{state('blocked');status.next=now+30000}
}
