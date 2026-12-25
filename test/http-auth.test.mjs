import test from 'node:test'
import assert from 'node:assert/strict'
import {httpReadAuth,protectedReadPaths,internalReadAuth} from '../Server/http-auth.mjs'
const tok=exp=>'aaa.'+Buffer.from(JSON.stringify({exp})).toString('base64url')+'.bbb'
test('guest, invalid, anonymous, runtime and expired users fail closed',async()=>{
 for(const user of [null,{id:'x',role:'anon'},{id:'x',role:'authenticated',is_anonymous:true},{id:'x',role:'authenticated',app_metadata:{diary_runtime:true}}]){
  const f=httpReadAuth(async()=>user,()=>1000)
  assert.equal(await f(undefined),false)
  assert.equal(await f('Bearer bad'),false)
  assert.equal(await f('Bearer '+tok(100)),false)
 }
 assert.equal(await httpReadAuth(async()=>({id:'u',role:'authenticated'}),()=>1000)('Bearer '+tok(1)),false)
})
test('validated users pass, concurrent checks coalesce, expiration cached only briefly',async()=>{
 let n=0,now=1000
 const f=httpReadAuth(async()=>{n++;return {id:'u',role:'authenticated'}},()=>now)
 const h='Bearer '+tok(100)
 assert.deepEqual(await Promise.all([f(h),f(h)]),[true,true]);assert.equal(n,1)
 now=32000;assert.equal(await f(h),true);assert.equal(n,2)
 now=100000;assert.equal(await f(h),false)
})
test('route coverage includes all browser reads',()=>assert.deepEqual([...protectedReadPaths].sort(),['/character-config','/clock-config','/island','/island-timeline','/presence']))


test('internal calendar requires correctly formatted secret and fails closed',async()=>{
 let n=0,now=1000
 const secret='a'.repeat(64),f=internalReadAuth(async()=>{n++;return secret},()=>now)
 assert.equal(await f(undefined),false)
 assert.equal(await f('wrong'),false)
 assert.equal(n,0)
 assert.equal(await f('b'.repeat(64)),false)
 assert.equal(await f(secret),true)
 assert.equal(n,1)
 now+=61000;assert.equal(await f(secret),true);assert.equal(n,2)
 assert.equal(await internalReadAuth(async()=>{throw Error()})(secret),false)
})
