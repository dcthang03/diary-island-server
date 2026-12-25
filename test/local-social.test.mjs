import test from 'node:test'
import assert from 'node:assert/strict'
import {LocalSocial,defaults,cleanLocal,topic,validLocal,candidate} from '../Server/local-social.mjs'
function fixture(config={}){
 let now=100000
 const calls=[],messages=[],sent=[]
 const actor=(id,x)=>({id,position:[x,0],instanceId:id})
 const n=(id,x)=>({record:{id,talk:{distance:15},mode:'HYBRID'},actor:actor(id,x)})
 const a=n('npc_001',3),b=n('npc_002',5)
 const m={uid:'resident',actor:actor('resident',0)},p={m,control:'s',speech:true,social:true,outdoors:true,offers:{npc_001:{allowed:true,billing:'FREE'},npc_002:{allowed:true,billing:'FREE'}}}
 m.owner=p
 const world={grid:{clear:()=>true}},room={socialConfig:{config:{...defaults,enabled:true,pilot:['npc_001','npc_002'],...config}},socialGood:now,rows:new Map([[a.record.id,a],[b.record.id,b]])}
 const social=new LocalSocial({world:()=>world,room:()=>room,members:()=>[m],speech:{cfg:{enabled:true,public:true},active:x=>x===m,add:(...args)=>messages.push(args)},talks:{ambient:async(...args)=>{calls.push(args);return true},end:()=>{}},send:(_p,f)=>sent.push(f)})
 return {a,b,m,p,world,room,social,messages,calls,sent,say:(text,ai=false,dt=0,language='en')=>social.say(p,{op:'localChat',text,ai,seq:1,language},now+=dt),step:(dt=0)=>social.step(now+=dt)}
}
test('config validation, clean text, greeting match is not broad',()=>{
 assert.ok(validLocal(defaults));assert.ok(!validLocal({...defaults,radius:100}));assert.ok(!validLocal({...defaults,pilot:['npc_001','npc_001']}));
 assert.equal(cleanLocal('  hello\u202e  '),'hello');assert.equal(cleanLocal('a'.repeat(241)),'');assert.equal(topic('hello!'),'greeting');assert.equal(topic('Hello, where is the port?'),null)
})
test('nearby resident messages public; only closest NPC replies; greetings never call AI',async()=>{
 const x=fixture();await x.say('Hello',true)
 assert.equal(x.messages.length,2);assert.equal(x.messages[0][1],x.m.actor);assert.equal(x.messages[1][1],x.a.actor);assert.equal(x.messages[1][4],'public');assert.equal(x.calls.length,0)
})
test('pilot scope, permission, sleep, takeover, wall, and distance',()=>{
 const x=fixture(),c={...defaults,pilot:['npc_001']}
 assert.equal(candidate(x.room.rows,x.m,c,x.world,null,x.p.offers),x.a)
 x.a.record.takeover=true;assert.equal(candidate(x.room.rows,x.m,c,x.world,null,x.p.offers),undefined)
 x.a.record.takeover=false;x.a.life={activityId:'sleep'};assert.equal(candidate(x.room.rows,x.m,c,x.world,null,x.p.offers),undefined)
 x.a.life=null;x.a.actor.position=[50,0];assert.equal(candidate(x.room.rows,x.m,c,x.world,null,x.p.offers),undefined)
 x.a.actor.position=[3,0];x.world.grid.clear=()=>false;assert.equal(candidate(x.room.rows,x.m,c,x.world,null,x.p.offers),undefined)
 x.world.grid.clear=()=>true;x.p.offers.npc_001.allowed=false;assert.equal(candidate(x.room.rows,x.m,c,x.world,null,x.p.offers),undefined)
})
test('AI opt-in only; paid wallet routes are not auto charged',async()=>{
 const x=fixture();await x.say('Where is the harbour?');assert.equal(x.calls.length,0)
 await x.say('Where is the harbour?',true,4000);assert.equal(x.calls.length,1)
 await x.say('Another question?',true,4000);assert.equal(x.calls.length,1)
 x.p.offers.npc_001.billing='PAID';await x.say('A new question?',true,13000);assert.equal(x.calls.length,1)
})
test('duplicate and rate limit; fail closed if config disabled',async()=>{
 const x=fixture({maxMessages:2});await x.say('Hello');await x.say('Hello',false,20);await x.say('bye',false,20);assert.equal(x.sent.at(-1).code,'rate');assert.equal(x.messages.length,2)
 x.room.socialConfig.config.enabled=false;await x.say('Hello',false,10000);assert.equal(x.sent.at(-1).code,'unavailable')
})
test('group dialogue requires two NPCs; does not use AI',()=>{
 const x=fixture();x.step();assert.equal(x.messages.length,2);assert.equal(x.social.stats.groups,1);assert.equal(x.calls.length,0)
 const y=fixture({pilot:['npc_001']});y.step();assert.equal(y.messages.length,0)
})
