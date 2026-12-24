import {createHash,createHmac,randomBytes} from 'node:crypto'

const day=86400000,zone=7*3600000
const stamp=t=>new Date(t+zone).toISOString().slice(0,10)
const midnight=t=>Math.floor((t+zone)/day)*day-zone
const weekday=t=>new Date(t+zone).getUTCDay()||7
const proof=randomBytes(32).toString('hex')
// The private proof only travels to the fixed project RPC over HTTPS.
// PostgreSQL verifies it against this boot's public fingerprint, never a client URL.
export const fingerprint=createHash('sha256').update(proof).digest('hex')

function qualifies(row,p,t,calendar){
 const r=row.rule,c=p.cycleNumber,d=stamp(t)
 if(c<r.first||r.last&&c>r.last||(c-r.first)%r.every)return false
 if(r.from&&d<r.from||r.to&&d>r.to||r.except.includes(d))return false
 if(r.days.length&&!r.days.includes(weekday(t)))return false
 return !r.holiday||calendar.some(e=>e.id===r.holiday&&e.first<=d&&e.last>=d)
}

function passes(source,row,p){
 const r=row.rule
 if(r.probability===100)return true
 if(!r.probability)return false
 // Stable per island and turn. No draws, writes or player state in preview.
 const turn=[1,source.islandId,row.id,p.cycleNumber,r.draw==='phase'?p.phase:'cycle']
 const n=createHmac('sha256',source.drawKey).update(JSON.stringify(turn)).digest().readUInt32BE()
 return n/4294967296<r.probability/100
}

function spans(source,row,p,asOf){
 const ranges=row.rule[p.phase==='DAY'?'day':'night']
 if(!ranges.length||!row.rule.probability)return []
 const point=percent=>p.startMs+Math.ceil((p.endMs-p.startMs)*percent/100)
 const out=[]
 for(const [lo,hi] of ranges){
  const end=point(hi)
  for(let t=point(lo);t<end;){
   const until=Math.min(midnight(t)+day,end)
   // A possible future winner can block a promise, but cannot be revealed or drawn.
   const uncertain=row.rule.probability<100&&t>asOf
   if(qualifies(row,p,t,source.calendar)&&(uncertain||passes(source,row,p))){
    out.push({startMs:t,endMs:until,row,uncertain})
   }
   t=until
  }
 }
 return out
}

// The winning rule can change halfway through a phase or at civil midnight.
// Compile once per source revision and schedule extension, never per player.
export function compileActivities(source,windows,asOf=Infinity,clock=null){
 const groups=new Map(),result=[]
 for(const row of source.rows){
  if(!row.enabled||row.archived||!row.target||!row.linked)continue
  const key=JSON.stringify([row.target,row.activityKey])
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(row)
 }
 for(const group of groups.values()){
  group.sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id))
  let last
  for(const p of windows){
   const hits=group.flatMap(row=>spans(source,row,p,asOf))
   if(!hits.length)continue
   if(clock)for(const hit of hits)if(hit.uncertain)clock.next=Math.min(clock.next,hit.startMs)
   const cuts=[...new Set(hits.flatMap(h=>[h.startMs,h.endMs]))].sort((a,b)=>a-b)
   for(let j=1;j<cuts.length;j++){
    const startMs=cuts[j-1],endMs=cuts[j]
    const hit=hits.find(h=>h.startMs<=startMs&&h.endMs>=endMs)
    if(!hit||hit.uncertain)continue
    if(last?.row===hit.row&&last.endMs===startMs)last.endMs=endMs
    else{
     last={startMs,endMs,cycleNumber:p.cycleNumber,phase:p.phase,row:hit.row}
     result.push(last)
    }
   }
  }
 }
 return result.sort((a,b)=>a.startMs-b.startMs||a.row.id.localeCompare(b.row.id))
}

export class ActivitySource{
 #current
 #loading
 #next=0
 #version
 #recheck=Infinity
 #data
 constructor(schedule,read,now=Date.now){
  Object.assign(this,{schedule,read,now})
 }
 async snapshot(){
  const now=this.now()
  if(now<this.#next&&this.#current?.through===this.schedule.through&&now<this.#recheck)return this.#current
  if(now<this.#next&&!this.#current)return null
  if(this.#loading)return this.#loading
  this.#loading=this.#refresh().finally(()=>{this.#loading=null})
  return this.#loading
 }
 async #refresh(){
  try{
   // A chance boundary can mature while the DB copy is still fresh.
   const fresh=this.now()>=this.#next||!this.#data
   const data=fresh?await this.read(proof):this.#data
   if(!data||data.islandId!==this.schedule.id||!Number.isSafeInteger(data.revision)||
      data.revision<0||typeof data.drawKey!=='string'||!data.drawKey||!Array.isArray(data.rows)||
      !Array.isArray(data.calendar)||data.revision<(this.#version??0))throw Error('source')
   const through=this.schedule.through
   const key=createHash('sha256').update(JSON.stringify(data)).digest('hex')
   if(this.#current?.key!==key||this.#current.through!==through||this.now()>=this.#recheck){
    const windows=this.schedule.windows(this.schedule.firstMs,through)
    const clock={next:Infinity}
    const slots=compileActivities(data,windows,this.now(),clock)
    this.#recheck=clock.next
    this.#data=data
    this.#current={through,revision:data.revision,slots,key}
    this.#version=data.revision
   }
   if(fresh)this.#next=this.now()+15000
  }catch{
   this.#data=this.#current=null
   this.#next=this.now()+30000
  }
  return this.#current
 }
}
