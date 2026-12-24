import test from 'node:test'
import assert from 'node:assert/strict'
import {islandTime,validateClock,IslandClock} from '../Server/island-clock.mjs'

const start=1700000000000
const base={islandId:'isle',realAnchorAt:start,gameAnchorMs:28800000,realHoursPerGameDay:6,
 paused:false,lightingMode:'AUTO',lightingOverride:null,starts:[300,420,1020,1200],
 transitionDuration:25,revision:1,updatedAt:start}

test('Ngày 1, các mốc quy đổi ×4 và nửa đêm',()=>{
 for(const [real,day,hour,minute] of [[0,1,8,0],[15,1,8,1],[900,1,9,0],[21600,2,8,0],
    [86400,5,8,0],[14399,1,23,59],[14400,2,0,0]]){
  const t=islandTime(base,start+real*1000)
  assert.deepEqual([t.day,t.hour,t.minute],[day,hour,minute])
 }
})

test('Khởi động lại sau 10 năm, mất Supabase, sự kiện cũ và cấu hình sai',async()=>{
 let now=start,changes=0,data=base
 const create=()=>new IslandClock('isle',async()=>{if(!data)throw Error();return data},()=>changes++,()=>now)
 const a=create()
 await a.refresh()
 now+=3650*86400000
 const b=create()
 await b.refresh()
 assert.deepEqual(a.snapshot(),b.snapshot())
 assert.equal(islandTime(b.current,now).day,14601)
 data={...base,revision:2,paused:true,lightingMode:'MANUAL',lightingOverride:'moon'}
 await b.refresh()
 assert.equal(islandTime(b.current,now).light,'sun')
 assert.equal(b.snapshot().lightingMode,'AUTO')
 assert.equal(b.snapshot().lightingOverride,null)
 assert.equal(b.snapshot().gameTotalMs,base.gameAnchorMs)
 for(data of [null,base,{...base,islandId:'other',revision:3},{...base,starts:[1,1,2,3],revision:3}]){
  await b.refresh()
  assert.equal(b.snapshot().revision,2)
 }
 const c=create()
 await c.refresh()
 assert.equal(c.snapshot(),undefined)
 assert.equal(changes,3)
 assert.throws(()=>validateClock({...base,realHoursPerGameDay:0},'isle'))
 a.stop();b.stop();c.stop()
})

test('CLOCK-02 · lịch dân sự vẫn chạy khi tạm dừng mô phỏng',async()=>{
 const clock=new IslandClock('isle',async()=>({...base,paused:true}),()=>{})
 await clock.refresh()
 const midnight=Date.parse('2026-12-31T17:00:00Z')
 assert.equal(clock.snapshot(midnight-1).localDate,'2026-12-31')
 const s=clock.snapshot(midnight)
 assert.equal(s.timezone,'Asia/Ho_Chi_Minh')
 assert.equal(s.localDate,'2027-01-01')
 assert.equal(s.gameTotalMs,base.gameAnchorMs)
 assert.equal(s.serverTime,midnight)
 assert.equal('events' in s,false)
 clock.stop()
})
