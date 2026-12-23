import test from 'node:test'
import assert from 'node:assert/strict'
import {LiveSettings,validateSettings,configure,resolveAction} from '../Server/settings.mjs'
import {banks,makeCaptain} from '../Shared/world.mjs'

test('ICC • kiểm tra giới hạn, ưu tiên từng trường và khôi phục tốc độ gốc',()=>{
 const a=makeCaptain(0,banks.get('NPC_001').atlas)
 const value={version:1,island:'isle',hasMembers:false,rules:[]}
 const snapshot=rules=>validateSettings({...value,rules},'isle')
 for(const row of [{movement:.01},{movement:1.03},{movement:5.05},{playback:3.05},{playback:0},{playback:'1'},{movement:1,activity:'idle'},{target:'member:other',movement:1}]){
  assert.throws(()=>snapshot([{target:'global',activity:'run',...row}]))
 }
 configure(a,snapshot([{target:'global',activity:'run',movement:.5,playback:.25},
   {target:'type:npc',activity:'run',movement:1.5},
   {target:'npc:NPC_001',activity:'run',playback:2}]))
 assert.equal(a.motion.runSpeed,6)
 assert.equal(a.animationFps.run,24)
 assert.equal(a.motion.walkSpeed,1.5)
 configure(a,snapshot([]))
 assert.equal(a.motion.runSpeed,4)
 assert.deepEqual(a.animationFps,{})
})
test('ICC • giữ bản hợp lệ khi mất mạng, bỏ qua bản cũ và nạp lại dữ liệu riêng',async()=>{
 const captain=makeCaptain(0,banks.get('NPC_001').atlas)
 const m={id:'ok',actor:{appearanceId:'RES_F001',atlas:banks.get('RES_F001').atlas},owner:{token:'fixture'}}
 let version=5,updates=0
 const live=new LiveSettings('isle',{captain},new Map([['ok',m]]),async jwt=>{
  if(version===6)throw Error('offline')
  return {island:'isle',version,hasMembers:version<=5,rules:jwt?[{target:'member:ok',activity:'walk',movement:2}]:[]}
 },()=>updates++)
 await live.refresh()
 assert.equal(m.actor.motion.walkSpeed,3.15)
 for(version of [6,2,5])await live.refresh()
 assert.equal(updates,1)
 assert.equal(live.version,5)
 version=7
 await live.refresh()
 assert.equal(m.actor.motion.walkSpeed,1.575)
 assert.equal(live.version,7)
})

test('ICC-02A · dùng CAR, tách tốc độ và nhận khóa động tác mới',()=>{
 const actor=makeCaptain(0,banks.get('NPC_001').atlas)
 const defaults={defaultMovementSpeed:1.46,defaultAnimationPlaybackSpeed:1.2,duration:.8}
 actor.car={characterId:'worker',characterType:'resident',animations:[
   {...defaults,animationKey:'walk'},{...defaults,animationKey:'sit',defaultMovementSpeed:0}
 ]}
 const snapshot=rules=>validateSettings({version:2,island:'isle',hasMembers:false,rules},'isle')
 const target='character:worker'
 configure(actor,snapshot([]))
 assert.equal(actor.motion.walkSpeed,1.46)
 assert.equal(actor.animationFps.walk,actor.atlas.clips.Walk/.8*1.2)
 const changes=snapshot([{target,activity:'walk',movementSpeed:2.7},{target,activity:'sit',movementSpeed:0,playback:.7},
   {target:'character:other',activity:'walk',movementSpeed:1.1}])
 configure(actor,changes)
 assert.equal(actor.motion.walkSpeed,2.7)
 assert.equal(actor.animationFps.walk,actor.atlas.clips.Walk/.8*1.2)
 assert.equal(resolveAction(actor,changes,null,'sit').animationPlaybackSpeed,.7)
 assert.throws(()=>snapshot([{target,activity:'walk',movementSpeed:0}]))
 assert.throws(()=>snapshot([{target,activity:'walk',movementSpeed:2,movement:1}]))
 actor.car.characterId='npc_001'
 configure(actor,snapshot([{target:'npc:NPC_001',activity:'walk',movement:2}]))
 assert.equal(actor.motion.walkSpeed,3)
})

test('CF-04J · cấu hình cá thể ghi đè mẫu chung, phân loại cũ không cấp quyền',()=>{
 const actor=makeCaptain(0,banks.get('NPC_001').atlas)
 actor.car={characterId:'same',characterType:'npc',animations:[]}
 const config=validateSettings({island:'i',version:1,hasMembers:true,rules:[
  {target:'character:same',activity:'walk',movementSpeed:2.5,playback:1.6},
  {target:'character:same',activity:'',characterScale:3},
  {target:'member:a',activity:'',characterScale:4},
  {target:'member:a',activity:'walk',movementSpeed:4.3}
 ]},'i','a')
 const a=resolveAction(actor,config,'a','walk')
 actor.car.characterType='other'
 const b=resolveAction(actor,config,'b','walk')
 assert.deepEqual([a.movementSpeed,a.scale,a.animationPlaybackSpeed],[4.3,4,1.6])
 assert.deepEqual([b.movementSpeed,b.scale,b.animationPlaybackSpeed],[2.5,3,1.6])
})
