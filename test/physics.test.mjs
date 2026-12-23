// NPC-4E2 comparison with its original NPC-4E1 reference positions.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepare,build,banks} from '../Shared/world.mjs'
import {swept} from '../Shared/crowd/traffic.js'
import {Scene} from './fixtures/scenes.js'
import demo from './fixtures/demo.cjs'
import previous from './fixtures/physics.json' with {type:'json'}
import signature from './fixtures/signature.json' with {type:'json'}

for(const e of demo)e.residence.yard=template(e.residence.modelId,+e.parcel.parcelId.slice(1))
const map=build(prepare(demo))
const engine={banks,homeBank:banks.get('NPC_001'),bind(){}}
const create=mode=>new Scene(engine,map.nav,1,mode,20)

test('HUD-02B · giữ lưới, dung sai đến nơi và ngưỡng đi bộ theo điểm bấm',()=>{
  assert.equal(map.grid.keys.length,103600)
  assert.deepEqual(map.signature,signature)
  const w=create('meet'),a=w.people[0]
  for(const d of [0,.1,.5,2.99,3,3.01,12,12.01]){
    const direction=a.direction
    assert.ok(w.request(a,plus(a.position,[1,0],d),{byClick:true}))
    assert.equal(a.trip?.pending??false,false)
    assert.equal(a.trip?a.trip.run?'run':'walk':'idle',d<.18?'idle':d<=12?'walk':'run')
    if(d<.18)assert.equal(a.direction,direction)
  }
})
for(const [mode,v] of Object.entries(previous)){
  test('NPC-4E2 movement: '+mode,()=>{
    const w=create(mode),[a]=w.people
    const initial=w.people.slice()
    let min=99,pairs=0
    for(let i=0;i<(['free','depth'].includes(mode)?1800:540);i++){
      if(i===165&&mode==='narrow')w.request(a,w.away)
      const old=new Map(w.people.map(p=>[p,p.position]))
      w.step()
      for(const p of w.people){
        const from=old.get(p),u=minus(p.position,from)
        assert.ok(w.grid.clear(from,p.position))
        for(const q of w.people)if(q.rank>p.rank){
          const start=old.get(q)
          min=Math.min(min,swept(from,u,start,minus(q.position,start)))
          assert.ok(dot(minus(from,start),minus(p.position,q.position))>=0)
          pairs++
        }
      }
    }
    const players=initial.filter(p=>p.rank!==99&&v.players.some(q=>q[0]===p.id))
      .map(p=>[p.id,p.position,p.lastEvent?.kind??null])
    assert.deepEqual(players,v.players)
    assert.equal(pairs,v.pairs)
    assert.ok(min>=.7 && Math.abs(min-v.min)<1e-9)
    assert.equal(w.stats.hits,0)
  })
}
