import fs from 'node:fs'
import z from 'node:zlib'
import {createHash} from 'node:crypto'
import * as math from './geometry.mjs'
const read=k=>fs.readFileSync(new URL(k,import.meta.url))
const json=k=>JSON.parse(read(k))
const base=z.gunzipSync(read('terrain.gz'))
Object.assign(globalThis,math,json('scene.json'),{completed:e=>e.residence.constructionStatus==='completed',entries:[]})
export const {NavigationController}=await import('./owner/navigation.js')
export const {LaneGrid,center}=await import('./owner/lanes.js?v=468131b5aa81654e')
export const {Traffic,HZ}=await import('./crowd/traffic.js')
export const {makeCaptain,captain,onDeck,spawn}=await import('./captain.js?v=152ecce989dafaff')
export const {CharacterEntity,IdleController}=await import('./character.js?v=013605594ba1a8c5')
const characters=json('characters.json')
export const banks=new Map(Object.entries(characters).map(([id,atlas])=>[id,{atlas}]))
export const hash=b=>createHash('sha256').update(b).digest('hex')
export function prepare(list,rev=13){
 const contents=list.map(e=>[e.parcel.parcelId,e.parcel.center,e.parcel.directionIndex,e.residence.modelId,e.road.segments,e.remote?.version,e.remote?.modelVersion,e.remote?.name])
 return {list,key:hash(JSON.stringify([rev,contents]))}
}
export function build({list,key}){
 const old=entries
 globalThis.entries=list
 try{
  const mask=new Uint8Array(base),gone=new Set()
  for(const e of list)for(const id of treesIn(e))gone.add(id)
  for(const tree of treeItems)if(!gone.has(tree.id))for(const cell of tree.cells)mask[cell]=0
  const grid=new LaneGrid(mask),nav=new NavigationController()
  Object.defineProperty(nav,'grid',{value:grid})
  const fingerprint=g=>[g.keys,g.links,g.types,g.owners,g.component].map(hash)
  const signature=fingerprint(grid)
  // Pre-PORT tabs must still verify their own five buffers while Pages rolls out.
  // Only retain hashes. The active world always simulates the new square.
  const legacySignature=fingerprint(new LaneGrid(mask,true))
  const version=hash(key+signature.join('')).slice(0,24)
  // Return only the public geometry and the same display name used by the map.
  const houses=list.map(e=>({parcel:{...e.parcel,ownerId:'shared'},residence:{...e.residence,yard:undefined},road:{segments:e.road.segments},remote:e.remote?{name:e.remote.name,version:e.remote.version}:undefined}))
  return {version,signature,legacySignature,key,nav,grid,houses,list}
 }catch(e){globalThis.entries=old;throw e}
}
export function model(a,id){
 const atlas=banks.get(id).atlas
 a.atlas=atlas;a.appearanceId=id;a.motion=atlas.motion??a.motion
 a.metresPerUnit=a.height/atlas.modelHeight;a.setVisualScale(a.motion.visualScale)
}
export class World extends Traffic{
 constructor(map,epoch){
  super(map.nav,epoch)
  this.map=map
  this.captain=makeCaptain(0,banks.get('NPC_001').atlas)
  this.captain.rank=99
  this.captain.characterId='npc_001'
  this.spawn(this.captain,[spawn])
  if(this.backlog.length)throw Error('captain spawn')
 }
 emit(a,kind){
  // Keep the latest event only. An in-flight path belongs to a single trip.
  a.lastEvent={kind,tick:this.tick}
  ++a.rev
  this.events[0]=a.lastEvent
 }
 options(i){
  return [onDeck([i%2?-67:-37,61]),...Array.from({length:100},(_,j)=>onDeck([-81+(j%14)*6,66-Math.floor(j/14)*5]))]
 }
 add(id,rank,profile){
  if(profile.anchor===true)return this.captain
  const points=this.options(rank)
  const a=new CharacterEntity({id,displayName:profile.name,type:'character',height:1.75,position:points[0],direction:rank%2?6:10},new IdleController(),banks.get(profile.model).atlas)
  a.rank=rank
  this.spawn(a,points)
  if(this.backlog.length){this.backlog=[];throw Error('spawn')}
  return a
 }
 step(){
  // Keep indoor entities in the roster, outside the road collision solver.
  if(!this.people.some(a=>a.inHouse))return super.step()
  const roster=this.people
  this.people=roster.filter(a=>!a.inHouse)
  try{super.step()}finally{this.people=roster}
 }
 changeMap(next){
  this.map=next;this.nav=next.nav;this.grid=next.grid
  // Cancel invalidated requests. All clients acknowledge the new grid before resuming.
  for(const a of this.people){
   this.stop(a)
   if(!a.inHouse&&!this.nav.walkable(a.position)){
    const spot=this.options(a.rank).find(p=>this.free(p,a,.18))
    if(!spot)throw Error('spawn')
    a.position=spot
   }
  }
 }
}
