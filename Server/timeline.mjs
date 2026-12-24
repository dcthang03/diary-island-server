import {createHash} from 'node:crypto'
const day=86400000
const icons=new Set(['ship','market','lantern','fire','fish','star','music','flag'])
const fields=['title','description','location','titleEn','descriptionEn','locationEn']

function project(hit,now){
 const {row,startMs,endMs,cycleNumber}=hit
 const card=row.card
 if(!row.published||!row.enabled||row.archived||!row.linked||!card||!icons.has(card.icon)||
    !Number.isSafeInteger(card.fromMs)||!Number.isSafeInteger(card.untilMs)||
    now<card.fromMs||card.untilMs&&now>=card.untilMs||
    row.rule.probability<100&&startMs>now)return null
 const id=createHash('sha256').update(row.id+'/'+startMs).digest('hex').slice(0,32)
 const event={id,startMs,endMs,cycleNumber,icon:card.icon}
 for(const k of fields){
  if(typeof card[k]!=='string'||card[k].length>(k.startsWith('description')?480:96))return null
  event[k]=card[k]
 }
 return event
}

export async function timeline(url,source,now=Date.now){
 const {searchParams:q}=url,s=source.schedule
 if(q.has('islandId')&&q.get('islandId')!==s.id)return [403]
 for(const k of q.keys()){
  if(!['fromMs','toMs','islandId'].includes(k)||q.getAll(k).length!==1)return [400]
 }
 if(!['fromMs','toMs'].every(k=>/^[1-9][0-9]{0,14}$/.test(q.get(k))))return [400]
 const from=Number(q.get('fromMs')),to=Number(q.get('toMs'))
 if(to<=from||to-from>2*day)return [400]
 const snapshot=await source.snapshot(),serverTime=now()
 const {through,firstMs}=s
 const clip=t=>Math.min(through,Math.max(firstMs,t))
 const fromMs=clip(from),toMs=clip(to)
 const phases=s.windows(fromMs,toMs)
 const events=[]
 if(snapshot){
  for(const hit of snapshot.slots){
   if(hit.startMs>=toMs||hit.endMs<=fromMs)continue
   const item=project(hit,serverTime)
   if(item)events.push(item)
  }
 }
 return [200,{islandId:s.id,serverTime,fromMs,toMs,firstMs,throughMs:through,version:1,
  revision:snapshot?.revision??null,available:!!snapshot,phases,events}]
}
