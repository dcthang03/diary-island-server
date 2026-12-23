import {captainMotion} from './motion.js?v=2f9082860faec8b6'
// Visual size is a multiplier. Movement speeds are in world metres per second.
export const CHARACTER_VISUAL_SCALE = captainMotion.visualScale
export const CHARACTER_RUN_SPEED = captainMotion.runSpeed
export const CHARACTER_WALK_SPEED = captainMotion.walkSpeed
export const OUTDOOR='OUTDOOR',INDOOR='INDOOR'
export const RUN='RUN',WALK='WALK'

// Directions in the rendered sheets are screen compass bearings. Work in
// metres before the island's vertical foreshortening, so diagonals stay exact.
export function bearing([dx,dy],count,previous){
 const sector=Math.atan2(dx-dy,-dx-dy)*count/(2*Math.PI)
 // A small dead band prevents noisy vectors at a sector boundary flipping views.
 if(previous!==undefined){
  const gap=Math.abs((sector-previous+1.5*count)%count-count/2)
  if(gap<=.52)return previous
 }
 return (Math.round(sector)+count)%count
}

export function clipOffsets(atlas){
 const starts={}
 let start=0
 for(const [name,count] of Object.entries(atlas.clips)){
  starts[name]=start
  start+=count*atlas.directions.length
 }
 return starts
}

export class IdleController{
 type='idle'
 update(actor,seconds){actor.idle(seconds)}
}

export class WaypointController{
 type='waypoint'
 constructor(route,random=Math.random){
  this.route=route
  this.random=random
  this.index=0
  this.wait=this.rest()
 }
 rest(){return 3+this.random()*5}
 update(actor,seconds){
  while(seconds>0){
   const target=this.route[(this.index+1)%this.route.length]
   if(this.wait>0){
    const dt=Math.min(this.wait,seconds)
    this.wait-=dt
    actor.idle(dt)
    seconds-=dt
    if(this.wait>0)break
   }
   // Turn by at most one view per beat, without moving the ground pivot.
   const dx=target[0]-actor.position[0],dy=target[1]-actor.position[1]
   const count=actor.directionCount
   const turn=(bearing([dx,dy],count)-actor.direction+count)%count
   if(turn){
    actor.direction=(actor.direction+(turn<=count/2?1:-1)+count)%count
    this.wait=.12
    continue
   }
   const distance=Math.hypot(dx,dy)
   const travelTime=distance/actor.effectiveMoveSpeed
   if(seconds<travelTime){
    actor.walk(dx,dy,seconds,distance)
    break
   }
   seconds-=travelTime
   actor.position=[...target]
   actor.idle(0)
   this.index=(this.index+1)%this.route.length
   if(this.index===0)actor.direction=actor.homeDirection
   this.wait=this.rest()
  }
 }
}

export class CharacterEntity{
 visible=true
 state='Idle'
 environment=OUTDOOR
 preferredOutdoorMovement=RUN
 phase=0
 constructor(profile,controller,atlas){
  this.id=profile.id
  this.motion=atlas.motion??captainMotion
  this.appearanceId=this.motion.characterId
  this.type=profile.type
  this.displayName=profile.displayName??profile.name
  this.nameplateVisible=profile.nameplateVisible??true
  this.nameplateColor=profile.nameplateColor
  this.nameplateOffset=profile.nameplateOffset??6
  this.height=profile.height
  this.directionCount=atlas.directions.length
  const facing=typeof profile.direction==='string'?atlas.directions.indexOf(profile.direction):profile.direction
  this.homeDirection=this.direction=facing>=0&&facing<this.directionCount?facing:0
  this.position=[...profile.position]
  this.controller=controller
  this.atlas=atlas
  this.offsets=atlas.offsets||clipOffsets(atlas)
  // Convert Blender units to metres, including the mesh's original hat.
  this.metresPerUnit=profile.height/atlas.modelHeight
  this.anchor=atlas.anchor
  this.setVisualScale(this.motion.visualScale)
 }
 setEnvironment(value){
  if(value!==OUTDOOR&&value!==INDOOR)throw RangeError('Invalid character environment')
  this.environment=value
  if(this.controller.type!=='player'&&this.state!=='Idle')this.syncGait()
 }
 setOutdoorMovement(value){
  if(value!==RUN&&value!==WALK)throw RangeError('Invalid movement')
  if(this.environment!==OUTDOOR)return
  this.preferredOutdoorMovement=value
  if(this.controller.type!=='player'&&this.state!=='Idle')this.syncGait()
 }
 get effectiveMovement(){
  return this.environment===OUTDOOR?this.preferredOutdoorMovement:WALK
 }
 get effectiveMoveSpeed(){
  return this.effectiveMovement===RUN?this.motion.runSpeed:this.motion.walkSpeed
 }
 get movementClip(){
  // Earlier two-clip sheets only have a Walk cycle.
  return this.effectiveMovement===RUN&&this.atlas.clips.Run?'Run':'Walk'
 }
 get stride(){return this.cycleMetres(this.movementClip)}
 cycleMetres(clip){
  // One complete cycle (two steps), converted to the rendered world size.
  const {stride,runStride}=this.atlas
  const units=clip==='Run'?runStride:stride
  return units*this.metresPerUnit*this.visualScale
 }
 setVisualScale(value){
  const {atlas}=this
  if(!Number.isFinite(value)||value<=0)throw RangeError('Invalid character scale')
  this.visualScale=value
  const factor=this.metresPerUnit*value
  const k=Math.SQRT2*factor*atlas.orthoScale/atlas.source
  this.scale=[k,k*.53*Math.sqrt(3)]
 }
 update(seconds){this.controller.update(this,seconds)}
 idle(dt){
  if(this.state!=='Idle'){this.state='Idle';this.phase=0}
  this.phase=(this.phase+dt*(this.animationFps?.idle??this.atlas.fps))%this.atlas.clips.Idle
 }
 syncGait(){
  const clip=this.movementClip
  if(this.state===clip)return
  // The two Blender actions start on the same foot. Keep the fraction of the cycle.
  const fraction=this.state==='Idle' ? .25 : this.phase/this.atlas.clips[this.state]
  this.phase=fraction*this.atlas.clips[clip]
  this.state=clip
 }
 walk(dx,dy,dt,length){
  this.syncGait()
  const count=this.atlas.clips[this.state]
  const metres=Math.min(length,dt*this.effectiveMoveSpeed)
  this.position[0]+=dx*metres/length
  this.position[1]+=dy*metres/length
  this.phase=(this.phase+metres*count/this.stride)%count
 }
 get frame(){
  const count=this.atlas.clips[this.state]
  const sample=this.state==='Idle'?Math.floor(this.phase):Math.round(this.phase)%count
  return this.offsets[this.state]+this.direction*count+sample
 }
}
