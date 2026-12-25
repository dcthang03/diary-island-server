import test from 'node:test'
import assert from 'node:assert/strict'
import {actionCatalog,ActionRoom} from '../Server/actions.mjs'
import {lifeTick,scheduled} from '../Server/life.mjs'
import {lifeOwned,cancelLife,performLife} from '../Server/life-actions.mjs'
import {clips} from './fixtures/actions.mjs'
const mk=(key,loop=false)=>({...clips('test')[3],animationId:'test_'+key,animationKey:key,animationCategory:'transition',loop})
const slot={minute:0,id:'reading',label:'Read',anchor:'home',jitter:0,chance:100}
const now=Date.parse('2026-12-25T10:00:00Z')
function setup(){
 const car={characterId:'test',assetVersion:3,status:'published',visibility:'members',animations:[...clips('test'),mk('sit_down'),mk('read_start'),mk('read_idle',true),mk('read_loop',true),mk('sit_idle',true),mk('read_turn_page'),mk('read_end'),mk('sit_up')]}
 const actor={id:'npc',characterId:'test',instanceId:'i',position:[0,0],direction:0,car}
 const m={actor,record:{id:'npc_001'},instanceId:'i'}
 const live=[{actor:{position:[0,0]}}],w={nav:{walkable:()=>true},grid:{safe:()=>true},free:()=>true,stop(a){delete a.trip},request(a,p){a.trip={p};return true}}
 const settings={current:{rules:new Map()},personal:new Map()}
 const room=new ActionRoom(()=>w,()=>settings,()=>{})
 room.catalog(m)
 const anchor={kind:'chair',x:0,y:0,direction:8},config={enabled:true,version:1,schedule:[slot],anchors:{},interactions:{reading:anchor}}
 const tick=(t,conf=config,mode='SCRIPTED')=>{room.step(t);lifeTick(m,w,conf,t,live,mode,{home:[0,0]},()=>{},room)}
 return {m,car,actor,room,tick,config,w,anchor}
}
test('life-only clips validate, are never granted to resident commands',()=>{
 const {car,m}=setup()
 assert.equal(actionCatalog(car).has('read_idle'),false)
 assert.equal(m.actionRows.get('read_idle').lifeOnly,true)
 for(const clip of [{...mk('read_idle',true),enabled:false},{...mk('read_idle',true),loop:false},{...mk('read_idle',true),defaultMovementSpeed:1},{...mk('read_idle',true),directions:8}]){
  assert.equal(actionCatalog({...car,animations:[clip]},true).get('read_idle')?.lifeOnly,undefined)
 }
})
test('safe chair alignment -> start -> read loop -> page -> interruption, resume and exit before walking',()=>{
 const {m,actor,tick,config,room}=setup()
 tick(now);assert.equal(actor.direction,8);assert.equal(m.action.animationKey,'sit_down')
 tick(now+600);assert.equal(m.action.animationKey,'read_start')
 tick(now+1200);assert.equal(m.action.animationKey,'read_idle')
 tick(now+32000);assert.equal(m.action.animationKey,'read_turn_page')
 tick(now+32600);assert.equal(m.action.animationKey,'read_idle')
 m.users=1;tick(now+33200);assert(!lifeOwned(m));assert.equal(m.life.state,'conversation')
 m.users=0;tick(now+33800);assert.equal(m.action.animationKey,'sit_down')
 tick(now+34400);tick(now+35000);assert.equal(m.action.animationKey,'read_idle')
 const next={...config,version:2,schedule:[{...slot,id:'walk'}],anchors:{home:[5,0]}}
 tick(now+35600,next);assert.equal(m.action.animationKey,'read_end');assert.equal(actor.trip,undefined)
 tick(now+36200,next);assert.equal(m.action.animationKey,'sit_up')
 tick(now+36800,next);assert.deepEqual(actor.trip.p,[5,0]);assert(!lifeOwned(m))
})
test('no anchor or clip -> idle; new CAR publish hot-reloads; disabled clip is revoked',()=>{
 const {m,car,tick,config,room}=setup()
 tick(now,{...config,interactions:{}});assert(!m.action)
 const clipsToAdd=car.animations.filter(a=>a.animationKey.startsWith('read')||a.animationKey.startsWith('sit'))
 car.animations=car.animations.filter(a=>!clipsToAdd.includes(a));room.catalog(m)
 tick(now+2000);assert.equal(m.life.clip,'missing_clip')
 car.animations.push(...clipsToAdd);room.catalog(m)
 tick(now+4000);assert.equal(m.action.animationKey,'sit_down')
 car.animations.find(a=>a.animationKey==='sit_down').enabled=false;room.catalog(m);assert.equal(m.action,null)
 cancelLife(m,room);assert(!m.lifeSequence)
})
test('unsafe anchor never starts clip and manual cancels immediately',()=>{
 const {m,w,tick}=setup()
 w.grid.safe=()=>false;tick(now);assert(!m.action);assert.equal(m.life.state,'blocked')
 w.grid.safe=()=>true;tick(now+31000);assert(lifeOwned(m))
 tick(now+32000,undefined,'MANUAL');assert(!lifeOwned(m));assert.equal(m.life.state,'manual')
})

test('CF-ANIM-11: chỉ áp lịch với NPC đã gán, đủ chuỗi và điểm trống',()=>{
 assert(scheduled({asset:'T_Pose_Worker'}));assert(scheduled({asset:'The_Rugged_Foreman'}))
 assert(!scheduled({id:'npc_002',asset:'unrelated'}))
 for(const key of ['sit_down','sit_idle','sit_up','read_start','read_loop','read_idle','read_turn_page','read_end']){
  const {m,car,room,tick}=setup()
  tick(now);tick(now+600);tick(now+1200);tick(now+15000)
  assert.equal(m.action.animationKey,'read_loop')
  car.animations.find(a=>a.animationKey===key).enabled=false
  room.catalog(m);tick(now+15500)
  assert.equal(m.life.clip,'missing_clip');assert(!m.action);assert(!m.lifeSequence)
 }
 const {w,tick,m,anchor}=setup()
 w.free=()=>false;tick(now);assert(!m.action);assert.equal(m.life.state,'occupied')
 w.free=()=>true;anchor.direction=16;tick(now+16000);assert(!m.action)
})
