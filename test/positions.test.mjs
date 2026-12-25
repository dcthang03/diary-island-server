import assert from 'node:assert/strict'
import {test} from 'node:test'
import {World,build,prepare} from '../Shared/world.mjs'
import {Positions,checkSpot} from '../Server/positions.mjs'
import {Talks} from '../Server/talks.mjs'
import {tagMessage} from '../Server/messages.mjs'

test('04A · chuyển đúng lỗi ngân sách prompt từ Edge và giải phóng vé',async t=>{
 const talks=new Talks({project:{url:'https://example.test',publishableKey:'fixture'}})
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:'prompt_budget'},{status:409}))
 for(const op of ['open','say']){
  await assert.rejects(talks.edge({p:{token:'fixture'}},op,{}),/^Error: prompt_budget$/)
  assert.equal(talks.tickets.size,0)
 }
 assert.equal(tagMessage({type:'npcTalk',message:'Prompt và ngữ cảnh vượt ngân sách token của model. ICC đã dừng trước khi gọi AI.'}).code,'npc_pause')
 for(const code of ['billing','api_key','provider_budget','model','connection','pricing']){
  const safe=tagMessage({type:'npcTalk',code,final:true,text:'private',message:'private'})
  assert.equal(safe.code,'npc_pause')
  assert.equal(safe.text,safe.message)
  assert.doesNotMatch(JSON.stringify(safe),/private|OpenAI|Claude/)
 }
 assert.equal(tagMessage({type:'npcTalk',code:'access',message:'access'}).code,'access')
})

test('04L · lưới đảo, va chạm, hoãn di chuyển và phục hồi',async()=>{
 const world=new World(build(prepare([])),'test'),actor=world.captain
 const room={world,changed(){},actions:{clear(){}},rows:new Map(),api:{island:'island',npcWorld:async()=>({owner:false})}}
 const positions=new Positions(room,{}),m={actor,users:1}
 positions.load(m)
 const a=actor.position.slice()
 const target=world.options(2).find(p=>world.free(p,actor)&&dist(p,a)>2)
 assert.ok(target)
 assert.equal(checkSpot(world,m,[384,4,0]),'bounds')
 assert.equal(checkSpot(world,m,[383,383,0]),'blocked')
 assert.equal(checkSpot(world,m,[...target,16]),'bounds')
 await assert.rejects(positions.request('test',{op:'inspect',id:'test',version:1}),/owner/)
 const placement={scene:'OUTDOOR',current:[...target,15],home:[...a,8],spawn:[...a,4],revision:1}
 positions.load(m,placement)
 assert.deepEqual(actor.position,a)
 assert.equal(positions.state(m,true).waiting,'conversation')
 const other=world.add('resident',5,{name:'Other',model:'NPC_001'})
 other.position=target
 m.users=0;positions.flush(m)
 assert.equal(m.positionError,'occupied')
 world.remove(other);positions.flush(m)
 assert.deepEqual(actor.position,target)
 assert.equal(actor.direction,15)
 actor.position=a
 positions.load({actor},placement)
 assert.deepEqual(actor.position,target)
})

test('04L · chỉ phục hồi cửa sổ đúng chủ, không phát vé mở đầu lần nữa',()=>{
 const frames=[],m={uid:'u',instanceId:'i'},p={m,offers:{n:{allowed:true,session:'session'}},uid:'u',control:'new',outdoors:true,map:'v'}
 m.owner=p
 const n={actor:{id:'npc'},record:{version:1,talk:{}}}
 const talks=new Talks({send:(_,frame)=>frames.push(frame),connected:()=>true,human:()=>true,
  world:()=>({map:{version:'v'}}),room:()=>({rows:new Map([['n',n]])})})
 m.role='owner'
 talks.sessions.set(m,{p,m,n,instance:'i',npc:'n',version:1,id:'session',phase:'CONVERSATION_ACTIVE',history:[{text:'Hi'}]})
 talks.suspend(m);talks.resume({...p,uid:'other'})
 assert.equal(frames.length,0)
 talks.resume(p)
 assert.equal(frames[0].event,'restore')
 assert.equal(frames[0].history.length,1)
 assert.equal(talks.tickets.size,0)
})
