import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runtime} from '../Server/runtime.mjs'

const local = {
  ALLOWED_ORIGINS:'http://127.0.0.1:4173,http://localhost:4173',
  SUPABASE_URL:'https://fixture.supabase.co',
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'
}
const render = {
  ...local, RENDER:'true', PORT:'10000',
  SUPABASE_RUNTIME_EMAIL:'fixture@example.test', SUPABASE_RUNTIME_PASSWORD:'fixture-password-for-tests',
  RENDER_EXTERNAL_URL:'https://fixture.onrender.com',
  ALLOWED_ORIGINS:'https://island.example,https://preview.example/'
}

test('local defaults to loopback and Render uses the assigned port and host', () => {
  assert.equal(runtime(local).bind, '127.0.0.1')
  const config = runtime(render)
  assert.equal(config.bind, '0.0.0.0')
  assert.equal(config.port, 10000)
  assert.deepEqual([...config.hosts], ['fixture.onrender.com'])
  assert.deepEqual([...config.origins], ['https://island.example','https://preview.example'])
})

test('invalid deployment settings fail closed', () => {
  for (const bad of [
    {PORT:undefined}, {PORT:'0'}, {PORT:'65536'}, {RENDER_EXTERNAL_URL:'http://fixture.onrender.com'},
    {ALLOWED_ORIGINS:'*'}, {ALLOWED_ORIGINS:'https://island.example/game'},
    {ALLOWED_ORIGINS:'http://island.example'}, {ALLOWED_ORIGINS:undefined},
    {SUPABASE_URL:'https://other.example'}, {SUPABASE_PUBLISHABLE_KEY:'wrong-type'},
    {MP_ALLOWED_USER_IDS:'malformed'}, {SUPABASE_RUNTIME_EMAIL:undefined}, {SUPABASE_RUNTIME_PASSWORD:'short'}
  ]) assert.throws(() => runtime({...render, ...bad}))
})
