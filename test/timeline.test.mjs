import test from 'node:test'
import assert from 'node:assert/strict'
import {LightSchedule} from '../Server/light-schedule.mjs'
import {ActivitySource} from '../Server/activities.mjs'
import {timeline} from '../Server/timeline.mjs'
test('CLOCK-04AB · public projection, conflict, chance, revocation and read-only ranges',async()=>{
 let t=Date.parse('2026-12-31T15:23+07:00')
 const s=new LightSchedule('diary'),current=s.at(t),before=s.through
 const rule={day:[[50,75]],night:[],first:129,last:129,every:1,draw:'cycle',probability:100,days:[],except:[]}
 const card={icon:'ship',title:'Ship',description:'At port',location:'Pier',titleEn:'',locationEn:'',descriptionEn:'',fromMs:0,untilMs:0,private:'SECRET'}
 const row={id:'SECRET',name:'SECRET',target:'diary',linked:true,enabled:true,published:true,activityKey:'port',rule,priority:10,card}
 const data={drawKey:'SECRET',calendar:[],rows:[],islandId:'diary',revision:1}
 const src=new ActivitySource(s,async()=>data,()=>t)
 const query=async(start=t-3600000)=>timeline(new URL('https://room/island-timeline?fromMs='+start+'&toMs='+(start+86400000)),src,()=>t)
 for(const diff of [{published:false},{enabled:false},{archived:true},{linked:false},{card:{...card,icon:'url'}},
   {card:{...card,fromMs:t+86400000}},{card:{...card,untilMs:t}},{rule:{...rule,probability:99}},{}]){
  data.rows=[{...row,...diff}];data.revision++;t+=20000
  const [status,page]=await query()
  assert.equal(status,200)
  assert.equal(page.events.length,Object.keys(diff).length?0:1)
  assert.doesNotMatch(JSON.stringify(page),/SECRET|rule|private|probability|drawKey|target/)
 }
 const [a,b]=await Promise.all([query(),query(t)])
 assert.deepEqual(a[1].events,b[1].events)
 data.revision++;t+=20000;data.rows=[]
 assert.equal((await query())[1].events.length,0)
 assert.deepEqual((await query(before+60000))[1].phases,[])
 assert.equal(s.through,before)
 assert.equal(s.at(t),current)
 // Two possible seeds must not give observers a way to predict tomorrow's winner.
 const uncertain={...row,id:'hidden',priority:80,published:false,rule:{...rule,probability:50}}
 data.rows=[row,uncertain]
 data.revision++;t+=20000
 const prior=(await query())[1].events
 assert.deepEqual(prior,[])
 data.drawKey='different'
 data.revision++;t+=20000
 assert.deepEqual((await query())[1].events,prior)
})
