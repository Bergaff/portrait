import alerts from '../ops/alerts.mjs'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const db=new DatabaseSync(':memory:')
db.exec(readFileSync('migrations/0001_budget.sql','utf8'))
db.exec(`INSERT INTO orders(ref,digest,price,fee,other,started,status) VALUES
 ('order','1',499,60,135,'2026-04-04 23:59:59','done'),
 ('test:1','2',0,0,0,'2026-04-04','done'),
 ('next','3',499,60,135,'2026-04-05','done');
 INSERT INTO traffic(day,previews) VALUES ('2026-04-04',7)`)
const state=new Map(), messages=[], tasks=[]
const ctx={waitUntil:p=>tasks.push(p)}
const env={ADMIN_TELEGRAM_ID:'123',TELEGRAM_BOT_TOKEN:'fake',SUPPORT_FORWARD_TO:'owner@example.org',
  STATE:{get:k=>state.get(k),put:(k,v)=>state.set(k,v),delete:k=>state.delete(k)},
  LEDGER:{prepare:sql=>({bind:day=>({first:()=>db.prepare(sql).get({'?1':day})})})}}
let online=true
global.fetch=async (url,options)=>{
  if(url.startsWith('https://api.telegram.org/')){
    const body=JSON.parse(options.body)
    assert.equal(body.chat_id,'123')
    messages.push(body.text)
    return Response.json({ok:true})
  }
  return url.endsWith('health')?Response.json({status:'healthy'}):new Response(online?'id="analyze-btn"':'error')
}
async function tick(){
  await alerts.scheduled({scheduledTime:Date.parse('2026-04-05T00:10:00Z')},env,ctx)
  await Promise.all(tasks.splice(0))
}
await tick()
assert.match(messages[0],/обзоры — 7.*платные разборы — 1.*Тестовые — 1/s)
online=false
await tick()
assert.equal(messages.length,1)
await tick()
await tick()
assert.equal(messages.length,2)
online=true
await tick()
assert.match(messages[2],/снова доступны/)
let target
await alerts.email({to:'support@cityportrait.app',from:'private',forward:t=>target=t},env,ctx)
await Promise.all(tasks)
assert.equal(target,env.SUPPORT_FORWARD_TO)
assert.match(messages[3],/Новое письмо/)
assert.doesNotMatch(messages.join(' '),/private|owner@example/)
console.log('Daily counts, outage, recovery, email forwarding and redaction OK')
