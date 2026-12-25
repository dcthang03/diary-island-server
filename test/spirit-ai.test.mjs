import test from 'node:test'
import assert from 'node:assert/strict'
import {Talks} from '../Server/talks.mjs'
test('AI Spirit · private messages identify quota categories without provider details',()=>{
 const talks=new Talks({}),msg=code=>talks.error({language:'vi'},code)
 assert.match(msg('personal_spirit_exhausted'),/Personal Spirit/)
 assert.match(msg('npc_monthly_token_limit'),/Public Spirit/)
 assert.match(msg('npc_daily_budget_exceeded'),/ngân sách/)
 assert.match(msg('api_key'),/bên ngoài/)
 assert.match(msg('provider_rate'),/tốc độ/)
 assert.match(msg('usage_reconciliation_pending'),/đối soát/)
 assert.doesNotMatch(msg('connection_budget'),/USD|token|API|key/i)
})
