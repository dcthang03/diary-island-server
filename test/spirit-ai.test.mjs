import test from 'node:test'
import assert from 'node:assert/strict'
import {Talks} from '../Server/talks.mjs'
import {tagMessage} from '../Server/messages.mjs'
test('AI Spirit · only the player’s personal meter may explain a quota denial',()=>{
 const talks=new Talks({}),msg=code=>talks.error({language:'vi'},code)
 assert.match(msg('personal_spirit_exhausted'),/Personal Spirit/)
 for(const code of ['public_locked','public_unconfigured','npc_daily_token_limit','npc_monthly_token_limit',
  'npc_daily_budget_exceeded','npc_monthly_budget_exceeded','connection_budget','npc_budget','provider_budget','global_budget']){
  for(const language of ['vi','en'])for(const role of ['resident','manager','owner']){
   const session={language,m:{role}}
   assert.equal(talks.error(session,code),talks.error(session,'unavailable'))
  }
  const safe=tagMessage({type:'npcTalk',code,final:true,text:'internal',message:'internal'})
  assert.equal(safe.code,'npc_pause')
  assert.equal(safe.text,safe.message)
  assert.doesNotMatch(safe.text,/internal/)
 }
 assert.match(msg('api_key'),/bên ngoài/)
 assert.match(msg('provider_rate'),/tốc độ/)
 assert.match(msg('usage_reconciliation_pending'),/đối soát/)
 assert.doesNotMatch(msg('connection_budget'),/USD|token|API|key/i)
})
