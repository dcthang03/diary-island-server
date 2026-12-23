import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ActionRoom,actionCatalog,elapsed} from '../Server/actions.mjs'
import {clips} from './fixtures/actions.mjs'

function setup(){
 const settings={current:{rules:new Map()},personal:new Map()}
 const car={characterId:'test',assetVersion:3,status:'published',visibility:'members',animations:clips('test')}
 const actor={id:'r1',instanceId:'instance',characterId:'test',car,position:[3,8],direction:14,trip:{}}
 const m={actor,id:'member',instanceId:actor.instanceId,controller:'Human'}
 const p=m.owner={m,actions:true,outdoors:true}
 const room=new ActionRoom(()=>({stop:a=>{a.trip=null}}),()=>settings,()=>{})
 room.catalog(m)
 const start=(actionKey,now=1000,catalog=m.actionToken)=>room.command(p,{op:'actionStart',actionKey,catalog},now)
 const stop=(now,id=m.action.actionInstanceId)=>room.command(p,{op:'actionStop',actionInstanceId:id},now)
 return {room,m,p,settings,car,actor,start,stop}
}

test('NPC-4J · chỉ nhận hành động cá nhân đủ atlas, không nhận khóa trùng, hệ thống hay bản nháp',()=>{
 const {car}=setup(),base=car.animations[3]
 assert.deepEqual([...actionCatalog(car).keys()],['wave','dance','clap','rest'])
 for(const patch of [{characterId:'other'},{enabled:false},{directions:8},{status:'draft'},{animationCategory:'system'},
  {animationCategory:'transition'},{animationCategory:'interaction'},{animationKey:'internal_step'},
  {metadata:{format:'car-atlas-v1',action:{enabled:false}}},{frameCount:0},{duration:99},{assetVersion:0},
  {pages:[]},{pages:[{path:'page.webp'}]},{checksum:'bad'},{spriteJsonUrl:''}]){
  assert.equal(actionCatalog({...car,animations:[{...base,...patch}]}).size,0,JSON.stringify(patch))
 }
 assert.equal(actionCatalog({...car,animations:[base,base]}).size,0)
})

test('NPC-4J · ICC giữ pha, ưu tiên cá nhân, tính lại thời hạn và giữ chân khi phát',()=>{
 const {m,settings,room,start,actor}=setup()
 settings.current.rules.set('global|',{playback:.5})
 start('wave')
 const s=m.action
 assert.equal(s.state,'STARTING')
 assert.equal(s.endsAt,2080)
 room.step(1180)
 assert.equal(s.state,'PLAYING')
 const pos=elapsed(s,1280)
 settings.personal.set(m.id,{rules:new Map([['global|wave',{playback:1.5}],['member:member|wave',{playback:2,movementSpeed:8}]])})
 room.settingsChanged(1280)
 assert.equal(s.startedAt,1080)
 assert.equal(elapsed(s,1280),pos)
 assert.equal(s.endsAt,1480)
 assert.equal(s.playbackSpeed,2)
 assert.equal(s.movementSpeed,0)
 assert.deepEqual(actor.position,[3,8])
 assert.equal(actor.direction,14)
 room.step(1410)
 assert.equal(s.state,'FINISHING')
 room.step(1480)
 assert.equal(m.action,null)
 assert.equal(room.active.size,0)
})

test('NPC-4J · vòng khóa chờ hết chu kỳ và không cho thay hành động',()=>{
 const {m,start,stop,room}=setup()
 start('rest')
 room.step(5120)
 assert.equal(start('clap',5120),'locked')
 assert.equal(stop(5120),undefined)
 assert.equal(m.action.endsAt,5580)
 assert.equal(stop(5140),'locked')
 room.step(5580)
 assert.equal(m.action,null)
})

test('NPC-4J · thu hồi CAR, loại phiên cũ và lệnh dừng đến muộn',()=>{
 const {m,room,actor,start,stop,car}=setup(),token=m.actionToken
 assert.equal(start('run'),'unavailable')
 assert.ok(actor.trip)
 start('dance')
 const old=m.action.actionInstanceId
 assert.equal(start('wave',1150),'rate')
 assert.equal(start('wave',1250),undefined)
 assert.equal(stop(1260,old),'stale')
 assert.equal(m.action.actionKey,'wave')
 car.animations.find(c=>c.animationKey==='wave').enabled=false
 room.catalog(m)
 assert.equal(m.action,null)
 assert.equal(start('wave',1600,token),'stale')
 assert.equal(start('wave',1600),'unavailable')
 start('dance',1800)
 stop(1900)
 assert.equal(m.action.state,'CANCELLED')
 room.step(1901)
 assert.equal(m.action,null)
})
