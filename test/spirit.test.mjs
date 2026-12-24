import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Readable} from 'node:stream'
import {SpiritRoom,activity} from '../Server/spirits.mjs'
import {applySpirit} from '../Server/settings.mjs'

const wait=()=>new Promise(r=>setImmediate(r))
test('SPIRIT • seat, ticket, travel, interruption, completion and stale location',async()=>{
 const house=randomUUID(),site={remote:{id:house,version:1}},calls=[],frames=[]
 const a={position:[0,0],motion:{walkSpeed:1},command:0}
 const m={id:randomUUID(),actor:a,uid:randomUUID(),instanceId:randomUUID()}
 const p=m.owner={uid:m.uid,m,control:randomUUID(),token:'fixture',social:true,outdoors:true}
 const world={map:{list:[site]},nav:{door:()=>[9,9]},request(){a.command++;a.trip={};return true},stop(){a.trip=null}}
 const snapshot={version:1,band:{speed:1,playback:1,walking:true,running:true,interactions:true},energy:30,houses:[{house,revision:1,available:3}],
  config:{rules:{},energy:{maximum:100},reservoir:{placement:'center',interaction:true,enabled:true,distance:2},inhale:{enabled:true,duration:3,distance:2}}}
 async function claim(ticket,user){
  const req=Readable.from([JSON.stringify({ticket,user})])
  req.method='POST';req.headers={'content-type':'application/json'}
  let out
  await room.claim(req,(status,body)=>{out={status,body}})
  return out
 }
 const room=new SpiritRoom({members:new Map([[m.id,m]]),world:()=>world,actions:{settingsChanged(){}},
  send:(peer,f)=>{assert.equal(peer,p);frames.push(f)},mark(){},connected:()=>true,human:()=>true,
  sync:async(_,ticket)=>{
   assert.equal((await claim(ticket,randomUUID())).status,403)
   const {status,body}=await claim(ticket,m.uid)
   assert.equal(status,200)
   assert.equal((await claim(ticket,m.uid)).status,403)
   calls.push(body);return snapshot
  }})
 let now=Date.now()
 const cmd=(task,extra={})=>room.command(p,{task,house,request:randomUUID(),...extra},now+=400)
 room.step(now);await wait()
 assert.equal(calls.length,1)
 assert.equal(frames[0].snapshot.config.rules,undefined)
 cmd('inhale');assert.equal(frames.at(-1).error,'location')
 p.outdoors=false;cmd('inhale');assert.equal(frames.at(-1).error,'location')
 cmd('enter',{house:randomUUID()});assert.equal(frames.at(-1).error,'ownership')
 cmd('enter',{distance:0});assert.equal(frames.at(-1).error,'invalid')
 cmd('enter');assert.ok(a.trip);assert.equal(activity(m),'walking')
 room.step(now);assert.equal(room.atHome(m.spirit),false)
 a.position=[9,9];a.trip=null
 room.step(now);assert.equal(activity(m),'home')
 cmd('inhale');room.step(now)
 cmd('inhale');assert.equal(frames.at(-1).error,'busy')
 a.position=[0,0];room.step(now+5000)
 assert.equal(calls.length,1)
 a.position=[9,9];cmd('enter');cmd('inhale');room.step(now)
 m.spirit.home.job.began=Date.now()-3200
 room.step(now);await wait()
 assert.equal(calls.length,2);assert.equal(calls[1].task,'inhale')
 assert.equal(calls[1].inside,true);assert.equal(calls[1].distance,0)
 assert.ok(calls[1].seconds>=3)
 assert.equal(calls[1].amount,undefined)
 room.leave(m);await wait()
 assert.equal(calls.at(-1).leave,true)
})
test('SPIRIT • movement and CAR playback use the immutable base',()=>{
 const a={baseMotion:{walkSpeed:2,runSpeed:5},baseFps:{walk:20},atlas:{fps:24}}
 for(let i=0;i<3;i++)applySpirit(a,{speed:.6,playback:.5})
 assert.equal(a.motion.walkSpeed,1.2);assert.equal(a.motion.runSpeed,3);assert.equal(a.animationFps.walk,10)
 applySpirit(a,null);assert.equal(a.motion.walkSpeed,2);assert.equal(a.animationFps.walk,20)
})
