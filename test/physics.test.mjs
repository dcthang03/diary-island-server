// NPC-4E2 comparison with its original NPC-4E1 reference positions.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import portSignature from './fixtures/port-01.json' with {type:'json'}
import {prepare,build,banks,World,onDeck,spawn,LaneGrid,NavigationController} from '../Shared/world.mjs'
import {swept} from '../Shared/crowd/traffic.js'
import {Scene} from './fixtures/scenes.js'
import demo from './fixtures/demo.cjs'
import previous from './fixtures/physics.json' with {type:'json'}
import signature from './fixtures/signature.json' with {type:'json'}

for(const e of demo)e.residence.yard=template(e.residence.modelId,+e.parcel.parcelId.slice(1))
const map=build(prepare(demo))
const engine={banks,homeBank:banks.get('NPC_001'),bind(){}}
const create=mode=>new Scene(engine,map.nav,1,mode,20)

test('HUD-02B · giữ lưới, dung sai đến nơi và đi bộ ở mọi khoảng cách',()=>{
  assert.equal(map.grid.keys.length,145753)
  assert.deepEqual(map.legacySignature,signature)
  assert.deepEqual(map.signature,portSignature)
  const w=create('meet'),a=w.people[0]
  for(const d of [0,.1,.3,.5,2.99,3,3.01,12,12.01,26]){
    const direction=a.direction
    assert.ok(w.request(a,plus(a.position,[1,0],d),{byClick:true}))
    assert.equal(a.trip?.pending??false,false)
    assert.equal(a.trip?a.trip.run?'run':'walk':'idle',d<.18?'idle':'walk')
    if(d<.18)assert.equal(a.direction,direction)
  }
})
test('PORT-01 · continuous square, road, piers, shoreline and retained posts',()=>{
 const {grid,nav}=map
 assert.ok(nav.walkable(spawn))
 for(let y=-112;y<=58;y++)for(let x=-196;x<=195;x++)assert.ok(nav.walkable(onDeck([x,y])),x+','+y)
 for(const [from,to] of [[[-102,-43],[91,22]],[[-178,-37],[180,17]],[[0,0],[-12,238]]])
  assert.ok(nav.direct(onDeck(from),onDeck(to)))
 for(const [x,y] of [[-158,145],[-10,235],[173,49],[-178,-44],[-25,196],[0,0]]){
  const p=onDeck([x,y])
  assert.ok(nav.walkable(p)&&nav.route(harbor,p)&&nav.route(p,harbor))
 }
 for(const xy of [[-91,63],[88,63],[200,66],[-30,98],[-170,153],[-30,249],[30,82],[-102,85],[-160,163],[-9,260],[14,207],[211,29]])
  assert.equal(nav.walkable(onDeck(xy)),false,'blocked '+xy)
 assert.ok(!nav.direct(onDeck([-160,146]),onDeck([-12,221])))
 assert.notEqual(grid.index((Math.floor(spawn[1]*4)+2048)*4096+Math.floor(spawn[0]*4)+2048),0)
})
test('PORT-01 · authoritative walk and run through former customs and freight',()=>{
 const world=new World(map,'port-01')
 const actor=world.add('port-walker',1,{model:'NPC_001',name:'Test'})
 for(const [xy,pace] of [[[-80,-30],'walk'],[[80,20],'run'],[[172,-52],'run']]){
  const dest=onDeck(xy)
  assert.ok(world.request(actor,dest,{byClick:true,pace}))
  assert.equal(actor.trip.run,pace==='run')
  for(let step=0;step<2400&&actor.trip;step++){
   const before=actor.position
   world.step()
   assert.ok(map.grid.clear(before,actor.position))
   assert.ok(dist(before,actor.position)<.6)
   assert.ok(dist(actor.position,world.captain.position)>=.7)
  }
  assert.ok(dist(actor.position,dest)<.2)
 }
})
// Keep the two original long replays against the pre-release collision raster.
const legacy=new NavigationController()
Object.defineProperty(legacy,'grid',{value:new LaneGrid(map.grid.terrain,true)})
assert.equal(legacy.grid.keys.length,103600)
const square={
 depth:{...previous.depth,min:.7020056951146365},
 free:{min:.702338884966478,pairs:378000,players:[
  previous.free.players[0],
  ['R03',[-133.55859965338288,217.783521632538],'reroute'],
  ['R04',[-167.6117783933839,151.80720920879364],'confirm'],
  ['R05',[-120.43479455131613,219.03798467952393],'confirm']
 ]}
}
for(const [mode,baseline] of Object.entries(previous)){
 for(const old of square[mode]?[true,false]:[false]){
  const v=old?baseline:square[mode]??baseline
  test((old?'NPC-4E2 legacy: ':'PORT-01 movement: ')+mode,()=>{
    const w=old?new Scene(engine,legacy,1,mode,20):create(mode),[a]=w.people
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
}
