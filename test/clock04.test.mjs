import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {LightSchedule} from '../Server/light-schedule.mjs'
import {IslandClock} from '../Server/island-clock.mjs'
import {Talks} from '../Server/talks.mjs'

const start=Date.UTC(2026,11,1),day=86400000

test('CLOCK-04 · first local morning, half-open boundaries and unavailable schedule',()=>{
 const s=new LightSchedule('diary')
 for(const [local,phase,cycle] of [
  ['06:59:59.999',undefined,undefined],['07:00:00.000','DAY',1],
  ['09:57:00.000','NIGHT',1],['12:50:59.999','NIGHT',1],
  ['12:51:00.000','DAY',2],['15:58:00.000','NIGHT',2]
 ]){
  const t=Date.parse('2026-12-01T'+local+'+07:00'),light=s.at(t)
  assert.equal(light?.phase,phase)
  assert.equal(light?.cycleNumber,cycle)
  assert.equal(s.cycleAt(t),cycle??null)
 }
 assert.equal(new LightSchedule('diary',{limit:0,log:()=>{}}).at(start),null)
})

test('CLOCK-04 · independently count DAY starts over 400 days and match CLOCK-03 v1 byte for byte',()=>{
 const s=new LightSchedule('diary'),cold=new LightSchedule('diary'),hash=createHash('sha256')
 cold.at(start+399*day)
 let count=0,cycles=0,last=null
 for(let t=start;t<start+400*day;){
  const l=s.at(t)
  if(l.phase==='DAY')cycles++
  assert.ok(Object.isFrozen(l))
  assert.equal(l.cycleNumber,cycles)
  assert.equal(l.startMs,t)
  assert.deepEqual(s.at(t-1),last)
  assert.deepEqual(s.at(t+1),l)
  assert.deepEqual(cold.at(t),l)
  const {cycleNumber,...v1}=l
  hash.update(JSON.stringify(v1))
  last=l;t=l.endMs;count++
 }
 // b3f6c0e, JSON of each entire v1 window in chronological order, including next.
 assert.equal(hash.digest('hex'),'78d5a97a5f544fac3c84beaeeef92b1677c7cdb1f76c9209f7289e3e1935c973')
 assert.deepEqual([count,cycles],[3353,1677])
 console.log('CLOCK-04 · 3353 windows, 1677 DAY starts, identical CLOCK-03 v1 digest')
})

test('CLOCK-04 · full, delta, resume, CLOCK-01 edit and read-only historical lookup',async()=>{
 let t=start,rev=1
 const room=new IslandClock('diary',async()=>({islandId:'diary',realAnchorAt:start,
  gameAnchorMs:rev*day,realHoursPerGameDay:6,paused:true,lightingMode:'AUTO',lightingOverride:null,
  starts:[300,420,1020,1200],transitionDuration:25,revision:rev,updatedAt:start}),()=>{},()=>t)
 await room.refresh()
 const peer={}
 for(const cycle of [1,1,2,2,3]){
  const packet=room.forPeer(peer,t,false)
  assert.equal(packet.light.cycleNumber,cycle)
  assert.equal(room.forPeer(peer,t,false),undefined)
  assert.deepEqual(room.forPeer(peer,t,true),packet)
  assert.deepEqual(room.forPeer({},t,false),packet)
  assert.equal(room.snapshot().light,packet.light)
  const s=room.schedule,through=s.through
  assert.equal(s.cycleAt(start),1)
  assert.equal(s.cycleAt(through),null)
  assert.equal(s.through,through)
  assert.equal(s.at(t),packet.light)
  t=packet.light.endMs
 }
 const before=room.snapshot()
 rev++
 await room.refresh()
 assert.notEqual(room.snapshot().gameTotalMs,before.gameTotalMs)
 assert.equal(room.snapshot().light,before.light)
 room.stop()
})

test('CLOCK-04 · Christmas Eve in Vietnam, one trusted reading per NPC open/say',async()=>{
 const session={m:{uid:'u'},inflight:{request:'r'}}
 const actual=new LightSchedule('diary').at(Date.parse('2026-12-24T21:00+07:00'))
 assert.equal(actual.phase,'DAY')
 for(const light of [actual,null,{phase:'DAY',cycleNumber:0}]){
  let reads=0
  const talks=new Talks({valid:()=>true,near:()=>true,light:()=>{reads++;return light}})
  for(const op of ['open','say']){
   talks.tickets.set('t',{s:session,until:Date.now()+10000,task:{op,request:'r',place:{area:'Port',cycleNumber:99}}})
   const req=Object.assign([JSON.stringify({ticket:'t',user:'u',cycleNumber:999})],
    {method:'POST',headers:{'content-type':'application/json'}})
   let result
   await talks.claim(req,(status,task)=>{result={status,task}})
   assert.equal(result.status,200)
   assert.equal(result.task.place.cycleNumber,light===actual?actual.cycleNumber:undefined)
   assert.equal(result.task.place.islandLight,light?.phase)
   assert.equal(result.task.place.scenery,light?'Trên đảo đang sáng':undefined)
   assert.equal(result.task.realWorld,undefined)
   assert.equal(result.task.place.area,'Port')
  }
  assert.equal(reads,2)
 }
})
