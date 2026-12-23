import test from 'node:test'
import assert from 'node:assert/strict'
import {clientAnimation,simulationClip} from '../Server/car.mjs'

test('CAR · máy khách không quyết định trạng thái hoạt ảnh',()=>{
 const actor={state:'Walk',phase:2,atlas:{clips:{Idle:12,Walk:10}}}
 assert.equal(simulationClip(actor),'Walk')
 assert.equal(simulationClip({...actor,state:'drink'}),'Idle')
 assert.equal(clientAnimation({op:'ready',animationKey:'walk'}),true)
 assert.equal(clientAnimation({op:'playAnimation',key:'drink'}),true)
 assert.equal(clientAnimation({op:'point',goal:[10,11]}),false)
})
