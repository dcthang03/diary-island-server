import {LaneGrid,key} from './lanes.js?v=468131b5aa81654e'
import {onDeck} from '../captain.js?v=152ecce989dafaff'

let revision=0,cache=null,signature
function snapshot(){
 return JSON.stringify(entries.map(e=>[e.parcel.center,e.parcel.directionIndex,e.parcel.accessPoint,
  e.residence.modelId,e.residence.constructionStatus,e.residence.yard.walk,e.residence.yard.fences,e.road.segments]))
}
export class NavigationController{
 version=-1
 mapChanged(){
  if(!cache)return
  const next=snapshot()
  if(next!==signature){cache=null;revision++}
  else this.layout=entries
 }
 stale(){
  if(this.version<0)return false
  if(cache&&this.layout!==entries)this.mapChanged()
  return this.version!==revision
 }
 reset(){this.version=-1;this.layout=null}
 get grid(){
  if(!cache){
   const start=performance.now()
   signature=snapshot()
   cache=new LaneGrid()
   cache.buildMS=performance.now()-start
  }
  this.version=revision;this.layout=entries
  return cache
 }
 walkable(p){return p.every(v=>Math.abs(v)<384)&&!!(this.grid.index(key(p))||this.grid.edge(p))}
 direct(a,b){return this.grid.clear(a,b)}
 route(from,to){return this.grid.plan(from,to,false)?.path??null}
 plan(from,to){return this.grid.plan(from,to)}
 door(e){
  if(e==='port')return onDeck([0,33])
  if(!entries.includes(e)||!completed(e))return null
  const [a,b]=e.residence.yard.walk.map(p=>localToWorld(e.parcel,p))
  const n=Math.max(1,Math.ceil(dist(a,b)/.15))
  for(let i=0;i<=n;i++){
   const q=mix(a,b,i/n)
   if(this.walkable(q))return q
  }
  return null
 }
}
