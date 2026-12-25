import {test} from 'node:test'
import assert from 'node:assert/strict'
import {World,build,prepare} from '../Shared/world.mjs'
import {Occupancy,doorway,landing,permitted} from '../Server/occupancy.mjs'
import demo from './fixtures/demo.cjs'

const config={"enabled":true,"permission":"owner","grants":[],"entry":null,"exit":null,"distance":0.85,"enterMs":300,"exitMs":300,"size":34,"offsetX":0,"offsetY":0,"limit":4,"names":true,"indicator":true}
test('HOUSE-ENTER-01 · explicit guests, two restored residents and simultaneous exits on the actual lane grid',async()=>{
 const list=reconcileHomes([],demo.map(({parcel,residence,road},i)=>({
  id:'h'+i,house_number:i+1,model:{model_code:residence.modelId},position_x:parcel.center[0],position_y:parcel.center[1],
  rotation_index:parcel.directionIndex,metadata:{road,parcel_id:parcel.parcelId,wall_id:residence.wallId}
 })),null)
 const w=new World(build(prepare(list)),'test')
 const site=list[0],door=w.nav.door(site),policy={id:'h0',owner:'a',revision:1,config:{...config,permission:'selected',grants:['b']}}
 assert(permitted(policy,'a')&&permitted(policy,'b')&&!permitted(policy,'c'))
 assert(!doorway(w,site,{...config,entry:[380,380]}))
 const members=new Map()
 for(const id of ['a','b']){
  const actor=w.add(id,members.size+100,{name:id,model:'RES_M001'})
  members.set(id,{id,actor,instanceId:id,owner:{control:id}})
 }
 let writes=0
 const people=[...members.keys()].map(instance=>({instance,house:'h0',entry_point:door,exit_point:door,inside:true,revision:1}))
 const room=new Occupancy({world:()=>w,members,online:()=>true,mark(){},send(){},rpc:async event=>{
  if(!event)return {houses:[policy],people}
  writes++
  return {...event,exit_point:event.exit,revision:2}
 }})
 await room.refresh()
 const [a,b]=members.values()
 assert(a.actor.inHouse&&b.actor.inHouse&&w.free(door,null))
 assert.equal(w.people.filter(x=>x.inHouse).length,2)
 policy.config.enabled=false
 room.step(Date.now())
 room.exit(a)
 await Promise.all(room.pending.values())
 assert.equal(writes,2)
 assert.equal(a.inside.phase,'EXITING_BUILDING')
 assert.equal(b.inside.phase,'EXITING_BUILDING')
 assert(dist(a.actor.position,b.actor.position)>.7)
 assert(w.grid.safe(b.actor.position)&&w.nav.walkable(b.actor.position))
 assert(dist(a.actor.position,door)<=3&&dist(b.actor.position,door)<=3)
 room.step(Date.now()+350)
 assert(!a.inside&&!b.inside&&!a.actor.inHouse&&!b.actor.inHouse)
 assert(!landing({nav:{walkable:()=>false}},a.actor,door))
 assert(landing(w,a.actor,[371,371],true))
})
