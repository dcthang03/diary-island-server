import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Talks} from '../Server/talks.mjs'
import '../Shared/world.mjs'

function fixture(){
 const frames=[],m={role:'resident',instanceId:'a',uid:'u',actor:{position:[0,0]}}
 const p={m,uid:'u',control:'seat',map:1,outdoors:true,token:'user',offers:{}}
 m.owner=p
 const n={users:0,instanceId:'b',actor:{id:'NPC',position:[0,1]},record:{id:'talk',version:2,talk:{distance:3,max:1}}}
 const world={map:{version:1},grid:{clear:()=>true},stop(){}}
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
