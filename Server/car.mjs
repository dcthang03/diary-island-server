// Máy chủ suy ra động tác từ mô phỏng của nhân vật sau khi đã xác thực ghế điều khiển.
// CAR chỉ cung cấp hình ảnh. Giao thức hiện tại không cấp lệnh phát trực tiếp cho khách.
export function clientAnimation(message){
 return (message.op!=='carSwitch'&&['characterId','appearanceId','assetVersion','model','cid'].some(k=>Object.hasOwn(message,k))) ||
  ['userId','instanceId','controller','controllerMode','controlOwner','role','membershipId','animation','animationId','animationKey','clip','state','phase'].some(k=>Object.hasOwn(message,k)) ||
  ['animate','playAnimation','animation'].includes(message.op)
}

export function simulationClip(actor){
 const {state,atlas,phase}=actor
 if(typeof state!=='string'||!Object.hasOwn(atlas.clips,state)||!Number.isFinite(phase)||
    phase<0||!(atlas.clips[state]>0))return 'Idle'
 return state
}

export function setCharacter(m,car){
 const a=m.actor
 a.car=car
 m.cid=car?.characterId??null
 a.characterId=m.cid
 a.instanceId=m.instanceId
 a.displayName=m.name
}
