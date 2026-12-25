import {clips} from './actions.mjs'
import {randomUUID} from 'node:crypto'
const occupancy=new Map()
const instances=new Map(),progress=new Map()
let failFirst=true
// Loaded by the test runner in the child process. Never connects to Supabase.
import demo from './demo.cjs'

const users = JSON.parse(process.env.TEST_USERS)
const reply = (data, status = 200) => Response.json(data, {status})
const houses = demo.map(({parcel, residence, road}, i) => ({
  id: 'house-' + i, island_id: 'isle', house_model_id: residence.modelId,
  house_number: i + 1, position_x: parcel.center[0], position_y: parcel.center[1],
  rotation_index: parcel.directionIndex, is_demo: true, version: 1,
  metadata: {parcel_id: parcel.parcelId, wall_id: residence.wallId, road}
}))

globalThis.WebSocket = class extends EventTarget {
  readyState = 0
  send() {}
  close() { this.readyState = 3 }
}

const localFetch=globalThis.fetch
globalThis.fetch = async (uri, options) => {
  const url = new URL(uri)
  if (url.origin !== 'https://fixture.supabase.co') throw Error('Unexpected host')
  const route = options.method + ' ' + url.pathname
  if (route === 'POST /auth/v1/token') {
    const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',app_metadata:{diary_runtime:true},user_metadata:{},created_at:new Date().toISOString()}
    const exp=Math.floor(Date.now()/1000)+3600
    return reply({access_token:'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({exp,sub:user.id})).toString('base64url')+'.fixture',refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,user})
  }
  if (route === 'POST /rest/v1/rpc/building_room') {
    const e=JSON.parse(options.body).p_event
    if(!e)return reply({houses:houses.map(h=>({id:h.id,owner:'member-enterA',revision:0,config:{"enabled":true,"permission":"owner","grants":[],"entry":null,"exit":null,"distance":0.85,"enterMs":300,"exitMs":300,"size":34,"offsetX":0,"offsetY":0,"limit":4,"names":true,"indicator":true}})),people:[...occupancy.values()]})
    if(e.instance!==instances.get(users.enterA)||e.revision!==(occupancy.get(e.instance)?.revision??0))return reply({},403)
    const row={...e,entry_point:e.entry,exit_point:e.exit,entered_at:new Date().toISOString(),revision:e.revision+1}
    occupancy.set(e.instance,row)
    return reply(row)
  }
  if (route === 'POST /rest/v1/rpc/speech_runtime') return reply({
   island:'isle',revision:1,camera:{"lock":true,"dayLock":true,"nightLock":true,"login":3,"find":3,"smooth":true,"speed":14,"damping":1,"offsetX":0,"offsetY":0,"manualPan":true,"afterTeleport":true,"dayDefault":3,"dayMin":3,"dayMax":4,"nightDefault":3,"nightMin":3,"nightMax":4,"zoom":[1,1.618033988749895,2.618033988749895,4.23606797749979]},
   speech:{"enabled":true,"background":"#fffdf2","opacity":0.94,"text":"#223737","font":14,"width":260,"lines":4,"radius":18,"border":"#d7d3c7","stroke":1,"shadow":0.14,"offsetX":0,"offsetY":0,"tail":"dots","residentStyle":"regular","npcStyle":"regular","fadeIn":150,"fadeOut":300,"minMs":4000,"maxMs":12000,"speed":17,"queue":5,"segment":true,"public":true,"private":true,"frustum":true,"distance":20,"maxVisible":6,"interior":true,"floor":true,"avoid":true,"priority":true,"mode":"public","debug":false}
  })
  if (route === 'POST /rest/v1/rpc/island_clock_runtime') return reply({
    islandId:'isle',realAnchorAt:1700000000000,gameAnchorMs:28800000,realHoursPerGameDay:6,
    paused:false,lightingMode:'AUTO',lightingOverride:null,starts:[300,420,1020,1200],
    transitionDuration:25,revision:3,updatedAt:1700000000000,updatedBy:'private'
  })
  if (route === 'POST /rest/v1/rpc/icc_runtime') return reply({
    island:'isle',version:7,hasMembers:false,rules:[
      {target:'npc:NPC_001',activity:'run',movement:1.5,playback:2},
      {target:'npc:NPC_001',activity:'idle',playback:1.25}
    ]
  })
  if (route === 'GET /rest/v1/islands') {
    return reply([{id:'isle', map_key:'wilderness', map_version:13, world_config:{
      unit:'m', wild_seed:globalThis.wildSeed, rotation_step:22.5,
      rotation_zero:'N', clockwise:true, origin:'parcel.center'
    }}])
  }
  if (route === 'GET /rest/v1/houses') return reply(houses)
  if (route === 'GET /rest/v1/house_models') {
    return reply([...new Set(houses.map(h => h.house_model_id))].map(code => ({
      id:code, model_code:code, asset_key:globalThis.models[code].modelId,
      category:globalThis.models[code].size, rotation_count:16, version:1
    })))
  }
  const token = new Headers(options.headers).get('authorization')?.slice(7)
  const name = token?.split('.')[0]
  if (!Object.hasOwn(users, name) || !token.endsWith('.test')) return reply({}, 401)
  const id = users[name], membership = 'member-' + name
  const role = name === 'captain' ? 'owner' : name === 'B' ? 'manager' : 'resident'
  const profile = {user_id:id, membership_id:membership, display_name:'Guest ' + name}
  switch (route) {
    case 'POST /rest/v1/rpc/hud05_resume': {
     if(name==='enterA'){
      const [x,y]=houses[0].metadata.road.segments[0].path[1]
      return reply({instance:instances.get(id),x,y,direction:0})
     }
     return reply(progress.get(id)??null)
    }
    case 'POST /rest/v1/rpc/spirit_room': {
      const ticket=JSON.parse(options.body).p_ticket
      const result=await localFetch('http://127.0.0.1:'+process.env.PORT+'/spirit-ticket',{
       method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,user:id})
      })
      if(result.status!==200)return reply({},403)
      const proof=await result.json()
      if(proof.member!==membership||proof.character.instance!==instances.get(id))return reply({},403)
      if(proof.leave&&name==='exitTest'){
       await new Promise(r=>setTimeout(r,90))
       if(failFirst){failFirst=false;return reply({},503)}
       progress.set(id,proof.character)
      }
      return reply({characterSaved:proof.leave?ticket:undefined,version:1,energy:66,band:{id:'Comfortable',speed:1,playback:1,walking:true,running:true,interactions:true},
       config:{rules:{},reservoir:{enabled:true}},houses:[]})
    }
    case 'POST /rest/v1/rpc/npc_access_self':
      return reply({npc_001:role==='owner'?{allowed:true,billing:'FREE',session:null}:{allowed:false,error:'access'}})
    case 'POST /rest/v1/rpc/wallet_send': {
      const v=JSON.parse(options.body)
      if(new Headers(options.headers).get('x-island-chat')!==process.env.ISLAND_CHAT_KEY||
        v.p_member!==membership||v.p_peer!==(name==='A'?'member-B':'member-A')||v.p_channel!=='chat')return reply({},403)
      if(v.p_amount==='3.00000000')return reply({status:'limit_exceeded'})
      return reply({status:'sent',repeat:false})
    }
    case 'GET /auth/v1/user': return reply({id,role:'authenticated',app_metadata:{},is_anonymous:false})
    case 'GET /rest/v1/island_members':
      return reply([{id:membership, island_id:'isle', user_id:id, role,
        status:name === 'pending' ? 'pending' : 'active'}])
    case 'POST /rest/v1/rpc/my_residence': return reply([{...profile, role}])
    case 'POST /rest/v1/rpc/car_my_instance': {
      if (JSON.parse(options.body).p_member !== membership) throw Error('Wrong membership')
      if(!instances.has(id))instances.set(id,randomUUID())
      const cid=role==='owner'?'npc_001':name==='B'?'RES_F001':'RES_M001'
      const asset=name==='missing'?null:{
        characterId:cid,characterName:role==='owner'?'Arthur':'Mẫu dùng chung',
        metadata:{appearanceId:cid},assetVersion:3,status:'published',visibility:'members',animations:clips(cid).slice(3)}
      return reply({asset,characterId:asset?.characterId,revision:7,instanceId:instances.get(id),
        controller:['AI','Script','None'].includes(name)?name:'Human'})
    }
    case 'POST /rest/v1/rpc/npc4d_get_character':
      if (JSON.parse(options.body).p_member !== membership) throw Error('Wrong membership')
      return reply({...profile, result:'ok', appearance_id:name === 'missing' ? null :
        name === 'B' ? 'RES_F001' : 'RES_M001'})
    case 'POST /rest/v1/rpc/community_read': return reply({items:[{content:'hello'}]})
    default: throw Error('Unexpected operation')
  }
}
process.on('message', message => {
  if (message === 'stop') process.emit('SIGTERM')
})
