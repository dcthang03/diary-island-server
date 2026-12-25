import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Proximity,segments,field} from '../Server/proximity.mjs'
import {Talks} from '../Server/talks.mjs'
import {randomUUID} from 'node:crypto'
const settings={"enabled":true,"background":"#fffdf2","opacity":0.94,"text":"#223737","font":14,"width":260,"lines":4,"radius":18,"border":"#d7d3c7","stroke":1,"shadow":0.14,"offsetX":0,"offsetY":0,"tail":"dots","residentStyle":"regular","npcStyle":"regular","fadeIn":150,"fadeOut":300,"minMs":4000,"maxMs":12000,"speed":17,"queue":5,"segment":true,"public":true,"private":true,"frustum":true,"distance":20,"maxVisible":6,"interior":true,"floor":true,"avoid":true,"priority":true,"mode":"public","debug":false}
const camera={"lock":true,"dayLock":true,"nightLock":true,"login":3,"find":3,"smooth":true,"speed":14,"damping":1,"offsetX":0,"offsetY":0,"manualPan":true,"afterTeleport":true,"dayDefault":3,"dayMin":3,"dayMax":4,"nightDefault":3,"nightMin":3,"nightMax":4,"zoom":[1,1.618033988749895,2.618033988749895,4.23606797749979]}
function setup(){
 const members=new Map(),world={people:[],map:{version:'one'},grid:{types:[],index:()=>0,clear:()=>true}}
 const dep={getWorld:()=>world,members,human:()=>true,connected:p=>!p.closed,send:(p,msg)=>p.out.push(msg)}
 const feed=new Proximity(dep)
 feed.configure({island:'one',revision:1,camera,speech:settings})
 const add=(id,x)=>{const actor={id,position:[x,0],instanceId:id}
  world.people.push(actor)
  const m={uid:id,id,actor,instanceId:id}
  const p=m.owner={map:'one',social:true,m,speech:true,outdoors:true,control:randomUUID(),uid:id,out:[]}
  feed.viewport(p,{w:1920,h:1080,level:3,x:0,y:0})
  members.set(id,m);return m
 }
 const a=add('a',0),b=add('b',2),other=add('c',31),npc={actor:{position:[1,0],id:'npc',instanceId:'n'}}
 world.people.push(npc.actor)
 return {a,b,other,npc,feed,dep,world}
}
test('Observer enters before expiry, retains original deadline. Floor, interior, range and camera stay independent',()=>{
 const {a,b,other,feed}=setup(),s={m:a},p=other.owner
 feed.add(s,a.actor,'resident','Hi','public',1000);feed.tick(1000)
 assert.equal(p.out.length,0)
 assert.equal(b.owner.out[0].expiresAt,5000)
 other.actor.position=[4,0];p.outdoors=false;feed.tick(1200)
 p.outdoors=true;other.actor.interiorId='house';feed.tick(1300)
 other.actor.interiorId=null;other.actor.floorId=2;feed.tick(1400)
 assert.equal(p.out.length,0)
 other.actor.floorId=null;p.lens.level=4
 p.lens.w=310;p.lens.h=1920;other.actor.position=[18,-1]
 feed.tick(1600);assert.equal(p.out.length,0)
 other.actor.position=[2,2];feed.tick(3000)
 assert.equal(p.out[0].expiresAt,5000);assert.equal(p.out[0].startAt,1000)
 feed.tick(5100);assert.equal(feed.queues.size,0)
 assert.equal(p.out.length,1)
 p.map='other';feed.add(s,a.actor,'resident','outside','public',5300);feed.tick(5300)
 assert.equal(p.out.length,1)
})
test('Segment and time limits, bounded per-speaker queues, invalidation and debug',()=>{
 const {a,feed}=setup(),s={m:a}
 const long='Chào bạn! Đây là một câu trả lời dài từ NPC. '.repeat(35)
 const chunks=segments(long,settings)
 assert.equal(chunks.length,settings.queue)
 assert.ok(chunks.every(t=>t.split('\n').length<=4))
 const word='a'.repeat(200)
 assert.equal(segments(word,settings)[0],word)
 feed.add(s,a.actor,'resident',long,'public',1000)
 const q=[...feed.queues.values()][0]
 assert.equal(q.length,5)
 for(const [i,item] of q.entries()){
  assert.ok(item.expiresAt-item.startAt>=4000&&item.expiresAt-item.startAt<=12000)
  if(i)assert.equal(item.startAt,q[i-1].expiresAt)
 }
 for(let i=0;i<20;i++)feed.add(s,a.actor,'resident','next','public',1050)
 const burst=[...feed.queues.values()][0]
 assert.equal(burst.length,settings.queue)
 assert.ok(burst.at(-1).expiresAt<=1000+settings.queue*settings.maxMs)
 feed.end(s,1100);assert.equal([...feed.queues.values()][0].length,1)
 feed.configure({island:'one',camera,revision:2,speech:{...settings,debug:true}})
 feed.settings(a.owner);assert.equal(a.owner.out.at(-1).settings.debug,undefined)
 a.role='owner';feed.settings(a.owner);assert.equal(a.owner.out.at(-1).settings.debug,true)
 assert.equal(feed.queues.size,0)
 assert.ok(field(1920,1080,3,camera).halfW>field(1920,1080,4,camera).halfW)
})
test('SPEECH-01E.1 · NPC transcripts stream only to the initiator, both speakers are public without observer charges',async t=>{
 const {a,b,npc,feed,world,dep,other}=setup()
 const p=a.owner
 let calls=0,effects=0
 const talks=new Talks({...dep,speech:feed,world:()=>world,spirit:{effect:()=>effects++},actions:{clear(){}},project:{url:'https://fixture.invalid'}})
 talks.animate=()=>{};talks.valid=()=>true;talks.near=()=>true
 const s={m:a,n:npc,p,id:'session',seat:p.control,history:[{side:'me',text:'Old private'}],npc:'npc',settings:{},last:Date.now()}
 talks.sessions.set(a,s)
 t.mock.method(globalThis,'fetch',async()=>{
  calls++
  return new Response(['Hello',' all.'].map(delta=>JSON.stringify({delta})+'\n').join('')+'{"done":true}\n')
 })
 // Stored resident chat defaults must not affect NPC interactions.
 feed.cfg={...settings,mode:'private',private:false,frustum:false}
 other.actor.position=[18,-1]
 other.owner.lens.w=310
 other.owner.lens.level=4
 await talks.say(s,{text:'Welcome',retry:0,request:randomUUID()})
 feed.tick(Date.now()+100)
 assert.equal(calls,1);assert.equal(effects,1)
 assert.deepEqual(b.owner.out.map(e=>e.text).sort(),['Hello all.','Welcome'])
 assert.ok(b.owner.out.every(e=>e.type==='speech'&&e.visibility==='public'&&!e.participant))
 assert.equal(other.owner.out.length,0)
 assert.equal(p.out.filter(e=>e.event==='delta').length,2)
 assert.equal(p.out.filter(e=>e.type==='speech'&&e.kind==='npc').length,1)
 assert.ok(!JSON.stringify(b.owner.out).includes('Old private'))
 feed.queues.clear()
 feed.cfg={...settings,public:false,private:true}
 await talks.say(s,{text:'Welcome again',retry:0,request:randomUUID()})
 assert.equal(calls,2);assert.equal(effects,2)
 assert.equal(feed.queues.size,0,'No private fallback when public bubbles are disabled')
})
