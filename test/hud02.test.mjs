import test from 'node:test'
import assert from 'node:assert/strict'
import '../Shared/world.mjs'
import {Meetings} from '../Server/meetings.mjs'

function scene(x=30){
 const now=Date.now(),events=[],members=new Map()
 const world={map:{version:1},nav:{walkable:()=>true},grid:{clear:()=>true,plan:()=>true},free:()=>true,
  request(a,goal,opts){a.trip={goal,...opts};return true},stop(a){a.trip=null}}
 function member(id,x){
  const m={id,uid:id,cid:'asset',instanceId:id,ticket:'t-'+id,controller:'Human',actor:{id,position:[x,0],wait:0}}
  m.owner={m,uid:id,control:'seat-'+id,social:true,outdoors:true,map:1}
  members.set(id,m)
  return m
 }
 const a=member('a',0),b=member('b',x)
 const room=new Meetings(()=>world,members,p=>!p.closed,(p,e)=>events.push({to:p.uid,...e}),()=>{},m=>m.controller==='Human')
 const ask=(opts={})=>room.command(a.owner,{op:'approach',target:b.id,ticket:'t-b',autoGreet:true,...opts},now)
 const greetings=()=>events.filter(e=>e.to==='b'&&e.phase==='invite')
 return {world,now,a,b,room,ask,greetings,events}
}
test('HUD-02 · tự chuyển đúng phiên sang invite tại 12 m sau khi tính lại đường',()=>{
 const {a,b,room,now,ask,greetings}=scene()
 ask()
 const s=a.meeting
 assert.equal(s.phase,'approach')
 assert.equal(a.actor.trip.meeting,'walk')
 const goal=a.actor.trip.goal
 b.actor.position=[35,0];room.step(now+100)
 assert.notDeepEqual(a.actor.trip.goal,goal)
 assert.equal(a.actor.trip.meeting,'walk')
 a.actor.position=[22.99,0];room.step(now+200)
 assert.equal(greetings().length,0)
 a.actor.position=[23,0];room.step(now+300)
 assert.equal(a.meeting,s);assert.equal(b.meeting,s)
 assert.equal(s.phase,'invite');assert.equal(a.actor.trip,null)
 ask();ask({op:'greet'});room.step(now+400);room.step(now+500)
 assert.equal(greetings().length,1)
 assert.equal(room.attempts.get(a.uid).length,1)
 room.command(b.owner,{op:'answer',meeting:s.id,accept:false},now+600)
 assert.equal(a.meeting,null)
 ask({op:'greet'});assert.equal(greetings().length,1)
})
test('HUD-02 · nhận lệnh đúng lúc đích vừa tiến vào phạm vi, giữ luồng cũ',()=>{
 const near=scene(12)
 near.ask();near.ask()
 assert.equal(near.greetings().length,1)
 const old=scene()
 old.ask({autoGreet:undefined});old.a.actor.trip=null;old.a.actor.position=[29,0]
 old.room.step(old.now+90)
 assert.equal(old.greetings().length,0)
 old.ask({op:'greet',autoGreet:undefined})
 assert.equal(old.greetings().length,1)
})
for(const [name,change] of Object.entries({
 'hủy':({room,a,now})=>room.command(a.owner,{op:'cancelMeet',meeting:a.meeting.id},now+10),
 'logout':({room,b})=>room.leave(b),
 'ngắt mạng':({b})=>{b.owner.closed=true},
 'đổi ticket':({b})=>{b.ticket='new'},
 'đổi ghế':({a})=>{a.owner.control='new'},
 'đổi mẫu':({b})=>{b.cid='new'},
 'đổi cá thể':({b})=>{b.instanceId='new'},
 'mất quyền':({a})=>{a.controller='None'},
 'bận':({b})=>{b.meeting={phase:'chat'}},
 'hết hạn':({a})=>{a.meeting.until=0},
 'chờ sau từ chối':({a,b,room,now})=>room.cooldown.set(a.id+'/'+b.id,now+1000),
 'vượt hạn mức':({room,a,now})=>room.attempts.set(a.uid,Array(4).fill(now))
}))test('HUD-02 · không gửi lời chào khi '+name,()=>{
 const ctx=scene(),{a,room,ask,greetings,now}=ctx
 ask();change(ctx);a.actor.position=[25,0];room.step(now+100)
 assert.equal(greetings().length,0);assert.equal(a.meeting,null)
 assert.equal(room.sessions.size,0)
})
test('HUD-02 · không có đường đi thì báo lỗi và không giữ phiên',()=>{
 const {world,a,ask,events,greetings}=scene()
 world.free=()=>false;ask()
 assert.equal(events.at(-1).event,'problem');assert.ok(!a.meeting);assert.equal(greetings().length,0)
})
