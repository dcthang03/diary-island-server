// CLOCK-03. Immutable contract for version 1. Future versions must carry forward
// the published prefix including its look-ahead, plus at least 92 days of history.
const minute=60000, day=1440, batch=28*day, reserve=7*day
const version=1, origin=Date.UTC(2026,11,1)/minute, first='DAY'
const salt='diary/sky/2026-12/v1'
const phaseAt=index=>index%2?'NIGHT':first

// A reproducible shuffle for each search node, independent of calls or wall time.
function order(id,last,attempt){
 let n=2166136261
 for(const c of [salt,version,id,last,attempt].join('|'))n=Math.imul(n^c.charCodeAt(0),16777619)
 const a=Array.from({length:46},(_,j)=>150+j)
 for(let j=45;j>0;j--){
  n=(n+0x9e3779b9)|0
  let x=Math.imul(n^(n>>>16),0x21f0aaad)
  x=Math.imul(x^(x>>>15),0x735a2d97)
  const k=((x^(x>>>15))>>>0)%(j+1)
  const tmp=a[j];a[j]=a[k];a[k]=tmp
 }
 return a
}

function valid(edges,b){
 for(let j=edges.length-1;j>=0;j--){
  const delta=b-edges[j],k=Math.round(delta/day)
  if(k>91)break
  if(!k)continue
  const r=Math.abs(delta-day*k)
  if(r===0||r<5&&(k<=7||k%7===0))return false
 }
 return true
}

// Only the uncommitted tail is mutable. Search a full buffer beyond every
// fixed cut so a different first read or a longer outage cannot change a prefix.
function extend(id,edges,cut,attempt,limit){
 const base=edges.length,stack=[]
 for(let step=0;step<limit;step++){
  const end=edges.at(-1)
  if(end>=cut+reserve){
   while(edges.at(-2)>=cut)edges.pop()
   return true
  }
  const depth=edges.length-base
  const choices=stack[depth]??=order(id,end,attempt)
  if(!choices.length){
   if(!depth)break
   stack.pop();edges.pop();continue
  }
  const next=end+choices.pop()
  if(valid(edges,next))edges.push(next)
 }
 edges.length=base
 return false
}

export class LightSchedule{
 #edges=[origin]
 #cut=origin
 #retry=0
 #cache
 constructor(island,{limit=40000,log=console.error}={}){
  this.id=island;this.limit=limit;this.log=log
 }
 get firstMs(){return this.#edges[0]*minute}
 // The timeline can only inspect already committed edges, never extend the room.
 windows(fromMs,toMs){
  const result=[]
  let t=Math.max(fromMs,this.firstMs)
  if(!Number.isSafeInteger(t)||!Number.isSafeInteger(toMs))return result
  while(t<toMs&&t<this.through){
   const {phase,cycleNumber,startMs,endMs}=this.#lookup(t,false)
   result.push({phase,cycleNumber,startMs,endMs})
   t=endMs
  }
  return result
 }
 get through(){return this.#edges.at(-1)*minute}
 maintain(ms){
  if(ms<origin*minute||ms<this.#retry||this.through-ms>=30*day*minute)return
  const target=ms/minute+91*day
  while(this.#edges.at(-1)<target){
   const cut=this.#cut+batch
   let ok=false
   for(let attempt=0;attempt<4&&!ok;attempt++)ok=extend(this.id,this.#edges,cut,attempt,this.limit)
   if(!ok){
    this.#retry=ms+5*minute
    this.log('CLOCK-03 schedule exhausted search budget',{island:this.id,version,cut,through:this.through})
    return
   }
   this.#cut=cut
   this.#cache=undefined
  }
 }
 at(ms){
  if(!Number.isFinite(ms)||ms<origin*minute)return null
  this.maintain(ms)
  return this.#lookup(ms,true)
 }
 // Read only the published range. Never extend, retry or displace the live room cache.
 cycleAt(ms){
  if(!Number.isSafeInteger(ms)||ms<origin*minute)return null
  return this.#lookup(ms,false)?.cycleNumber??null
 }
 #lookup(ms,cache){
  if(ms>=this.through)return null
  const previous=this.#cache
  if(previous&&ms>=previous.startMs&&ms<previous.endMs)return previous
  const edges=this.#edges
  let i=0,hi=edges.length-1
  while(i+1<hi){
   const mid=Math.floor((i+hi)/2)
   if(edges[mid]*minute<=ms)i=mid
   else hi=mid
  }
  const startMs=edges[i]*minute,endMs=edges[i+1]*minute
  const next=Object.freeze(edges.slice(i+2,i+6).map(t=>t*minute))
  // v1 never slices its prefix. A compacted schedule must carry the absolute index.
  const light=Object.freeze({version,windowId:[version,startMs,next.at(-1)??endMs].join('/'),
   phase:phaseAt(i),cycleNumber:1+Math.floor(i/2),startMs,endMs,next})
  if(cache)this.#cache=light
  return light
 }
}
