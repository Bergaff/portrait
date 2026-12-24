import {prepareSpend,spendStatus} from './apify-budget'
import type {Env,Lang,WorkerContext} from './env'
import {json, fail} from './http'
import {langNames,wrongLanguage,withoutRussianLabels} from './lang'
import {lavaCheck,lavaReady} from './lava'
import {usageStats} from './stats'

interface Statement {
  bind(...values:(number|string|null)[]):Statement
  run():Promise<{meta:{changes:number}}>
  first<T>():Promise<T|null>
  all():Promise<{results:unknown[]}>
}
export interface Ledger { prepare(sql:string):Statement }
type Settings = {enabled:number;daily:number;fee:number;other:number}
export const APIFY_CENTS=100
export const CHAT_LIMIT=10, CHAT_SECONDS=86400
const AI_CENTS=10
// Existing orders store 500 USD cents. New purchases store EUR cents on the
// first credit and zero on subsequent credits. No additional D1 columns.
const FX=101 // minimum USD cents received per euro, checked at manual issue
export const plans = [
  {name:'Single',count:1,eur:500,target:198},
  {name:'Compare',count:3,eur:979,target:150},
  {name:'Relocation',count:7,eur:1949,target:175}
].map(plan=>{
  // lava.top keeps 8% of every sale. `maxOther` is the largest "other costs per analysis"
  // that still leaves the target after the fee and the full Apify and AI reserve.
  const price=Math.floor(plan.eur*FX/100),fee=Math.ceil(price*8/100)
  return {...plan,price,fee,maxOther:Math.floor((price-fee-plan.target)/plan.count)-APIFY_CENTS-AI_CENTS}
})
const highestOther=Math.max(...plans.map(p=>p.maxOther))

export async function digest(text:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
// A public reference for manual payment, never an access token.
export async function buyerReference(env:Env,user:string) {
  if(!user) return fail(401,'Войдите перед оплатой.')
  if(!env.PORTRAIT_KV) return fail(503,'Оформление временно недоступно.')
  const owner=await digest(user)
  const buyer=(await digest('buyer:'+owner)).slice(0,20)
  const key='buyer:'+buyer
  if(!await env.PORTRAIT_KV.get(key)) await env.PORTRAIT_KV.put(key,owner)
  const balance=await env.LEDGER?.prepare("SELECT count(*) credits FROM orders WHERE owner=? AND status='ready' AND ref NOT LIKE 'test:%'").bind(owner).first<{credits:number}>()
  return json({buyer,credits:balance?.credits??null,checkout:lavaReady(env)},{headers:{'Cache-Control':'no-store'}})
}

/** The same limits as the manual issue, checked before the buyer pays. */
export async function salesOpen(db:Ledger,plan:typeof plans[number]) {
  return !!await db.prepare('SELECT 1 ok FROM limits_config WHERE id=1 AND enabled=1 AND other<=?')
    .bind(plan.maxOther).first()
}

/**
 * A confirmed payment is always credited, even if sales were switched off meanwhile.
 * `deductedEur` is the lava.top fee plus the discount: the price column holds the list
 * price, because it also tells which plan the credit belongs to.
 * One statement: a repeated call or a refund that came first adds nothing.
 */
export async function creditPurchase(db:Ledger,owner:string,plan:typeof plans[number],invoice:string,deductedEur:number) {
  const ref='lava-'+invoice
  const rows=Array.from({length:plan.count},(_,i)=>[i?ref+':'+(i+1):ref,crypto.randomUUID(),i?0:plan.eur])
  const fee=Math.max(0,Math.round(deductedEur*FX))
  const res=await db.prepare(`WITH credits(ref,digest,price) AS (VALUES ${rows.map(()=>'(?,?,?)').join(',')})
    INSERT INTO orders(ref,digest,price,fee,other,owner)
    SELECT ref,digest,price,CASE WHEN price>0 THEN ? ELSE 0 END,other,? FROM credits CROSS JOIN limits_config
    WHERE id=1 AND EXISTS(SELECT 1 FROM payments WHERE invoice=? AND status='new') AND NOT EXISTS(SELECT 1 FROM orders WHERE ref=?)`)
    .bind(...rows.flat(),fee,owner,invoice,ref).run()
  return res.meta.changes===plan.count
}

export async function metric(env:Env, field:'previews'|'blocked'|'reports') {
  try {
    await env.LEDGER?.prepare(`INSERT INTO traffic(day,${field}) VALUES(date('now'),1)
      ON CONFLICT(day) DO UPDATE SET ${field}=${field}+1`).run()
  } catch { /* telemetry must not break public maps */ }
}

export async function admin(req:Request,env:Env,ctx:WorkerContext) {
  const token=env.ADMIN_TOKEN
  if(!token || token.length<32) return fail(401,'Нет доступа')
  const db=env.LEDGER
  if(!db) return fail(503,'Подключите D1 LEDGER и примените миграции')
  const auth=req.headers.get('authorization')
  const action=req.headers.get('x-cp-admin')
  // Keep the existing bearer API independent of browser sessions.
  if(action || !auth){
    const origin=new URL(req.url).origin
    if(!action || (req.method!=='GET' && req.headers.get('origin')!==origin) ||
       (req.headers.has('origin') && req.headers.get('origin')!==origin) ||
       (req.headers.has('sec-fetch-site') && req.headers.get('sec-fetch-site')!=='same-origin'))
      return fail(401,'Нет доступа')
    const cookie='__Host-cp_admin'
    const attrs='; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='
    const raw=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1)
    const key=raw && /^[a-f0-9-]{36}$/.test(raw)?await digest(token+':admin:'+raw):null
    if(action==='login' && req.method==='POST'){
      if(auth!=='Bearer '+token) return fail(401,'Проверьте ключ администратора')
      const id=crypto.randomUUID()
      await db.prepare('CREATE TABLE IF NOT EXISTS admin_sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)').run()
      await db.prepare('DELETE FROM admin_sessions WHERE expires<=unixepoch() OR id=?').bind(key).run()
      await db.prepare('INSERT INTO admin_sessions VALUES (?,unixepoch()+28800)').bind(await digest(token+':admin:'+id)).run()
      return json({ok:true},{headers:{'set-cookie':cookie+'='+id+attrs+'28800'}})
    }
    if(action==='logout' && req.method==='POST'){
      if(key) await db.prepare('DELETE FROM admin_sessions WHERE id=?').bind(key).run()
      return json({ok:true},{headers:{'set-cookie':cookie+'='+attrs+'0'}})
    }
    if(action!=='session'||!key||!await db.prepare('SELECT 1 FROM admin_sessions WHERE id=? AND expires>unixepoch()').bind(key).first())
      return fail(401,'Войдите в админку')
  } else if(auth!=='Bearer '+token) return fail(401,'Нет доступа')
  await prepareSpend(db)
  const config=await db.prepare('SELECT * FROM limits_config WHERE id=1').first<Settings>()
  if(!config) return fail(503,'Не найдены настройки бюджета')
  if(req.method==='GET'){
    const days=await db.prepare(`WITH dates AS (
      SELECT day FROM traffic UNION SELECT date(started) FROM orders WHERE started IS NOT NULL
      UNION SELECT date(issued) FROM orders UNION SELECT date('now')
    ), sales AS (SELECT date(issued) day,sum(price>0) sales,count(*) credits,sum(ref LIKE 'test:%') tests,
      sum(CASE WHEN price=500 AND issued<'2026-12-23' THEN price ELSE price*${FX}/100 END) revenue,sum(fee+other) expenses
      FROM orders GROUP BY 1), work AS (
      SELECT date(started) day,count(*) attempts,sum(status='done') done,sum(status='failed') failed,
      sum(status='running') running,sum(cached) hits,sum(places) places,sum(reviews) reviews,
      sum(questions) questions,sum(ai='deepseek') ai,sum(tokens_in) tin,sum(tokens_out) tout,
      sum(COALESCE(actor_usd,0)) actual,
      sum(CASE WHEN ref LIKE 'test:%' THEN COALESCE(actor_usd,0) ELSE 0 END) test_usd,
      sum(cached=0 AND actor_usd IS NULL) unknown_costs,sum(actor_usd IS NOT NULL AND cached=0) known
      FROM orders WHERE started IS NOT NULL GROUP BY 1)
      SELECT * FROM dates LEFT JOIN traffic USING(day) LEFT JOIN sales USING(day) LEFT JOIN work USING(day)
      WHERE dates.day>=date('now','-29 days') ORDER BY dates.day DESC`).all()
    await ensureReportDiagnostics(db)
    await ensureDiagnostics(db)
    const recent=await db.prepare(`SELECT ref,issued,started,status,cached,places,reviews,actor_usd,
      (SELECT cents FROM apify_holds WHERE run=orders.run) reserved,tokens_in tin,tokens_out tout,
      CASE WHEN ai LIKE 'apify:%' THEN 'Apify' WHEN ai='building' THEN 'Подготовка' ELSE ai END ai,
      status='running' AND started<datetime('now','-8 minutes') stale,
      d.reason,d.ai_code FROM orders LEFT JOIN report_diagnostics d ON d.run=orders.run
      ORDER BY orders.rowid DESC LIMIT 25`).all()
    const aiStatus=(await db.prepare('SELECT channel,code,updated FROM ai_status').all()).results
    const usage=await usageStats(db)
    return json({config,usage,aiStatus,spend:await spendStatus(db),days:days.results,recent:recent.results,plans,fx:FX,maxOther:highestOther,actor:APIFY_CENTS,ai:AI_CENTS,
      ready:!!(env.APIFY_TOKEN && (!env.APIFY_ACTOR_ID || env.APIFY_ACTOR_ID==="nwua9Gu5YrADL7ZDj") && env.PORTRAIT_KV && env.SUPABASE_SERVICE_KEY),deepseek:!!env.DEEPSEEK_API_KEY})
  }
  if(req.method!=='POST') return fail(405,'Метод недоступен')
  const b=await req.json().catch(()=>null) as (Settings & {action:string;ref:string;confirmed:boolean;plan?:string;buyer?:string;usd?:number})|null
  if(b?.action==='lava-check') return json(await lavaCheck(env,ctx))
  if(b?.action==='record-cost'){
    if(typeof b.ref!=='string' || typeof b.usd!=='number' || !Number.isFinite(b.usd) || b.usd<0 || b.usd>100)
      return fail(400,'Проверьте сумму в долларах.')
    const result=await db.prepare(`UPDATE orders SET actor_usd=? WHERE ref=? AND status='failed'
      AND cached=0 AND actor_usd IS NULL`).bind(b.usd,b.ref).run()
    return result.meta.changes===1?json({ok:true}):fail(409,'Расход уже указан или операция недоступна.')
  }
  if(b?.action==='config'){
    const limit=(b as {apifyCents?:number|null}).apifyCents
    if(limit!=null && (!Number.isInteger(limit)||limit<0||limit>10000)) return fail(400,'Лимит Apify должен быть от $0 до $100.')
    if(![0,1,2].includes(b.enabled)||![b.daily,b.other].every(Number.isInteger)||
       b.daily<1||b.daily>100||b.other<0||b.other>highestOther)
      return fail(400,'Проверьте лимиты. Прочие расходы на один анализ не должны превышать $'+(highestOther/100).toFixed(2)+'.')
    if(limit===null) await db.prepare('DELETE FROM apify_cap WHERE id=1').run()
    else if(limit!==undefined) await db.prepare('INSERT OR REPLACE INTO apify_cap VALUES(1,?)').bind(limit).run()
    await db.prepare('UPDATE limits_config SET enabled=?,daily=?,other=? WHERE id=1')
      .bind(b.enabled,b.daily,b.other).run()
    return json({ok:true})
  }
  let owner:string|null=null
  if(b?.action==='issue'||b?.action==='verify'){
    if(typeof b.buyer==='string' && /^[a-f0-9]{20}$/.test(b.buyer))
      owner=await env.PORTRAIT_KV?.get('buyer:'+b.buyer)
    if(!owner) return fail(400,'Проверьте номер покупателя из раздела «Тарифы».')
    if(b.action==='verify') return json({ok:true})
  }
  if(b?.action==='issue' && b.confirmed===true && typeof b.ref==='string' && /^[a-zA-Z0-9._-]{3,80}$/.test(b.ref)){
    const plan=plans.find(p=>p.name===(b.plan??'Single'))
    if(!plan) return fail(400,'Неизвестный тариф')
    // One atomic statement, including the duplicate payment check. Colons
    // are reserved for child credits and cannot occur in a payment reference.
    const rows=await Promise.all(Array.from({length:plan.count},async(_,i)=>[
      i ? b.ref+':'+(i+1) : b.ref, crypto.randomUUID(), i ? 0 : plan.eur
    ]))
    const res=await db.prepare(`WITH credits(ref,digest,price) AS (VALUES ${rows.map(()=>'(?,?,?)').join(',')})
      INSERT INTO orders(ref,digest,price,fee,other,owner)
      SELECT ref,digest,price,CASE WHEN price>0 THEN ? ELSE 0 END,other,?
      FROM credits CROSS JOIN limits_config WHERE id=1 AND enabled=1 AND other<=?
      AND NOT EXISTS(SELECT 1 FROM orders WHERE ref=?)`)
      .bind(...rows.flat(),plan.fee,owner,plan.maxOther,b.ref).run()
    return res.meta.changes===plan.count ? json({plan:plan.name,credits:plan.count}) : fail(409,'Заказ уже существует или выдача выключена')
  }
  return fail(400,'Проверьте номер операции и подтверждение оплаты')
}

// Separate zero-revenue entries. The write reserves both daily budgets atomically.
export async function claimTest(env:Env,user:string,selection:string,reopen=false) {
  const db=env.LEDGER
  if(!db) return null
  const owner=await digest(user),area=await digest(selection),run=crypto.randomUUID()
  const key=await digest(run)
  const ticket={plan:'Тест',capacity:7}
  const result=reopen?null:await db.prepare(`INSERT INTO orders(ref,digest,price,fee,other,owner,area,run,started,status)
    SELECT ?,?,0,0,0,?,?,?,CURRENT_TIMESTAMP,'running' FROM limits_config
    WHERE id=1
    AND (SELECT count(*) FROM orders WHERE started>=date('now'))<daily
    AND (SELECT count(*) FROM orders WHERE ref LIKE 'test:%' AND started>=date('now'))<7
    AND NOT EXISTS(SELECT 1 FROM orders WHERE ref LIKE 'test:%' AND owner=? AND area=?
      AND ((status='running' AND started>=datetime('now','-1 hour')) OR (status='done' AND started>=datetime('now','-24 hours'))))`)
    .bind('test:'+run,key,owner,area,run,owner,area).run()
  if(result?.meta.changes===1) return {...ticket,run,key,replay:false}
  const previous=await db.prepare(`SELECT run FROM orders WHERE ref LIKE 'test:%' AND owner=? AND area=?
    AND status='done' AND started>=datetime('now','-24 hours')`).bind(owner,area).first<{run:string}>()
  if(previous) return {...ticket,run:previous.run,key:'',replay:true}
  const limits=await db.prepare(`SELECT enabled,daily,
    (SELECT count(*) FROM orders WHERE started>=date('now')) AS used,
    (SELECT count(*) FROM orders WHERE ref LIKE 'test:%' AND started>=date('now')) AS tests,
    EXISTS(SELECT 1 FROM orders WHERE owner=? AND area=? AND ref LIKE 'test:%' AND status='running'
      AND started>=datetime('now','-1 hour')) AS busy FROM limits_config WHERE id=1`)
    .bind(owner,area).first<{enabled:number,daily:number,used:number,tests:number,busy:number}>()
  if(!limits) return {error:'Не настроены лимиты расходов.'}
  if(limits.busy) return {error:'Этот разбор уже запущен. Дождитесь результата.'}
  if(limits.tests>=7) return {error:'Использованы все 7 разборов администратора. Лимит обновится в 03:00 UTC+3.'}
  return {error:'Общий дневной лимит исчерпан ('+limits.used+' из '+limits.daily+'). Обновление в 03:00 UTC+3.'}
}

// A status request must never reserve another credit or start another actor.
export async function activeReport(env:Env,user:string,selection:string,test:boolean){
  const db=env.LEDGER!
  const row=await db.prepare(`SELECT run,digest,ref,ai,unixepoch()-unixepoch(started) elapsed FROM orders
    WHERE owner=? AND area=? AND (ref LIKE 'test:%')=? AND status='running' AND (ai LIKE 'apify:%' OR started>=datetime('now','-1 hour'))
    ORDER BY started DESC LIMIT 1`).bind(await digest(user),await digest(selection),+test)
    .first<{run:string,digest:string,ref:string,ai:string|null,elapsed:number}>()
  if(!row) return null
  let plan='Тест',capacity=7
  if(!test){
    const root=await db.prepare('SELECT price FROM orders WHERE ref=?').bind(row.ref.split(':')[0]).first<{price:number}>()
    const p=planForPrice(root?.price)
    plan=p.name;capacity=p.count
  }
  return {run:row.run,key:row.digest,plan,capacity,replay:false as const,stage:row.ai,elapsed:row.elapsed}
}

function planForPrice(price?:number){
  const legacy:Record<number,string>={500:'Single',999:'Compare',1999:'Relocation'}
  return plans.find(p=>p.eur===price || p.name===legacy[price??0]) ?? plans[0]
}

export async function claim(env:Env,user:string,selection:string,reopen=false) {
  const db=env.LEDGER
  if(!db || !user) return null
  const owner=await digest(user),area=await digest(selection),run=crypto.randomUUID()
  // Spend the oldest available credit for this account, even across packages.
  // Reserve atomically so concurrent clicks cannot spend two credits.
  const credit=reopen ? null : await db.prepare(`UPDATE orders SET status='running',started=CURRENT_TIMESTAMP,area=?,run=?
    WHERE rowid=(SELECT rowid FROM orders WHERE owner=? AND status='ready' AND ref NOT LIKE 'test:%'
      ORDER BY issued,rowid LIMIT 1)
    AND NOT EXISTS(SELECT 1 FROM orders WHERE owner=? AND area=? AND ref NOT LIKE 'test:%'
      AND started>=datetime('now','-24 hours'))
    AND EXISTS(SELECT 1 FROM limits_config WHERE id=1 AND enabled=1
      AND (SELECT count(*) FROM orders WHERE started>=date('now'))<daily)
    RETURNING digest,ref`).bind(area,run,owner,owner,area).first<{digest:string,ref:string}>()
  if(!credit){
    const prior=await db.prepare(`SELECT run FROM orders WHERE owner=? AND area=? AND ref NOT LIKE 'test:%'
      AND status='done' AND started>=datetime('now',?) ORDER BY started DESC LIMIT 1`)
      .bind(owner,area,reopen?'-30 days':'-24 hours').first<{run:string}>()
    if(prior) return {run:prior.run,replay:true} as const
    if(reopen) return {error:"За последние 30 дней нет готового разбора с такими параметрами."}
    const ready=await db.prepare("SELECT 1 FROM orders WHERE owner=? AND status='ready' AND ref NOT LIKE 'test:%' LIMIT 1").bind(owner).first()
    if(!ready) return {error:'Нет доступных разборов. Выберите тариф.',empty:true}
    return null
  }
  const root=await db.prepare('SELECT price FROM orders WHERE ref=? AND owner=?')
    .bind(credit.ref.split(':')[0],owner).first<{price:number}>()
  const plan=planForPrice(root?.price)
  return {run,key:credit.digest,replay:false,plan:plan.name,capacity:plan.count} as const
}

async function ensureReportDiagnostics(db:Ledger) {
  await db.prepare('CREATE TABLE IF NOT EXISTS report_diagnostics(run TEXT PRIMARY KEY, reason TEXT, ai_code TEXT)').run()
}
export async function recordReport(db:Ledger,run:string,reason:string,code:string|null) {
  if(!reason && (!code || code==='ok')) return
  try {
    await ensureReportDiagnostics(db)
    await db.prepare('INSERT OR REPLACE INTO report_diagnostics(run,reason,ai_code) VALUES(?,?,?)')
      .bind(run,reason||null,code).run()
  } catch { console.warn('Report diagnostics unavailable') }
}

// One status per channel. Never store the provider response, prompt, or token.
async function ensureDiagnostics(db:Ledger) {
  await db.prepare('CREATE TABLE IF NOT EXISTS ai_status(channel TEXT PRIMARY KEY, code TEXT NOT NULL, updated TEXT NOT NULL)').run()
}
async function recordAI(env:Env,chat:boolean,code:string) {
  if(!env.LEDGER) return
  try {
    await ensureDiagnostics(env.LEDGER)
    await env.LEDGER.prepare('INSERT OR REPLACE INTO ai_status VALUES(?,?,CURRENT_TIMESTAMP)')
      .bind(chat?'chat':'report',code).run()
  } catch {console.warn('AI diagnostics unavailable')}
}

export async function deepReport(env:Env,prompt:string,chat=false){
  async function fallback(code:string) {
    await recordAI(env,chat,code)
    return {text:'',model:'template',input:0,output:0,code}
  }
  const key=env.DEEPSEEK_API_KEY?.trim().replace(/^Bearer\s+/i,'')
  if(!key) return fallback('missing')
  try {
    const response=await fetch('https://api.deepseek.com/chat/completions',{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(25000),
      headers:{authorization:'Bearer '+key,'content-type':'application/json'},
      body:JSON.stringify({model:'deepseek-flash',thinking:{type:'disabled'},max_tokens:chat?500:1400,
        messages:[{role:'user',content:new TextDecoder().decode(new TextEncoder().encode(prompt.slice(0,6000)).subarray(0,12000))}]})
    })
    if(!response.ok) return fallback(String(response.status))
    const d=await response.json() as {choices?:{message:{content:string}}[];usage?:{prompt_tokens:number;completion_tokens:number}}
    const text=d.choices?.[0]?.message?.content?.trim() || ''
    const tokens=(n?:number)=>n && Number.isSafeInteger(n) && n>0 ? n : 0
    await recordAI(env,chat,text?'ok':'empty')
    return {text,code:text?'ok':'empty',model:text?'deepseek':'template',input:tokens(d.usage?.prompt_tokens),output:tokens(d.usage?.completion_tokens)}
  } catch (e) {return fallback(e instanceof Error && e.name==='TimeoutError'?'timeout':'network')}
}

/** The model sometimes keeps the language of the data. Translate such a reply once, then drop it. */
export async function deepReportIn(env:Env,lang:Lang,prompt:string,chat=false){
  const reply=await deepReport(env,prompt,chat)
  // A few copied labels do not need a second request.
  reply.text=withoutRussianLabels(reply.text,lang)
  if(wrongLanguage(reply.text,lang)) {
    const fixed=await deepReport(env,'Translate this text into '+langNames[lang]+'. Keep the names of places and streets and the Markdown unchanged. Return only the translation.\n'+reply.text,chat)
    reply.input+=fixed.input
    reply.output+=fixed.output
    // A wrong language is not a usable answer: the caller falls back or returns the question.
    const text=withoutRussianLabels(fixed.text,lang)
    reply.text=wrongLanguage(text,lang)?'':text
  }
  return reply
}

// A paid report gives its owner ten short follow-ups within 24 hours.
export async function followUp(env:Env,run:string,owner:string,question:string,canTest:boolean,lang:Lang) {
  const db=env.LEDGER
  if(!db || !env.DEEPSEEK_API_KEY || !owner || !env.SUPABASE_SERVICE_KEY) return ''
  const raw=await env.PORTRAIT_KV.get('run:'+owner+':'+run)
  if(!raw) return ''
  const payload=JSON.parse(raw)
  if(payload.expires && Date.now()>=payload.expires) return ''
  if(payload.plan==='Тест' && !canTest) return ''
  // The model prompt is cut at 6000 characters and the language rule stands last, so keep the facts short.
  const facts=JSON.stringify(payload.chatFacts || {places:payload.data?.length, reviews:payload.review_count}).slice(0,3800)
  // Only successful answers use the customer's allowance. Cap provider calls
  // separately so an outage cannot cause unlimited charges on one report.
  await db.prepare('CREATE TABLE IF NOT EXISTS chat_attempts(run TEXT PRIMARY KEY, attempts INTEGER NOT NULL)').run()
  const result=await db.prepare(`UPDATE orders SET questions=questions+1 WHERE run=? AND owner=?
    AND status='done' AND questions<${CHAT_LIMIT}
    AND EXISTS(SELECT 1 FROM limits_config WHERE id=1 AND (enabled=1 OR (?=1 AND orders.ref LIKE 'test:%'))) RETURNING questions`).bind(run,await digest(owner),+canTest).first<{questions:number}>()
  if(!result) return ''
  const attempt=await db.prepare(`INSERT INTO chat_attempts(run,attempts) VALUES(?,?)
    ON CONFLICT(run) DO UPDATE SET attempts=attempts+1 WHERE attempts<15 RETURNING attempts`)
    .bind(run,result.questions).first<{attempts:number}>()
  async function refund(text:string) {
    const row=await db!.prepare('UPDATE orders SET questions=questions-1 WHERE run=? AND questions>0 RETURNING questions')
      .bind(run).first<{questions:number}>()
    return {text,left:CHAT_LIMIT-(row?.questions??result!.questions-1),ok:false}
  }
  if(!attempt) return refund('Ответы ИИ по этому отчёту приостановлены после повторных сбоев. Обратитесь в поддержку. Вопрос не списан.')
  // The question decides the answer language, not the interface or the Russian labels in the data.
  const name=langNames[lang]
  const reply=await deepReportIn(env,lang,'Answer the tenant or buyer in '+name+', using only the report data, up to 120 words. Question: '+question+
    '. No code, links or advice outside the area topic. Give concrete numbers, explain what they mean for everyday life and suggest one check on site. '+
    'Do not draw conclusions about who lives there. If the data does not cover something, say so plainly. '+
    'Labels in the data are Russian: translate them, but keep the names of places and streets unchanged. Report data: '+facts+
    '\nWrite the whole answer in '+name+'.',true)
  await db.prepare('UPDATE orders SET tokens_in=tokens_in+?, tokens_out=tokens_out+? WHERE run=?')
    .bind(reply.input,reply.output,run).run()
  if(!reply.text || /[<>{}`]|https?:|function\s|import\s|SELECT .+ FROM|def \w+\(/i.test(reply.text)) {
    if(reply.text) await recordAI(env,true,'filtered')
    return refund('ИИ временно недоступен. Вопрос не списан.')
  }
  return {text:reply.text,left:CHAT_LIMIT-result.questions,ok:true}
}
