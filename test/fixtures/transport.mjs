import {clips} from './actions.mjs'
import {randomUUID} from 'node:crypto'
const instances=new Map()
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

let selection=null
globalThis.fetch = async (uri, options) => {
  const url = new URL(uri)
  if (url.origin !== 'https://fixture.supabase.co') throw Error('Unexpected host')
  const route = options.method + ' ' + url.pathname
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
    case 'GET /auth/v1/user': return reply({id})
    case 'GET /rest/v1/island_members':
      return reply([{id:membership, island_id:'isle', user_id:id, role,
        status:name === 'pending' ? 'pending' : 'active'}])
    case 'POST /rest/v1/rpc/my_residence': return reply([{...profile, role}])
    case 'POST /rest/v1/rpc/car_owner_choice': {
      const {p_character:cid,p_member,p_expected}=JSON.parse(options.body)
      if(role!=='owner'||p_member!==membership)return reply({},403)
      if(!cid)return reply(selection)
      if(cid!=='worker'||p_expected!==3)return reply({},400)
      selection={characterId:cid,characterName:'Công nhân',characterType:'resident',assetVersion:3,
        metadata:{characterScale:3.5},status:'published',visibility:'members',
        animations:['idle','walk','run'].map((animationKey,i)=>({animationKey,characterId:cid,
          metadata:{format:'car-atlas-v1'},directions:16,enabled:true,duration:1,
          defaultMovementSpeed:[0,1.7,5.2][i],defaultAnimationPlaybackSpeed:1}))}
      return reply(selection)
    }
    case 'POST /rest/v1/rpc/car_my_instance': {
      if (JSON.parse(options.body).p_member !== membership) throw Error('Wrong membership')
      if(!instances.has(id))instances.set(id,randomUUID())
      const cid=role==='owner'?'npc_001':name==='B'?'RES_F001':'RES_M001'
      const asset=role==='owner'&&selection?selection:name==='missing'?null:{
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
