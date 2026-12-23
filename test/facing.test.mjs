import {test} from 'node:test'
import assert from 'node:assert/strict'
import {face} from '../Server/facing.mjs'

test('NPC-4I · đủ 16 hướng, không đổi vị trí, tốc độ, pha hoặc hành trình',()=>{
 const actor={position:[12,-31],state:'Run',direction:1,phase:4,speed:6,trip:{path:[[32,5]],run:true}}
 const before=structuredClone(actor),p={m:{actor}}
 for(let k=0;k<16;k++){
  const t=k*Math.PI/8, x=Math.sin(t)*90,y=-Math.cos(t)*90
  assert.equal(face(p,{goal:[12+(x+y)/2,-31+(y-x)/2]},k*110),null)
  assert.deepEqual(actor,{...before,direction:k})
 }
 for(const goal of [[NaN,0],[0,Infinity],['3',0],[1],null,[1,2,3]])assert.equal(face(p,{goal},2000),'point')
 assert.equal(face(p,{goal:[12,-31]},2000),null)
 assert.equal(actor.direction,15)
 assert.equal(face(p,{goal:[12,1]},2010),'rate')
})
