import test from 'node:test'
import assert from 'node:assert/strict'
import {LightSchedule} from '../Server/light-schedule.mjs'
import {IslandClock} from '../Server/island-clock.mjs'
import {Talks} from '../Server/talks.mjs'

const start=Date.parse('2026-12-21T00:00:00+07:00'),day=86400000,m=60000
const cfg={islandId:'diary',realAnchorAt:start,gameAnchorMs:0,realHoursPerGameDay:6,
 paused:true,lightingMode:'AUTO',lightingOverride:null,starts:[300,420,1020,1200],
 transitionDuration:25,revision:3,updatedAt:start}

test('CLOCK-03 · all 1440 slots on 400 days, rolling 91 days, 5 minute separation and stable prefix',()=>{
 const island=process.env.CLOCK03_TEST_ISLAND||'diary'
 const a=new LightSchedule(island),b=new LightSchedule(island)
 b.at(start+399*day)
 const seen=[],lengths=new Set(),pairs=new Set()
 let phase,prior,checks=0,strong=0,total=0,count=0
 for(let d=0;d<400;d++){
  const row=new Uint16Array(1440)
  for(let j=0;j<1440;j++){
   const t=start+d*day+j*m
   const current=a.at(t)
   if(phase?.startMs!==current.startMs){
    if(phase){
     assert.equal(phase.endMs,current.startMs)
     assert.notEqual(current.phase,phase.phase)
     assert.equal(current.endMs,phase.next[0])
    }
    const n=(current.endMs-current.startMs)/m
    assert.ok(Number.isInteger(n)&&n>=150&&n<=195)
    assert.equal(current.startMs%m,0)
    lengths.add(n);count++;total+=n
    if(current.phase==='NIGHT'&&prior)pairs.add(n+prior)
    prior=n;phase=current
    assert.deepEqual(current,b.at(t))
    assert.deepEqual(a.at(current.endMs-1),current)
    const next=a.at(current.endMs)
    assert.deepEqual(next,a.at(current.endMs+1))
    assert.equal(next.startMs,current.endMs)
   }
   const wait=(current.endMs-t)/m
   if(wait<1||wait>195||!Number.isInteger(wait))assert.fail('invalid countdown')
   row[j]=wait
   for(let k=1;k<=Math.min(d,91);k++){
    const delta=Math.abs(seen[d-k][j]-wait),strict=k<=7||k%7===0
    if(delta<(strict?5:1))assert.fail(JSON.stringify({d,j,k,delta}))
    checks++;if(strict)strong++
   }
  }
  seen.push(row)
  if([0,89,90,91,181,182,399].includes(d)){
   const cold=new LightSchedule(island)
   assert.deepEqual(cold.at(start+d*day),a.at(start+d*day))
   assert.ok(cold.through>=start+(d+91)*day)
  }
 }
 assert.ok(pairs.size>20)
 assert.equal(lengths.size,46)
 assert.ok(Math.abs(total/count*2-345)<5)
 console.log({checks,strong,phases:count,meanCycle:total/count*2,at20:[90,91,92,182,183].map(d=>[d,seen[d-1][1200]])})
})

test('CLOCK-03 · a failed refill preserves published boundaries and backs off',()=>{
 const errors=[],s=new LightSchedule('test',{log:(...e)=>errors.push(e)})
 const first=s.at(start),end=s.through
 s.limit=0
 assert.ok(s.at(end-day))
 assert.equal(s.through,end)
 assert.deepEqual(s.at(start),first)
 assert.ok(s.at(end-day+m))
 assert.equal(errors.length,1)
 assert.equal(s.at(end),null)
 s.limit=40000
 assert.ok(s.at(end+6*m))
 assert.deepEqual(s.at(start),first)
})

test('CLOCK-03 · revision stays fixed across midnight, a sleeping room, rollover and reconnect',async()=>{
 let t=Date.parse('2026-12-31T23:59:59.999+07:00'),changes=0
 const room=new IslandClock('diary',async()=>cfg,()=>changes++,()=>t)
 await room.refresh()
 const peer={},a=room.forPeer(peer,t,false)
 assert.equal(a.localDate,'2026-12-31')
 assert.equal(room.snapshot(t+1).localDate,'2027-01-01')
 assert.equal(room.forPeer(peer,t,false),undefined)
 assert.deepEqual(room.forPeer(peer,t,true),a)
 assert.equal(a.light.next.length,4)
 assert.ok(!JSON.stringify(a).includes('seed'))
 t=a.light.endMs
 room.poll(t)
 const b=room.forPeer(peer,t,false)
 assert.ok(changes>=2)
 assert.equal(b.revision,a.revision)
 assert.equal(b.gameTotalMs,a.gameTotalMs)
 assert.notEqual(b.light.phase,a.light.phase)
 assert.equal(b.light.startMs,t)
 assert.equal(b.light.endMs,a.light.next[0])
 t+=210*day
 room.poll(t)
 const wake=room.forPeer(peer,t,false)
 assert.deepEqual(wake.light,new LightSchedule('diary').at(t))
 room.stop()
})

test('CLOCK-03 · real Christmas night can have DAY scenery on a trusted Talk ticket',async()=>{
 const session={m:{uid:'u'},inflight:{request:'r'}}
 const talks=new Talks({valid:()=>true,near:()=>true,light:()=>({phase:'DAY'})})
 for(const op of ['open','say']){
  talks.tickets.set('t',{s:session,until:Date.now()+1000,task:{op,request:'r',place:{scene:'OUTDOOR',area:'Thương cảng'}}})
  const req=Object.assign([JSON.stringify({ticket:'t',user:'u'})],{method:'POST',headers:{'content-type':'application/json'}})
  let received
  await talks.claim(req,(status,task)=>{received={status,task}})
  {const {status,task}=received
   assert.equal(status,200)
   assert.equal(task.place.islandLight,'DAY')
   assert.equal(task.place.area,'Thương cảng')
   assert.equal(task.realWorld,undefined)
  }
  assert.equal(talks.tickets.size,0)
 }
})
