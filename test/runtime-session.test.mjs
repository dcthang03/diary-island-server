import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runtimeSession} from '../Server/runtime-session.mjs'
const credentials={email:'fixture@example.test',password:'test-only-password'}
const session={access_token:'fixture-token',user:{app_metadata:{diary_runtime:true}}}
test('serializes concurrent sign-in, then reuses session',async()=>{
 let active=null,signs=0,logs=0
 const auth={getSession:async()=>({data:{session:active}}),signInWithPassword:async()=>{signs++;active=session;return {data:{session}}}}
 const ensure=runtimeSession(auth,credentials,()=>logs++)
 await Promise.all([ensure(),ensure(),ensure()])
 await ensure()
 assert.equal(signs,1);assert.equal(logs,1)
})
test('rejects regular users, failures and missing credentials without fallback',async()=>{
 const regular={access_token:'fixture-token',user:{app_metadata:{}}}
 await assert.rejects(runtimeSession({getSession:async()=>({data:{session:regular}})},credentials)(),/Invalid runtime account/)
 await assert.rejects(runtimeSession({getSession:async()=>({data:{session:null}}),signInWithPassword:async()=>({error:{message:'private details'}})},credentials)(),/Runtime authentication failed/)
 await assert.rejects(runtimeSession({}, {})(),/Runtime authentication is required/)
})
test('missing or expired session reauthenticates on next read',async()=>{
 let active=session,signs=0
 const ensure=runtimeSession({getSession:async()=>({data:{session:active}}),signInWithPassword:async()=>{signs++;return {data:{session}}}},credentials)
 await ensure();active=null;await ensure();assert.equal(signs,1)
})
