import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Talks} from '../Server/talks.mjs'
import '../Shared/world.mjs'

function fixture(){
 const frames=[],m={role:'resident',instanceId:'a',uid:'u',actor:{position:[0,0]}}
 const p={m,uid:'u',control:'seat',map:1,outdoors:true,token:'user',offers:{}}
 m.owner=p
 const n={users:0,instanceId:'b',actor:{id:'NPC',position:[0,1]},record:{id:'talk',version:2,talk:{distance:3,max:1}}}
 const world={map:{version:1},grid:{clear:()=>true,types:[],index:()=>0},stop(){}}
 const api={talk:{allowed:true,billing:'FREE',key:'private',instructions:'private'}}
 const talks=new Talks({world:()=>world,room:()=>({rows:new Map([['talk',n]])}),
  human:()=>true,connected:()=>true,actions:{clear(){}},mark(){},send:(_,f)=>frames.push(f),
  access:async token=>{assert.equal(token,p.token);return api}})
 const start=extra=>{m.lastTalk=0;return talks.command(p,{task:'start',target:'NPC',targetInstance:'b',targetVersion:2,...extra})}
 return {frames,p,n,m,api,talks,start}
}
test('05 · resident seat, duplicate open, revoke while active, stale restore',async()=>{
 const {p,m,n,api,talks,start,frames}=fixture()
 await start({role:'owner'})
 assert.equal(n.users,0)
 await Promise.all([start(),start()])
 assert.equal(n.users,1)
 assert.deepEqual(p.offers.talk,{allowed:true,billing:'FREE',session:null})
 const session=talks.sessions.get(m)
 assert.equal(talks.valid(session),true)
 session.phase='CONVERSATION_ACTIVE'
 api.talk.session=session.id
 await talks.refresh(p)
 talks.suspend(m)
 talks.resume(p)
 assert.equal(frames.at(-1).event,'restore')
 api.talk.allowed=false
 await talks.refresh(p)
 assert.equal(n.users,0)
 assert.equal(talks.sessions.size,0)
 assert.equal(frames.at(-1).phase,'IDLE')
 talks.resume(p)
 await start()
 assert.equal(frames.at(-1).event,'problem')
})
test('05 · missing projection fails closed, paid offer version, empty wallet and busy NPC',async()=>{
 const {api,talks,start,frames,n,p}=fixture()
 api.talk={allowed:true,billing:'PAID',price:{version:4,method:'METERED',markup:'hidden'},paid:'0',maximum:'1',available:'0'}
 await start({offer:3})
 assert.match(frames.at(-1).message,/xác nhận/)
 await start({offer:4})
 assert.match(frames.at(-1).message,/Số dư/)
 api.talk.available='0.10000000'
 n.users=1
 await start({offer:4})
 assert.match(frames.at(-1).message,/bận/)
 assert.equal(p.offers.talk.price.markup,undefined)
 n.users=0
 talks.access=async()=>{throw Error('network')}
 await start({offer:4})
 assert.equal(n.users,0)
 assert.deepEqual(p.offers,{})
})

test('NPC-06 · diagnostic messages stay in ICC for owners and residents',()=>{
 const talks=new Talks({})
 for(const role of ['owner','resident','manager'])for(const code of ['billing','provider_budget','api_key','model','provider_rate','timeout','accounting','parameters']){
  assert.match(talks.error({m:{role},language:'vi'},code),/^Xin lỗi/)
  assert.match(talks.error({m:{role},language:'en'},code),/talk later/)
 }
})

test('DIALOGUE-01 · one public static opening, no new Edge or Spirit calls',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {talks,start,m,frames,n}=fixture()
 await start()
 const s=talks.sessions.get(m),plan={greeting:'Ahoy!',greetingId:'00900000-0000-4000-8000-000000000001',delay:730}
 s.phase='CONVERSATION_ACTIVE';s.history=[]
 const bubbles=[]
 talks.speech={add:(...args)=>bubbles.push(args)}
 talks.spirit={effect(){assert.fail('Static greeting consumed Spirit')}}
 talks.edge=()=>assert.fail('Static timer called Edge')
 talks.scheduleGreeting(s,plan)
 talks.scheduleGreeting(s,plan)
 t.mock.timers.tick(729)
 assert.equal(s.history.length,0)
 t.mock.timers.tick(1)
 assert.equal(frames.at(-1).event,'greeting')
 assert.equal(frames.at(-1).greeting,'Ahoy!')
 assert.equal(s.delivered,plan.greetingId)
 assert.equal(frames.at(-1).greetingId,undefined)
 talks.scheduleGreeting(s,plan)
 t.mock.timers.tick(5000)
 assert.deepEqual(s.history,[{side:'npc',text:'Ahoy!'}])
 assert.deepEqual(bubbles,[[s,n.actor,'npc','Ahoy!','public']])
 assert.equal(n.users,1)
})
test('DIALOGUE-01 · first message, suspend, revoke, distance, end and silent plan all cancel',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 for(const action of ['say','suspend','end','revoke','move','silent']){
  const {talks,start,m,frames,p,n}=fixture()
  await start()
  const s=talks.sessions.get(m),calls=[]
  s.phase='CONVERSATION_ACTIVE';s.history=[]
  talks.scheduleGreeting(s,{delay:500,greeting:action==='silent'?'':'Ahoy!',greetingId:'00900000-0000-4000-8000-000000000001'})
  if(action==='end')talks.end(m)
  if(action==='suspend')talks.suspend(m)
  if(action==='move')n.actor.position=[10,10]
  if(action==='revoke')p.offers={}
  if(action==='say'){
   talks.animate=()=>{}
   talks.edge=async(_s,op)=>{calls.push(op);s.inflight.answer='Hi'}
   await talks.say(s,{text:'Hello',request:'request'})
  }
  t.mock.timers.tick(1000)
  assert.equal(frames.some(f=>f.event==='greeting'),false,action)
  assert.equal(s.delivered,undefined)
  assert.deepEqual(calls,action==='say'?['say']:[])
 }
})

test('SPEECH-01E.1 · stale private draft and old retries fail closed, restore stays participant-only',async()=>{
 const {talks,start,m,p,frames}=fixture()
 await start()
 const s=talks.sessions.get(m),request='00900000-0000-4000-8000-000000000002'
 s.phase='CONVERSATION_ACTIVE';s.history=[{side:'me',text:'Prior message'}]
 p.offers.talk.session=s.id
 talks.speech={add:()=>assert.fail('Replayed a private message')}
 talks.say=()=>assert.fail('Admitted an outdated draft')
 const draft={task:'say',session:s.id,request,text:'Prior message',retry:0}
 await talks.command(p,{...draft,visibility:'private'})
 assert.equal(frames.at(-1).event,'problem')
 s.retry={id:request,text:draft.text,mode:'private'}
 await talks.command(p,{...draft,retry:1})
 assert.equal(frames.at(-1).event,'problem')
 talks.resume(p)
 assert.equal(frames.at(-1).event,'restore')
 assert.deepEqual(frames.at(-1).history,s.history)
})
