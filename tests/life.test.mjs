import test from 'node:test'
import assert from 'node:assert/strict'
import {activityAt,lod,lifeTick,pilot} from '../Server/life.mjs'
const schedule=[{"minute":0,"id":"sleep","label":"Ngủ","anchor":"home","jitter":0,"chance":100},{"minute":330,"id":"tea","label":"Uống trà","anchor":"home","jitter":0,"chance":100},{"minute":360,"id":"sunrise","label":"Ngắm bình minh","anchor":"sea","jitter":10,"chance":100},{"minute":420,"id":"work","label":"Làm việc tại cảng","anchor":"office","jitter":10,"chance":100},{"minute":600,"id":"coffee","label":"Nghỉ uống cà phê","anchor":"cafe","jitter":15,"chance":80},{"minute":690,"id":"lunch","label":"Nghỉ trưa","anchor":"cafe","jitter":10,"chance":100},{"minute":780,"id":"walk","label":"Dạo bộ","anchor":"park","jitter":15,"chance":100},{"minute":900,"id":"work","label":"Làm việc tại cảng","anchor":"office","jitter":10,"chance":100},{"minute":1020,"id":"sunset","label":"Ngắm biển","anchor":"sunset","jitter":15,"chance":100},{"minute":1110,"id":"reading","label":"Đọc sách","anchor":"home","jitter":10,"chance":100},{"minute":1200,"id":"stroll","label":"Dạo quanh khu phố","anchor":"park","jitter":10,"chance":75},{"minute":1290,"id":"sleep","label":"Ngủ","anchor":"home","jitter":0,"chance":100}]
const now=Date.parse('2026-12-25T00:15:00Z')
test('GMT+7 clock / deterministic schedule / first and last slots',()=>{
 assert.equal(activityAt(schedule,now).id,'work')
 assert.equal(activityAt(schedule,Date.parse('2026-12-25T14:45:00Z')).id,'sleep')
 assert.equal(activityAt(schedule,Date.parse('2026-12-24T17:00:00Z')).id,'sleep')
 assert.deepEqual(activityAt(schedule,now),activityAt(schedule,now))
 assert(pilot({id:'NPC_001'}));assert(!pilot({id:'NPC_002'}))
})
test('LOD thresholds',()=>{const a={position:[0,0]};for(const [d,l] of [[10,0],[60,1],[90,2]])assert.equal(lod(a,[{actor:{position:[d,0]}}]),l);assert.equal(lod(a,[]),3)})
test('authoritative walk, interruption, resume, takeover, unsafe path, disable',()=>{
 const a={position:[0,0]},m={actor:a,record:{id:'npc_001'}},live=[{actor:{position:[0,0]}}],defaults={office:[10,0]},config={enabled:true,version:1,schedule,anchors:{}}
 let walks=0,stops=0
 const w={nav:{walkable:()=>true},grid:{safe:()=>true},free:()=>true,request:(actor,target)=>{walks++;actor.trip={target};return true},stop:actor=>{stops++;delete actor.trip}}
 const tick=(t,mode='SCRIPTED',cfg=config)=>lifeTick(m,w,cfg,t,live,mode,defaults,()=>{})
 tick(now);assert.equal(walks,1);assert.equal(a.trip.run,false)
 w.stop(a);m.users=1;tick(now+2000);assert.equal(m.life.state,'conversation');assert.equal(walks,1)
 m.users=0;tick(now+3000);assert.equal(walks,2);assert.equal(m.life.state,'walking')
 tick(now+4000,'MANUAL');assert.equal(m.life.state,'manual');assert.equal(stops,2)
 w.nav.walkable=()=>false;tick(now+20000);assert.equal(m.life.state,'blocked');assert.equal(walks,2)
 tick(now+50000,'SCRIPTED',{...config,enabled:false});assert.equal(m.life.state,'disabled')
})
