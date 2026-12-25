// CAR-ACT-01/02, LIFE-06–08. Props are rendered in the authored sprite;
// no separate prop mesh, guessed socket, AI call or client command.
export const recipes=Object.freeze({
 tea:{kind:'chair',prop:'cup',start:['sit_down','drink_start'],loop:['drink_loop','sit_idle'],end:['drink_end','sit_up']},
 coffee:{kind:'chair',prop:'cup',start:['sit_down','drink_start'],loop:['drink_loop','sit_idle'],end:['drink_end','sit_up']},
 lunch:{kind:'chair',prop:'meal',start:['sit_down','eat_start'],loop:['eat_loop','sit_idle'],end:['eat_end','sit_up']},
 reading:{kind:'chair',prop:'book',start:['sit_down','read_start'],loop:['read_idle','read_loop','sit_idle'],variant:'read_turn_page',end:['read_end','sit_up']},
 sleep:{kind:'bed',prop:null,start:['lie_down'],loop:['sleep_loop'],end:['wake_up']},
 work:{kind:'chair',prop:null,start:['sit_down'],loop:['sit_idle'],end:['sit_up']}
})
export const lifeKeys=new Set(Object.values(recipes).flatMap(r=>[...r.start,...r.loop,...r.end,...(r.variant?[r.variant]:[])]))
const loopKeys=new Set(Object.values(recipes).flatMap(r=>r.loop))
export const lifeOwned=m=>!!m.action&&m.lifeActionId===m.action.actionInstanceId
export function eligibleLifeClip(clip){
 return lifeKeys.has(clip.animationKey)&&clip.metadata?.internal!==true&&clip.metadata?.system!==true&&clip.metadata?.active!==false&&clip.loop===loopKeys.has(clip.animationKey)&&clip.defaultMovementSpeed===0
}
const row=(m,key)=>m.actionRows?.get(key)?.lifeOnly?m.actionRows.get(key):null
// Không thay động tác thiếu bằng ngồi chờ khi NPC đang cầm đạo cụ.
const ready=(m,r)=>[...r.start,...r.loop,...r.end,...(r.variant?[r.variant]:[])].every(k=>row(m,k))
export function cancelLife(m,actions){if(lifeOwned(m))actions.clear(m);delete m.lifeActionId;delete m.lifeSequence}
function play(m,actions,key,now){
 const r=row(m,key)
 if(!r||actions.start(m,r,now))return false
 m.lifeActionId=m.action.actionInstanceId
 return true
}
// Returns true while the exit animation owns the actor; caller must wait before walking.
export function leaveLife(m,actions,now){
 const seq=m.lifeSequence
 if(seq&&!ready(m,seq.recipe)){cancelLife(m,actions);return false}
 if(!seq){if(lifeOwned(m))actions.clear(m);delete m.lifeActionId;return false}
 if(seq.phase!=='exit'){
  if(lifeOwned(m))actions.clear(m)
  seq.phase='exit';seq.index=0
 }
 if(lifeOwned(m))return true
 while(seq.index<seq.recipe.end.length){
  const key=seq.recipe.end[seq.index++]
  if(row(m,key)&&play(m,actions,key,now))return true
 }
 cancelLife(m,actions);return false
}
// Only call after the server validates target and reaches the authored anchor.
export function performLife(m,actions,slot,anchor,now){
 const recipe=recipes[slot.id]
 if(!recipe||!anchor||anchor.kind!==recipe.kind||!actions){if(actions)cancelLife(m,actions);return 'idle'}
 const active=recipe.loop[0]
 if(!ready(m,recipe)){cancelLife(m,actions);return 'missing_clip'}
 const stamp=[slot.key,anchor.x,anchor.y,anchor.direction,m.actionStamp,active].join('|')
 if(m.lifeSequence?.stamp!==stamp){
  cancelLife(m,actions)
  m.lifeSequence={stamp,recipe,phase:'start',index:0,loop:active,variantAt:now+30000,nextAt:now+12000}
 }
 const s=m.lifeSequence
 if(lifeOwned(m)){
  if(s.phase==='loop'&&recipe.variant&&now>=s.variantAt){
   actions.clear(m);s.phase='variant';s.variantAt=now+30000;s.nextAt=now+12000;s.loop=active
   if(play(m,actions,recipe.variant,now))return recipe.variant
   s.phase='loop'
  }else if(s.phase==='loop'&&slot.id==='reading'&&now>=s.nextAt){
   actions.clear(m);s.nextAt=now+12000;s.loop=s.loop==='read_idle'?'read_loop':'read_idle'
  }else return m.action.animationKey
 }
 if(s.phase==='start'){
  while(s.index<recipe.start.length){
   const key=recipe.start[s.index++]
   if(play(m,actions,key,now))return key
   cancelLife(m,actions);return 'waiting_clip'
  }
  s.phase='loop'
 }
 if(s.phase==='variant')s.phase='loop'
 return play(m,actions,s.loop,now)?s.loop:'waiting_clip'
}
