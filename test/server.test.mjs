import {bearing} from '../Shared/character.js'
import {test, before, after} from 'node:test'
import {fork} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import portSignature from './fixtures/port-01.json' with {type:'json'}
import signature from './fixtures/signature.json' with {type:'json'}

const origin = 'https://island.example'
const authHeader=(name='A')=>({Authorization:'Bearer '+name+'.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.test'})
const users = Object.fromEntries(['A','B','C','D','E','AI','Script','None','captain','pending','missing','outside','exitTest','enterA','enterB'].map(k => [k,randomUUID()]))
let child, base, endpoint, exited
let output = ''
async function until(check, timeout = 5000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (child.exitCode !== null) throw Error('Server exited: ' + output)
    const result = await check()
    if (result) return result
    await delay(15)
  }
  throw Error('Timeout: ' + check.toString() + '\n' + output)
}
before(async () => {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise(done => probe.close(done))
  base = 'http://127.0.0.1:' + port
  endpoint = 'ws://127.0.0.1:' + port + '/mp'
  child = fork(new URL('../Server/main.mjs',import.meta.url), [], {
    silent:true, windowsHide:true,
    execArgv:['--import',new URL('./fixtures/transport.mjs',import.meta.url).href],
    env:{
      ...process.env, ISLAND_CHAT_KEY:randomUUID().replaceAll('-','').repeat(2), PORT:String(port), RENDER:'false', ALLOWED_ORIGINS:origin,
      SUPABASE_URL:'https://fixture.supabase.co', SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
      SUPABASE_RUNTIME_EMAIL:'runtime@fixture.test',SUPABASE_RUNTIME_PASSWORD:'fixture-runtime-test-password',
      TEST_USERS:JSON.stringify(users), MP_ALLOWED_USER_IDS:Object.entries(users)
        .filter(([key]) => key !== 'outside').map(([,id]) => id).join(',')
    }
  })
  child.stdout.on('data', data => output += data)
  child.stderr.on('data', data => output += data)
  exited = once(child,'exit')
  await until(() => output.includes('Map ready'), 10000)
})
after(async () => {
  if (!child || child.exitCode !== null) return
  const timeout = setTimeout(() => child.kill(), 9000)
  try {
    child.send('stop')
    const [code] = await exited
    assert.equal(code,0)
    for (const id of Object.values(users)) assert(!output.includes(id))
    assert(!output.includes('.test'))
  } finally { clearTimeout(timeout) }
})

async function connect(t) {
  const ws = new WebSocket(endpoint,{origin})
  t.after(() => ws.terminate())
  const events = []
  let frame, seq = 0
  ws.on('message', bytes => {
    const message = JSON.parse(bytes)
    events.push(message)
    if (message.type === 'frame') frame = message
  })
  await once(ws, 'open')
  const send = data => ws.send(JSON.stringify(data))
  const next = type => until(() => events.find(e => e.type === type))
  return {
    ws, events, send, next, get frame() { return frame },
    async auth(name, seconds = 600) {
      const exp = Math.floor(Date.now()/1000) + seconds
      send({op:'auth',token:name + '.' + Buffer.from(JSON.stringify({exp})).toString('base64url') + '.test'})
      return until(() => events.find(e => ['map','error'].includes(e.type)))
    },
    command(op, fields = {}) {
      const {epoch,map,own:id,seat} = frame
      const message = {op,epoch,map,id,seat,seq:++seq,...fields}
      send(message)
      return message
    }
  }
}

async function join(t,name,options={}) {
  const client = await connect(t)
  const reply = await client.auth(name)
  assert.equal(reply.type,'map')
  client.send({op:'ready',map:reply.map,...options})
  const first = await client.next('frame')
  assert.equal(first.full,true)
  if(first.active)assert.equal((await client.next('spirit')).seat,first.seat)
  return client
}

test('health, map and all five NPC-4E2 grid signatures match without serving files', async () => {
  for (const path of ['/health','/healthz']) {
    const health = await fetch(base + path)
    assert.equal(health.status,200)
    assert.deepEqual(await health.json(),{ready:true,version:'PORT-01',houseEnter:1,spirit:1,aiSpirit:1,privateSpirit:1,npcAI:7,npcAccess:1,npcRegistry:1,npcTalk:4,npcDialogue:1,localSocial:1,lifeActions:2,speech:1,npcPublicOnly:1,npcPosition:1,characterExit:1,hud:2,npcMemory:1,npcPrompt:1,clock:3,cycleNumber:true,groundClick:2,pace:1})
  }
  assert.equal((await fetch(base+'/island',{headers:{origin}})).status,401)
  const response = await fetch(base + '/island',{headers:{origin,...authHeader()}})
  assert.equal(response.headers.get('access-control-allow-origin'),origin)
  const map = await response.json()
  assert.equal(map.houses.length,20)
  assert.deepEqual(map.signature,signature)
  const modern=await (await fetch(base+'/island?port=1',{headers:{origin,...authHeader()}})).json()
  assert.equal(modern.version,map.version)
  assert.deepEqual(modern.houses,map.houses)
  assert.deepEqual(modern.signature,portSignature)
  assert.equal((await fetch(base+'/island?port=1',{headers:{origin:'https://other.example'}})).status,403)
  assert.equal((await fetch(base + '/island',{headers:{origin:'https://other.example'}})).status,403)
  for (const path of ['/','/Server/main.mjs','/.env','/config.js','/Shared/terrain.gz']) {
    assert.equal((await fetch(base + path)).status,404)
  }
})

test('HUD-05 • save proof, retry, double click, second resident sees offline and position restored',async t=>{
 const a=await join(t,'exitTest'),b=await join(t,'B'),mirror=await join(t,'exitTest')
 const id=a.frame.own,find=(c,k=id)=>c.frame.people.find(r=>r[0]===k)
 assert.equal((await a.next('frame')).characterExit,1)
 assert.equal(mirror.frame.active,false)
 mirror.command('characterExit')
 assert.equal((await mirror.next('characterExit')).saved,false)
 a.command('characterExit',{balance:999,energy:100,x:5})
 assert.equal((await a.next('characterExit')).saved,false)
 const first=find(a)[4]
 a.command('point',{goal:[first+10,find(a)[5]]})
 await until(()=>find(b)[12]==='walk'&&Math.abs(find(b)[4]-first)>.1)
 const request=a.command('characterExit')
 a.send(request)
 await until(()=>a.events.some(f=>f.type==='characterExit'&&f.seq===request.seq&&!f.saved))
 assert.equal(b.frame.online,2)
 await until(()=>find(b)[12]==='walk')
 a.command('cancel',{cmd:find(a)[10],rev:find(a)[11]})
 await until(()=>find(b)[12]==='idle')
 const last=find(b).slice(4,7)
 const again=a.command('characterExit')
 await until(()=>a.events.some(f=>f.type==='characterExit'&&f.seq===again.seq&&f.saved))
 await until(()=>!find(b)&&b.frame.online===1&&mirror.ws.readyState===3)
 assert.equal(a.events.filter(f=>f.type==='characterExit'&&f.saved).length,1)
 assert.ok(mirror.events.some(e=>e.type==='characterOffline'))
 assert.ok(!b.events.some(e=>e.type==='characterExit'))
 const back=await join(t,'exitTest')
 assert.deepEqual(find(back,back.frame.own).slice(4,7),last)
 assert.equal(find(back,back.frame.own)[12],'idle')
 await logout(back,b)
})
test('upgrade requires the configured origin and the exact path', async () => {
  for (const [url,source] of [[endpoint,undefined],[endpoint,'https://other.example'],[endpoint + '?extra=1',origin]]) {
    const socket = new WebSocket(url,{origin:source})
    const [error] = await once(socket,'error')
    assert.match(error.message,/403/)
  }
})

test('sessions without a valid account or character never receive frames', async t => {
  for (const [name,reason] of [['pending','member'],['missing','character'],['outside','member'],['A','expired']]) {
    const client = await connect(t)
    const result = await client.auth(name,name === 'A' ? -30 : 600)
    assert.equal(result.reason,reason)
    assert.equal(client.frame,undefined)
  }
})

test('two clients sync a route, reject duplicate commands and transfer control', async t => {
  const a = await join(t,'A'), b = await join(t,'B')
  await until(() => a.frame.online === 2 && b.frame.online === 2)
  const id = a.frame.own
  const actor = c => c.frame.people.find(row => row[0] === id)
  assert.notEqual(id,b.frame.own)
  const start = actor(a)[4]
  a.command('point',{goal:[start+15,actor(a)[5]],movementSpeed:99})
  assert.equal((await a.next('reject')).reason,'format')
  a.events.splice(a.events.findIndex(e=>e.type==='reject'),1)
  const point = a.command('point',{goal:[start+15,actor(a)[5]]})
  await until(() => actor(b)[12] === 'walk')
  const route=c=>c.events.find(e=>e.type==='frame'&&e.routes[id]&&e.people.some(row=>row[0]===id&&row[12]==='walk'))
  assert.deepEqual(route(a).routes[id],route(b).routes[id])
  a.send(point)
  assert.equal((await a.next('reject')).reason,'order')
  await until(() => actor(b)[12] === 'walk' && actor(b)[4] > start)
  a.command('cancel',{cmd:actor(a)[10],rev:actor(a)[11]})
  await until(() => actor(b)[12] === 'idle')
  b.command('wall',{house:'p1'})
  assert.deepEqual((await b.next('wall')).items,['hello'])
  const watcher = await join(t,'A')
  assert.equal(watcher.frame.active,false)
  watcher.command('take')
  await until(() => watcher.frame.active && !a.frame.active)
  assert.equal(watcher.frame.own,id)
  a.send({op:'logout'})
  await once(a.ws,'close')
  watcher.ws.terminate()
  await until(() => b.frame.online === 1)
  const reconnect = await join(t,'A')
  assert.equal(reconnect.frame.own,id)
  assert.equal(reconnect.frame.active,true)
  const frames = JSON.stringify(b.events)
  for (const uid of Object.values(users)) assert(!frames.includes(uid))
  assert.doesNotMatch(frames,/member-|\.test|access_token/)
  reconnect.send({op:'logout'})
  await until(() => !actor(b))
  b.send({op:'logout'})
  await once(b.ws,'close')
})

test('NPC-4I · quay hướng qua WS, giữ đường chạy, giới hạn ghế và tần suất',async t=>{
 const pc={social:true,pointer:true,outdoors:true}
 const a=await join(t,'A',pc), b=await join(t,'B'), watch=await join(t,'A',pc)
 const id=a.frame.own, row=c=>c.frame.people.find(r=>r[0]===id)
 assert.equal(a.events.find(f=>f.full).face,true)
 await until(()=>row(b)&&a.frame.online===2)
 const [x,y]=row(a).slice(4,6)
 const goal=[x+35,y-35],next=b.frame.no
 a.command('face',{goal})
 await until(()=>b.frame.no>next&&row(b)[6]===4)
 assert.deepEqual(row(b).slice(4,6),[x,y])
 assert.equal(row(b)[12],'idle')
 watch.command('face',{goal:[x-20,y]})
 assert.equal((await watch.next('faceResult')).reason,'readonly')
 const error=async(fields,reason)=>{
  const cmd=a.command('face',fields)
  await until(()=>a.events.some(e=>e.type==='faceResult'&&e.seq===cmd.seq&&e.reason===reason))
  return cmd.seq
 }
 await error({goal:[0,999]},'point')
 const stale=await error({goal,seat:'old'},'stale')
 // Lệnh sai ghế bị loại trước khi tăng seq. Đồng bộ lại bằng chính số thứ tự bị bỏ qua.
 a.send({op:'face',goal,seat:a.frame.seat,epoch:a.frame.epoch,map:a.frame.map,id,seq:stale})
 await delay(140)
 const dup=a.command('face',{goal:[x,y]})
 await error({goal},'rate')
 a.send(dup)
 await until(()=>a.events.some(e=>e.type==='faceResult'&&e.reason==='order'))
 assert.equal(row(b)[6],4)
 a.command('pointNow',{goal:[x+16,y],pace:'run'})
 await until(()=>row(a)[12]==='run')
 const command=row(a)[10]
 await delay(140)
 const n=b.frame.no
 a.command('face',{goal:[row(a)[4]-40,row(a)[5]+40]})
 await until(()=>b.events.some(f=>f.type==='frame'&&f.no>n&&f.people.some(r=>r[0]===id&&r[6]===12&&r[10]===command&&r[12]==='run')))
 await until(()=>row(a)[6]!==12&&row(a)[10]===command&&row(a)[12]==='run')
 for(const client of [watch,a,b]){client.send({op:'logout'});await once(client.ws,'close')}
})

const desktop={social:true,pointer:true,outdoors:true,actions:1}
const lastActions=c=>c.events.findLast(e=>e.actions)?.actions
const option=(c,actionKey)=>({actionKey,catalog:c.events.findLast(e=>e.actionCatalog)?.actionCatalog})
async function logout(...clients){
 for(const c of clients){c.send({op:'logout'});await once(c.ws,'close')}
}

test('NPC-4J · ba ghế đồng thời, đồng bộ muộn, reconnect, máy khách cũ và tiếp quản',async t=>{
 const a=await join(t,'A',desktop),b=await join(t,'B',desktop),id=a.frame.own
 const first=a.events.find(e=>e.full)
 assert.deepEqual(first.actionKeys,['wave','dance','clap','rest'])
 a.command('actionStart',option(a,'dance'))
 const dance=await until(()=>lastActions(b)[id]?.state==='PLAYING'&&lastActions(b)[id])
 assert.deepEqual(dance,lastActions(a)[id])
 await delay(550)
 const c=await join(t,'C',desktop)
 assert.equal(lastActions(c)[id].startedAt,dance.startedAt)
 assert.ok(c.frame.time-dance.startedAt>=500)
 b.command('actionStart',option(b,'rest'))
 c.command('actionStart',option(c,'clap'))
 await until(()=>[a,b,c].every(x=>Object.keys(lastActions(x)).length===3))
 assert.deepEqual(Object.values(lastActions(b)).map(s=>s.actionKey).sort(),['clap','dance','rest'])
 await until(()=>!lastActions(a)[c.frame.own])
 const legacy=await join(t,'D',{social:true,outdoors:true})
 assert.deepEqual(legacy.events.find(f=>f.full).actionKeys,[])
 assert.equal(legacy.frame.actions,undefined)
 const pos=a.frame.people.find(r=>r[0]===id).slice(4,6)
 const n=b.frame.no
 a.command('face',{goal:[pos[0]+20,pos[1]-20]})
 await until(()=>b.frame.no>n&&b.frame.people.find(r=>r[0]===id)[6]===4)
 assert.equal(lastActions(b)[id].actionInstanceId,dance.actionInstanceId)
 assert.deepEqual(a.frame.people.find(r=>r[0]===id).slice(4,6),pos)
 c.ws.terminate()
 await once(c.ws,'close')
 const again=await join(t,'C',desktop)
 assert.equal(lastActions(again)[id].startedAt,dance.startedAt)
 const watch=await join(t,'A',desktop)
 watch.command('actionStart',option(a,'wave'))
 assert.equal((await watch.next('actionResult')).reason,'readonly')
 watch.command('take')
 await until(()=>watch.frame.active&&!lastActions(b)[id])
 assert.equal(lastActions(b)[b.frame.own].actionKey,'rest')
 b.ws.terminate()
 await until(()=>!lastActions(watch)[b.frame.own])
 await logout(legacy,a,watch,again)
})

test('NPC-4J · chạy, từ chối lệnh giả, dừng đúng lượt, trở về chạy và đổi cảnh',async t=>{
 const a=await join(t,'E',desktop),id=a.frame.own
 const row=()=>a.frame.people.find(r=>r[0]===id)
 const command=async(op,params,reason)=>{
  const {seq}=a.command(op,params)
  await until(()=>a.events.some(e=>e.type==='actionResult'&&e.seq===seq&&e.reason===reason))
 }
 const [x,y]=row().slice(4,6)
 a.command('pointNow',{goal:[x+16,y],pace:'run'})
 await until(()=>row()[12]==='run')
 await command('actionStart',{...option(a,'wave'),duration:100,playbackSpeed:5},'format')
 await command('actionStart',{...option(a,'wave'),catalog:'old'},'stale')
 await command('actionStart',option(a,'idle'),'unavailable')
 assert.equal(row()[12],'run')
 a.command('actionStart',option(a,'dance'))
 const s=await until(()=>lastActions(a)[id])
 assert.equal(row()[12],'idle')
 const foot=row().slice(4,6)
 await delay(250)
 assert.deepEqual(row().slice(4,6),foot)
 a.command('pointNow',{goal:[x+16,y],pace:'run'})
 await until(()=>row()[12]==='run'&&!lastActions(a)[id])
 a.command('actionStart',option(a,'dance'))
 const second=await until(()=>lastActions(a)[id])
 await command('actionStop',{actionInstanceId:s.actionInstanceId},'stale')
 assert.equal(lastActions(a)[id].actionInstanceId,second.actionInstanceId)
 a.command('actionStop',{actionInstanceId:second.actionInstanceId})
 await until(()=>!lastActions(a)[id])
 await delay(220)
 a.command('actionStart',option(a,'rest'))
 await until(()=>lastActions(a)[id])
 a.command('pointNow',{goal:[x+15,y]})
 assert.equal((await a.next('reject')).reason,'locked')
 a.command('scene',{outdoors:false})
 await until(()=>!lastActions(a)[id])
 await logout(a)
})

test('NPC-4I · đồng ý gặp và trò chuyện khóa hướng, kết thúc cho phép quay và đi đến cảng',async t=>{
 const pc=desktop
 const a=await join(t,'A',pc),b=await join(t,'B',pc)
 const phase=(c,key)=>until(()=>c.events.find(f=>f.type==='social'&&f.phase===key),14500)
 const [target,ticket]=await until(()=>a.frame.contacts?.find(([id])=>id===b.frame.own))
 a.command('greet',{target,ticket,autoGreet:true})
 const invite=await phase(b,'invite')
 b.command('answer',{meeting:invite.meeting,accept:true})
 const chat=await phase(a,'chat')
 assert.equal(chat.meeting,(await phase(b,'chat')).meeting)
 for(const [sender,recipient] of [[a,b],[b,a]]){
  const payment={request:randomUUID(),amount:'0.25000000',meeting:chat.meeting}
  sender.command('payment',{...payment,meeting:randomUUID()})
  await until(()=>sender.events.some(e=>e.event==='payment'&&e.status==='chat_closed'))
  for(const [amount,status] of [['0.00999999','invalid_amount'],['3.00000000','limit_exceeded']]){
   const request=randomUUID()
   sender.command('payment',{...payment,request,amount})
   await until(()=>sender.events.some(e=>e.event==='payment'&&e.request===request&&e.status===status))
   assert.ok(!recipient.events.some(e=>e.event==='credit'&&e.amount===amount))
  }
  sender.command('payment',payment)
  await until(()=>recipient.events.some(e=>e.event==='credit'&&e.amount===payment.amount))
  assert.ok(sender.events.some(e=>e.event==='payment'&&e.status==='sent'&&e.request===payment.request))
  assert.ok(sender.events.every(e=>e.type==='social'||!JSON.stringify(e).includes(payment.amount)))
 }
 a.command('actionStart',option(a,'dance'))
 assert.equal((await a.next('actionResult')).reason,'readonly')
 const row=()=>a.frame.people.find(r=>r[0]===a.frame.own)
 const pos=row().slice(4,7)
 const goal=[pos[0],pos[1]+(pos[2]===10?-30:30)]
 a.command('face',{goal})
 assert.equal((await a.next('faceResult')).reason,'readonly')
 assert.deepEqual(row().slice(4,7),pos)
 b.command('endChat',{meeting:chat.meeting})
 await until(()=>a.events.find(f=>f.event==='closed'))
 const expired=randomUUID()
 a.command('payment',{meeting:chat.meeting,request:expired,amount:'0.01000000'})
 await until(()=>a.events.some(f=>f.event==='payment'&&f.request===expired&&f.status==='chat_closed'))
 const n=a.frame.no
 a.command('face',{goal})
 await until(()=>a.frame.no>n&&row()[6]!==pos[2])
 a.command('door',{house:'port'})
 await a.next('ok')
 assert.equal(row()[12],'walk')
 for(const c of [a,b]){c.send({op:'logout'});await once(c.ws,'close')}
})

test('ICC-NPC-04I · quyền quản trị độc lập với cá thể Arthur', async t => {
  const owner = await join(t,'captain')
  assert.notEqual(owner.frame.own,'NPC_001')
  assert.equal(owner.frame.people.filter(row => row[2] === 'NPC_001').length,1)
  await until(()=>owner.frame.configVersion===7)
  const captain=owner.frame.people.find(row=>row[2]==='NPC_001')
  const me=owner.frame.people.find(row=>row[0]===owner.frame.own)
  assert.equal(me[3],'Guest captain')
  assert.equal(me[19],'npc_001')
  assert.notEqual(owner.frame.instances[me[0]].instanceId,owner.frame.instances[captain[0]].instanceId)
  const status=async()=>fetch(base+'/character-config',{headers:{origin:'https://control.rivebase.com',...authHeader('captain')}}).then(r=>r.json())
  assert.equal((await status()).synced,false)
  owner.send({op:'configAck',version:7,epoch:owner.frame.epoch})
  await until(async()=>(await status()).synced)
  assert.equal((await fetch(base+'/character-config',{headers:{origin:'https://other.example'}})).status,403)
  owner.send({op:'logout'})
  await once(owner.ws,'close')
})

test('ICC-NPC-04I · cùng tài khoản chỉ điều khiển một cá thể đã gán',async t=>{
 const a=await join(t,'captain',desktop),b=await join(t,'A',desktop)
 await until(()=>a.frame.online===2)
 const {own,seat}=a.frame,instance=a.frame.instances[own]
 assert.equal(a.events.find(f=>f.full).npcTalk,true)
 assert.equal(b.events.find(f=>f.full).npcTalk,false)
 for(const c of [a,b]){
  c.command('carSwitch',{characterId:'worker',assetVersion:3})
  assert.equal((await c.next('reject')).reason,'readonly')
 }
 for(const id of ['NPC_001',b.frame.own]){
  const cmd=a.command('point',{id,goal:[0,0]})
  const denied=await until(()=>a.events.find(f=>f.type==='reject'&&f.seq===cmd.seq))
  assert.equal(denied.reason,'stale')
 }
 b.command('npcTalk',{task:'start',target:'NPC_001',language:'vi'})
 assert.equal((await b.next('npcTalk')).event,'problem')
 assert.equal(a.events.some(f=>f.type==='npcTalk'),false)
 assert.equal(a.frame.seat,seat)
 const mirror=await join(t,'captain',desktop)
 assert.equal(mirror.frame.active,false)
 assert.equal(mirror.frame.own,own)
 assert.equal(mirror.frame.instances[own].instanceId,instance.instanceId)
 assert.equal(mirror.frame.online,2)
 mirror.command('take')
 await a.next('watch')
 await until(()=>mirror.frame.active)
 assert.equal(mirror.frame.instances[own].characterId,instance.characterId)
 for(const c of [a,mirror]){c.send({op:'logout'});await once(c.ws,'close')}
 const fresh=await join(t,'captain',desktop)
 const me=fresh.frame.instances[fresh.frame.own]
 assert.equal(me.instanceId,instance.instanceId)
 assert.equal(me.characterId,instance.characterId)
 for(const c of [fresh,b]){c.send({op:'logout'});await once(c.ws,'close')}
})

test('CF-04J · cùng mẫu, cá thể và ghế riêng, từ chối điều khiển ngoài Human',async t=>{
 const a=await join(t,'A')
 for(const mode of ['AI','Script','None']){
  const b=await join(t,mode,desktop)
  b.command('actionStart',{actionKey:'dance',catalog:'x'})
  assert.equal((await b.next('actionResult')).reason,'readonly')
  const {instances,own}=b.frame
  assert.equal(instances[own].controller,mode)
  assert.equal(instances[own].characterId,instances[a.frame.own].characterId)
  assert.notEqual(instances[own].instanceId,instances[a.frame.own].instanceId)
  assert.equal(b.frame.active,false)
  assert.equal(b.frame.people.find(x=>x[0]===own)[3],'Guest '+mode)
  b.command('take')
  assert.equal((await b.next('reject')).reason,'readonly')
  b.command('face',{goal:[1,1]})
  assert.equal((await b.next('faceResult')).reason,'readonly')
  b.send({op:'logout'})
  await once(b.ws,'close')
 }
 a.command('point',{goal:[0,0],controller:'Human',instanceId:a.frame.instances[a.frame.own].instanceId})
 assert.equal((await a.next('error')).reason,'format')
})

test('HUD-02 · chỉ Actor vẫy tay, hướng nhìn lấy từ cá thể đích trong phòng',async t=>{
 const a=await join(t,'A',desktop),b=await join(t,'B',desktop)
 const id=a.frame.own,target=b.frame.own
 await until(()=>a.frame.instances[target])
 const {instanceId,characterId}=a.frame.instances[target]
 const row=k=>a.frame.people.find(r=>r[0]===k)
 const from=row(id).slice(4,6),to=row(target).slice(4,7)
 const look=[target,instanceId,characterId]
 const action=option(a,'wave')
 a.command('actionStart',{...action,look:[target,'old',characterId]})
 assert.equal((await a.next('actionResult')).reason,'stale')
 a.command('actionStart',{...action,look})
 const wave=await until(()=>b.events.find(e=>e.actions?.[id]?.actionKey==='wave'))
 assert.equal(wave.actions[target],undefined)
 assert.equal(wave.actions[id].characterInstanceId,a.frame.instances[id].instanceId)
 const me=wave.people.find(r=>r[0]===id)
 assert.deepEqual(me.slice(4,6),from)
 assert.equal(me[6],bearing([to[0]-from[0],to[1]-from[1]],16))
 assert.deepEqual(wave.people.find(r=>r[0]===target).slice(4,7),to)
 assert.equal(b.events.some(e=>e.type==='social'&&e.event==='meeting'),false)
 await logout(a,b)
})
test('SPEECH-01 · verified WebSockets, private/public switch, outsider excluded and no replay',async t=>{
 const pc={...desktop,speech:1}
 const a=await join(t,'A',pc),b=await join(t,'B',pc),c=await join(t,'C',pc)
 const all=[a,b,c]
 for(const client of all){
  const cfg=await client.next('speechSettings')
  assert.equal(cfg.settings.debug,undefined)
  const {seat,epoch}=client.frame
  client.send({op:'speechView',w:1920,h:1080,x:0,y:0,level:3,seat,epoch})
 }
 const [target,ticket]=await until(()=>a.frame.contacts?.find(([id])=>id===b.frame.own))
 a.command('greet',{target,ticket,autoGreet:true})
 const invite=await until(()=>b.events.find(f=>f.phase==='invite'),14500)
 b.command('answer',{meeting:invite.meeting,accept:true})
 const {meeting}=await until(()=>a.events.find(f=>f.phase==='chat'),14500)
 a.command('say',{meeting,text:'private hello',mid:1,visibility:'private'})
 await until(()=>b.events.find(f=>f.type==='speech'&&f.text==='private hello'))
 assert.ok(!JSON.stringify(c.events).includes('private hello'))
 a.command('say',{meeting,text:'public hello',mid:2,visibility:'public'})
 const event=await until(()=>c.events.find(f=>f.type==='speech'&&f.text==='public hello'))
 assert.equal(event.participant,false)
 assert.equal(event.meeting,undefined)
 assert.notEqual(event.conversation,meeting)
 assert.equal(event.visibility,'public')
 assert.ok(!c.events.some(e=>e.event==='speech'))
 await delay(300)
 assert.equal(c.events.filter(e=>e.type==='speech').length,1)
 assert.ok(!JSON.stringify(c.events).includes('private hello'))
 await logout(...all)
})

test('CLOCK-01A · khách, vào muộn, đồng bộ lại và nối lại dùng chung mốc',async t=>{
 const guest=await until(async()=>(await (await fetch(base+'/presence',{headers:authHeader()})).json()).clock)
 const endpoint=base+'/island-timeline?fromMs='+guest.serverTime+'&toMs='+(guest.serverTime+3600000)
 const reply=await fetch(endpoint,{headers:{origin,...authHeader()}})
 assert.equal(reply.status,200)
 assert.equal(reply.headers.get('access-control-allow-origin'),origin)
 const page=await reply.json()
 assert.equal(page.available,false)
 assert.equal(page.phases[0].cycleNumber,guest.light.cycleNumber)
 assert.deepEqual(page.events,[])
 assert.equal((await fetch(endpoint+'&islandId=other',{headers:authHeader()})).status,403)
 assert.equal((await fetch(endpoint,{headers:{origin:'https://other.example'}})).status,403)
 assert.equal((await fetch(endpoint,{method:'POST'})).status,405)
 assert.equal((await fetch(endpoint+'&toMs=4',{headers:authHeader()})).status,400)
 assert.equal((await fetch(base+'/island-timeline?fromMs=1&toMs=9999999999',{headers:authHeader()})).status,400)
 assert.equal(guest.revision,3)
 assert.equal(guest.updatedBy,undefined)
 const cfg=await (await fetch(base+'/clock-config',{headers:{origin:'https://control.rivebase.com',...authHeader('captain')}})).json()
 assert.equal(cfg.realAnchorAt,guest.realAnchorAt)
 assert.equal(cfg.light.version,1)
 assert.equal(cfg.light.windowId,guest.light.windowId)
 assert.ok(Number.isSafeInteger(cfg.light.cycleNumber)&&cfg.light.cycleNumber>0)
 assert.equal(cfg.light.cycleNumber,guest.light.cycleNumber)
 assert.ok(cfg.light.startMs<=cfg.serverTime&&cfg.serverTime<cfg.light.endMs)
 assert.equal((await fetch(base+'/clock-config',{headers:{origin,...authHeader()}})).headers.get('access-control-allow-origin'),origin)
 assert.equal((await fetch(base+'/clock-config',{headers:{origin:'https://other.example'}})).status,403)
 assert.equal((await fetch(base+'/clock-config',{method:'POST'})).status,405)
 for(const name of ['A','B','A','captain']){
  const client=await join(t,name)
  const initial=await client.next('frame')
  assert.equal(initial.clock.realAnchorAt,guest.realAnchorAt)
  assert.equal(initial.clock.serverTime,initial.time)
  assert.equal(initial.clock.light.windowId,cfg.light.windowId)
  assert.equal(initial.serverVersion,'PORT-01')
  assert.equal(initial.clock.light.cycleNumber,guest.light.cycleNumber)
  assert.equal(initial.configVersion,7)
  client.send({op:'sync',clock:{paused:true,revision:10}})
  const sync=await until(()=>client.events.find(x=>x.type==='frame'&&x.full&&x.no>initial.no))
  assert.equal(sync.clock.light.cycleNumber,guest.light.cycleNumber)
  assert.equal(sync.clock.paused,false)
  assert.equal(sync.clock.revision,3)
  assert.equal(sync.clock.gameTotalMs-guest.gameTotalMs,(sync.time-guest.serverTime)*4)
  assert.ok(client.events.filter(x=>x.type==='frame'&&!x.full).every(x=>!x.clock))
  client.send({op:'logout'})
  await once(client.ws,'close')
 }
})

test('HUD-02B · lệnh gần đi ngay, lệnh trùng chân dừng, lệnh xa không hỏi lại',async t=>{
 const client=await join(t,'D',desktop)
 const row=()=>client.frame.people.find(x=>x[0]===client.frame.own)
 const [x,y]=row().slice(4,6)
 client.command('pointNow',{goal:[x+1,y]})
 await until(()=>row()[12]==='walk'&&row()[4]>x)
 client.command('pointNow',{goal:row().slice(4,6)})
 await until(()=>row()[12]==='idle')
 client.command('pointNow',{goal:[x+17,y]})
 await until(()=>row()[12]==='walk')
 client.command('pointNow',{goal:[x+8,y],pace:'run'})
 await until(()=>row()[12]==='run')
 assert.ok(client.events.every(e=>e.type!=='frame'||!e.people.some(r=>r[0]===e.own&&r[12]==='preview')))
 client.command('cancel',{cmd:row()[10],rev:row()[11]})
 await until(()=>row()[12]==='idle')
 client.send({op:'logout'})
 await once(client.ws,'close')
})

test('HUD-03 · one run to a free slot, no greeting, walk on next order and stop on scene change',async t=>{
 const a=await join(t,'A',desktop),b=await join(t,'B',desktop),id=a.frame.own
 const row=c=>c.frame.people.find(r=>r[0]===id)
 const target=b.frame.own
 await until(()=>a.frame.instances[target])
 const run={pace:'run',target,targetInstance:a.frame.instances[target].instanceId}
 const rejected=async fields=>{
  const {seq}=a.command('pointNow',fields)
  await until(()=>a.events.some(f=>f.type==='reject'&&f.seq===seq))
 }
 await rejected({...run,targetInstance:'stale'})
 await rejected({...run,target:id,targetInstance:a.frame.instances[id].instanceId})
 await rejected({...run,goal:[1,2]})
 await rejected({pace:'fast',goal:[1,2]})
 await rejected({pace:'run',goal:[999,0]})
 await rejected({pace:'run',goal:[1,2],start:[0,0]})
 const [x,y]=row(a).slice(4,6)
 a.command('pointNow',{goal:[x+18,y]})
 await until(()=>row(a)[12]==='walk'&&row(a)[4]>x+0.6)
 a.command('pointNow',run)
 await until(()=>row(a)[12]==='run'&&row(b)[12]==='run')
 const frame=b.events.findLast(e=>e.routes?.[id])
 const dest=frame.routes[id].at(-1)
 const peer=b.frame.people.find(r=>r[0]===target)
 assert.ok(Math.hypot(dest[0]-peer[4],dest[1]-peer[5])>=.7)
 assert.ok(!b.events.some(e=>e.type==='social'&&e.event==='meeting'))
 a.command('pointNow',{goal:[x+17,y]})
 await until(()=>row(b)[12]==='walk')
 a.command('pointNow',{goal:[x+12,y],pace:'run'})
 await until(()=>row(b)[12]==='run')
 a.command('scene',{outdoors:false})
 await until(()=>row(b)[12]==='idle')
 await rejected(run)
 await logout(a,b)
})

test('PORT-01 · two WebSockets cross the former office without a position correction',async t=>{
 const a=await join(t,'A',desktop),b=await join(t,'B',desktop)
 const id=a.frame.own,row=c=>c.frame.people.find(r=>r[0]===id)
 await until(()=>row(b)&&a.frame.online===2)
 const goal=[-128.25,242.75]
 a.command('pointNow',{goal,pace:'run'})
 await until(()=>row(a)[12]==='run'&&row(b)[12]==='run')
 const near=c=>Math.hypot(row(c)[4]-goal[0],row(c)[5]-goal[1])<.2
 await until(()=>row(a)[12]==='idle'&&row(b)[12]==='idle'&&near(a)&&near(b),25000)
 const frames=c=>new Map(c.events.filter(f=>f.type==='frame').map(f=>[f.tick,f.people.find(r=>r[0]===id)]))
 const peer=frames(b)
 let matches=0,previous=Infinity
 for(const [tick,r] of frames(a)){
  if(!r)continue
  const d=Math.hypot(r[4]-goal[0],r[5]-goal[1])
  assert.ok(d<=previous+.1,'no snapback')
  previous=d
  if(!peer.get(tick)||r[12]!=='run')continue
  assert.deepEqual(peer.get(tick).slice(4,14),r.slice(4,14))
  matches++
 }
 assert.ok(matches>3)
 assert.deepEqual(row(a).slice(4,7),row(b).slice(4,7))
 await logout(a,b)
})

test('HUD-05 • owner and manager save with the same receipt as a resident',async t=>{
 for(const name of ['captain','B']){
  const peer=await join(t,name)
  const done=once(peer.ws,'close')
  peer.command('characterExit')
  assert.equal((await peer.next('characterExit')).saved,true)
  await done
 }
})
test('HUD-05 • interrupted transport removes online presence, grace then expires, no phantom actor',async t=>{
 const watcher=await join(t,'C'),a=await join(t,'D')
 const id=a.frame.own
 await until(()=>watcher.frame.online===2)
 a.ws.terminate()
 await until(()=>watcher.frame.online===1)
 await until(()=>!watcher.frame.people.some(row=>row[0]===id),14000)
 const back=await join(t,'D')
 assert.notEqual(id,back.frame.own)
 assert.equal(back.frame.active,true)
 await logout(back,watcher)
})

test('HOUSE-ENTER-01 · server route, scoped observation, reconnect, blocked movement, exit',async t=>{
 const options={social:true,buildings:1,outdoors:true,pointer:true}
 const a=await join(t,'enterA',options),b=await join(t,'enterB',options)
 const house='p1'
 assert(a.events.find(f=>f.full).entry.includes(house))
 assert.deepEqual(b.events.find(f=>f.full).entry,[])
 b.command('building',{task:'enter',house})
 assert.equal((await b.next('buildingResult')).reason,'access')
 const phase=(c,state)=>c.events.some(f=>f.occupants?.some(o=>o.state===state&&o.key===house))
 a.command('building',{task:'enter',house})
 await until(()=>phase(a,'ENTERING_BUILDING'),14000)
 await until(()=>phase(a,'INSIDE_BUILDING'))
 assert(!phase(b,'INSIDE_BUILDING'))
 const watch=c=>c.send({op:'buildingView',epoch:c.frame.epoch,seat:c.frame.seat,keys:[house]})
 watch(b)
 await until(()=>phase(b,'INSIDE_BUILDING'))
 const shown=b.events.find(f=>f.occupants?.length).occupants[0]
 assert.deepEqual(Object.keys(shown).sort(),['badge','id','key','state'])
 assert.equal(shown.badge[3],4)
 a.command('pointNow',{goal:[1,1]})
 assert.equal((await a.next('reject')).reason,'readonly')
 a.send({op:'logout'});await once(a.ws,'close')
 const again=await join(t,'enterA',options)
 assert(phase(again,'INSIDE_BUILDING'))
 again.command('building',{task:'exit'})
 await until(()=>phase(again,'EXITING_BUILDING'))
 await until(()=>again.frame.occupants?.length===0)
 assert.equal(again.frame.occupants.length,0)
 for(const c of [again,b]){c.send({op:'logout'});await once(c.ws,'close')}
})
