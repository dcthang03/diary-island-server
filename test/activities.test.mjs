import test from 'node:test'
import assert from 'node:assert/strict'
import {LightSchedule} from '../Server/light-schedule.mjs'
import {compileActivities,ActivitySource} from '../Server/activities.mjs'

const t=Date.parse('2026-12-31T15:23+07:00'),s=new LightSchedule('diary')
const live=s.at(t),end=s.through,mm=60000
const windows=s.windows(live.startMs,end)
const rule={day:[[0,100]],night:[],first:1,every:1,last:0,days:[],from:'',to:'',holiday:'',except:[],probability:100,draw:'phase'}
const row={id:'b',target:'diary',linked:true,enabled:true,activityKey:'ship',priority:1,rule}
const source={revision:1,islandId:'diary',calendar:[],rows:[row],drawKey:'fixture'}
const run=(rows,phases=windows.slice(0,5))=>compileActivities({...source,rows},phases)
test('CLOCK-05 · public lookups never extend or move live light',()=>{
 assert.equal(s.windows(end,end+1e9).length,0)
 assert.equal(s.through,end)
 assert.equal(s.at(t),live)
 for(const [time,phase,n] of [['12:58','NIGHT',128],['14:33','NIGHT',128],['15:53','NIGHT',128],
  ['16:07:59.999','NIGHT',128],['16:08','DAY',129],['19:16','NIGHT',129]]){
  const ms=Date.parse('2026-12-31T'+time+'+07:00')
  const [p]=s.windows(ms,ms+1)
  assert.equal(p.phase,phase)
  assert.equal(p.cycleNumber,n)
 }
 const midnight=Date.parse('2027-01-01T00:00+07:00')
 assert.equal(s.cycleAt(midnight),130)
 assert.equal(s.cycleAt(midnight-1),130)
})
test('CLOCK-05 · percentages, weekly filters, exceptions, linked holiday, priority and ties',()=>{
 const p=windows[1],a={...row,id:'a',rule:{...rule,day:[[10,40],[80,100]],first:129,every:5,days:[4]}}
 const out=run([row,a])
 assert.deepEqual(out.slice(0,4).map(s=>s.row.id),['b','a','b','a'])
 assert.equal(out[1].startMs,p.startMs+188*mm*.1)
 assert.equal(out[1].endMs,p.startMs+188*mm*.4)
 assert.deepEqual(run([a,row]),out)
 assert.equal(run([a,{...row,priority:2}])[0].endMs,p.endMs)
 assert.equal(run([{...row,archived:true},{...row,enabled:false},{...row,linked:false}]).length,0)
 const h={...a,rule:{...a.rule,holiday:'h'}}
 assert.equal(run([h]).length,0)
 const date='2026-12-31'
 assert.equal(compileActivities({...source,rows:[h],calendar:[{id:'h',first:date,last:date}]},windows.slice(0,4)).length,2)
 assert.equal(run([{...a,rule:{...a.rule,except:[date]}}]).length,0)
 const continuous={...row,rule:{...rule,night:[[0,100]],to:date}}
 assert.equal(run([continuous]).length,1)
 assert.equal(run([continuous])[0].endMs,Date.parse('2026-12-31T17:00Z'))
})
test('CLOCK-05 · stable probability and source outage fail closed',async()=>{
 const chance={...row,rule:{...rule,probability:25}}
 const slots=run([chance],windows)
 assert.ok(slots.length>0&&slots.length<run([row],windows).length)
 assert.deepEqual(run([{...chance,name:'new'}],windows).map(h=>h.startMs),slots.map(h=>h.startMs))
 assert.equal(run([{...chance,rule:{...rule,probability:0}}]).length,0)
 let now=t,reads=0,db=source
 const feed=new ActivitySource(s,async()=>{reads++;return db},()=>now)
 const [a,b]=await Promise.all([feed.snapshot(),feed.snapshot()])
 assert.equal(reads,1);assert.equal(a,b)
 now+=20000;db={...db,islandId:'other'}
 assert.equal(await feed.snapshot(),null)
 now+=31000;db=null
 assert.equal(await feed.snapshot(),null)
})
