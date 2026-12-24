import type {Env,WorkerContext} from './env'
import {creditPurchase,digest,plans,salesOpen,type Ledger} from './budget'
import {fail,json} from './http'
import {notifyOwner} from './support'

// Card payments through lava.top. The return address and the webhook body only say
// "look at this invoice": credits are issued after the invoice is read back from the API.
const API='https://gate.lava.top'
const ID=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
type Payment={invoice:string;owner:string;plan:string;status:'new'|'paid'|'review'|'refunded'}
type State='pending'|'failed'|'paid'|'review'|'refunded'|'unknown'

export const lavaReady=(env:Env)=>!!(env.LEDGER && (env.LAVA_API_KEY||'').trim() && (env.LAVA_WEBHOOK_KEY||'').trim().length>=24)

const table=(db:Ledger)=>db.prepare(`CREATE TABLE IF NOT EXISTS payments (
  invoice TEXT PRIMARY KEY, owner TEXT NOT NULL, plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`).run()

class LavaError extends Error { constructor(public code:number,public reason:string) { super('HTTP '+code) } }
async function lava<T>(env:Env,path:string,body?:unknown):Promise<T> {
  const r=await fetch(API+path,{method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(body?20000:7000),
    headers:{accept:'application/json','content-type':'application/json','x-api-key':env.LAVA_API_KEY!.trim()},
    ...(body?{body:JSON.stringify(body)}:{})})
  if(!r.ok) {
    // The reply may repeat the buyer's email, so only the code reaches the log.
    console.error('lava.top '+path.split('?')[0].replace(/[a-f0-9-]{36}/,'ID')+' HTTP '+r.status)
    const reply=await r.json().catch(()=>null) as {error?:unknown;details?:unknown}|null
    throw new LavaError(r.status,[reply?.error,reply?.details && JSON.stringify(reply.details)].filter(x=>x && x!=='{}').join(' · ')
      .replace(/[^\s"'<>=:]+@[^\s"'<>,}]+/g,'(почта)').slice(0,300))
  }
  return await r.json() as T
}

interface Product {
  title?:string|null
  offers?:{id?:string;name?:string|null;prices?:{amount?:number|string|null;currency?:string;periodicity?:string|null}[]|null}[]|null
}
interface Page {items?:(Product & {data?:Product|null})[];nextPage?:string|null}
/** Finds the three plans among the seller's products by their exact euro price. */
async function findOffers(env:Env) {
  const found:{id:string;own:boolean;cents:number}[]=[],seen:string[]=[]
  let path='/api/v2/products?feedVisibility=ALL',products=0
  for(let page=0;path && page<5;page++) {
    const list=await lava<Page>(env,path)
    for(const item of list.items||[]) {
      // The documentation wraps a product in `data`, but the API may also return it as is.
      const product=item.data?.offers?item.data:item
      if(!product.offers) continue
      products++
      for(const offer of product.offers) {
        const prices=(offer.prices||[]).filter(p=>p.amount!=null)
        seen.push([product.title,offer.name,prices.map(p=>p.amount+' '+p.currency+(p.periodicity && p.periodicity!=='ONE_TIME'?' '+p.periodicity:'')).join(', ')||'без цены'].filter(Boolean).join(' · ').slice(0,200))
        const id=(offer.id||'').toLowerCase()
        for(const price of prices)
          if(price.currency==='EUR' && (!price.periodicity || price.periodicity==='ONE_TIME') && ID.test(id))
            found.push({id,own:/city\s*portrait/i.test(product.title+' '+offer.name),cents:Math.round(Number(price.amount)*100)})
      }
    }
    // Never send the key to an address taken from the reply.
    const next=list.nextPage?new URL(list.nextPage,API):null
    path=next && next.origin===API?next.pathname+next.search:''
  }
  const offers:Record<string,string>=Object.fromEntries(plans.map(plan=>{
    const same=found.filter(o=>o.cents===plan.eur),own=same.filter(o=>o.own)
    return [plan.name,own[0]?.id || (same.length===1?same[0].id:'')]
  }))
  // Reading the products takes seconds, so the buyer should not wait for it.
  await env.PORTRAIT_KV.put('lava:offers',JSON.stringify({at:Date.now(),offers}),{expirationTtl:86400}).catch(()=>{})
  return {offers,products,seen:seen.slice(0,20)}
}
const savedOffers=async(env:Env)=>JSON.parse(await env.PORTRAIT_KV.get('lava:offers').catch(()=>null)||'null') as {at:number;offers:Record<string,string>}|null
/** Runs when the plans are opened: by the time of the payment the offers are known and fresh. */
export async function warmOffers(env:Env) {
  if(!lavaReady(env)) return
  const saved=await savedOffers(env)
  if(!saved || Date.now()-saved.at>600000) await findOffers(env).catch(()=>{})
}

const BAD_PROMO='Промокод не подошёл. Проверьте код или оставьте поле пустым.'
export async function checkout(env:Env,req:Request,user:string,ctx:WorkerContext):Promise<Response> {
  const origin=new URL(req.url).origin
  if(req.headers.get('origin')!==origin) return fail(403,'Недопустимый источник запроса.')
  if(!user) return fail(401,'Войдите перед оплатой.')
  if(!lavaReady(env)) return fail(503,'Оформление временно недоступно.')
  const body=await req.json().catch(()=>null) as {plan?:unknown;email?:unknown;promo?:unknown}|null
  const plan=plans.find(p=>p.name===body?.plan)
  const email=typeof body?.email==='string'?body.email.trim():''
  const promo=typeof body?.promo==='string'?body.promo.trim():''
  if(!plan) return fail(400,'Неизвестный тариф')
  if(email.length>120 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) return fail(400,'Проверьте адрес почты.')
  if(promo && !/^[\w-]{3,36}$/.test(promo)) return fail(400,'В промокоде могут быть только латинские буквы, цифры, дефис и подчёркивание.')
  const db=env.LEDGER!,started=Date.now()
  // The last attempt is shown in the admin check: what lava.top answered and how long it took.
  let asked=0
  const log=(result:string)=>ctx.waitUntil(env.PORTRAIT_KV.put('lava:last',JSON.stringify({at:new Date().toISOString(),plan:plan.name,promo:!!promo,result,
    prepare:(asked||Date.now())-started,invoice:asked?Date.now()-asked:0})).catch(()=>{}))
  // Stop before the payment, never after it.
  const [sales,saved]=await Promise.all([salesOpen(db,plan),savedOffers(env),table(db)])
  if(!sales) return fail(503,'Продажи временно остановлены. Деньги не списаны.')
  try {
    const known=saved?.offers[plan.name]
    const offer=known || (await findOffers(env)).offers[plan.name]
    if(!offer) throw Error('no offer '+plan.name)
    const back=origin.replace(/^http:/,'https:')+'/?lang='+(env.UI_LANG||'en')+'&payment='
    const create=(offerId:string)=>lava<{id?:string;paymentUrl?:string|null;amountTotal?:{amount?:number}|null}>(env,'/api/v3/invoice',{email,offerId,currency:'EUR',...(promo?{promoCode:promo}:{}),
      buyerLanguage:env.UI_LANG==='ru'?'RU':'EN',successful_return_url:back+'done',failure_return_url:back+'failed',cancel_return_url:back+'cancelled'})
    asked=Date.now()
    const invoice=await create(offer).catch(async e=>{
      // The price may have been created again in the cabinet since it was saved.
      if(!known || !(e instanceof LavaError) || e.code!==404) throw e
      const fresh=(await findOffers(env)).offers[plan.name]
      if(!fresh || fresh===known) throw e
      return create(fresh)
    })
    if(!invoice.id || !ID.test(invoice.id)) throw Error('bad invoice')
    // After a 100% code there may be no payment page at all.
    let url=invoice.paymentUrl || (promo?back+'done&invoiceId='+invoice.id:'')
    if(!url || new URL(url).protocol!=='https:') throw Error('bad invoice')
    // The buyer gets the payment address only after the invoice is tied to the account.
    await db.prepare('INSERT INTO payments(invoice,owner,plan) VALUES(?,?,?)').bind(invoice.id,await digest(user),plan.name).run()
    // Or there is a page, but the purchase is already complete: it says "already purchased"
    // and never returns the buyer. Such a purchase is credited here and the page is skipped.
    if(promo && !((invoice.amountTotal?.amount??0)>0)) {
      const state=await settle(env,(await find(db,invoice.id))!,notifier(env,ctx)).catch(()=>'pending')
      if(state==='paid' || state==='review') url=back+'done&invoiceId='+invoice.id
    }
    log('')
    return json({url},{headers:{'cache-control':'no-store'}})
  } catch(e) {
    log(e instanceof LavaError?e.message+(e.reason?' · '+e.reason:''):e instanceof Error?e.name+': '+e.message.slice(0,100):'error')
    if(promo && e instanceof LavaError && [400,403,404,409,422].includes(e.code)) return fail(400,/already|exceeded/i.test(e.reason)?'Этот промокод уже использован для этой почты.':BAD_PROMO)
    console.error('checkout failed: '+(e instanceof Error?e.message:'error'))
    return fail(502,'Не удалось открыть оплату. Деньги не списаны. Попробуйте позже или напишите на support@cityportrait.app.')
  }
}

const find=(db:Ledger,invoice:string)=>db.prepare('SELECT invoice,owner,plan,status FROM payments WHERE invoice=?').bind(invoice).first<Payment>()
type Notify=(text:string)=>void
const notifier=(env:Env,ctx:WorkerContext):Notify=>text=>ctx.waitUntil(notifyOwner(env,'City Portrait · Lava\n'+text))

/** Reads the invoice from lava.top and issues the credits exactly once. */
async function settle(env:Env,row:Payment,notify:Notify):Promise<State> {
  if(row.status!=='new') return row.status
  const db=env.LEDGER!,plan=plans.find(p=>p.name===row.plan)!
  type Real={id?:string;status?:string;receipt?:{amount?:number;currency?:string;fee?:number}}
  // The newer method sometimes answers 404 for an invoice that the older one returns.
  const real=await lava<Real>(env,'/api/v2/invoices/'+row.invoice).catch((e:Error)=>{
    if(e.message!=='HTTP 404') throw e
    return lava<Real>(env,'/api/v1/invoices/'+row.invoice)
  })
  if(real.id!==row.invoice) throw Error('wrong invoice')
  if(real.status==='FAILED') return 'failed'
  if(real.status!=='COMPLETED') return 'pending'
  const cents=Math.round((real.receipt?.amount??0)*100)
  // The offer has a fixed price, so a lower sum means the seller's own promo code:
  // either free access (0) or a discount, which lava.top never lets below 5 euro.
  const free=real.receipt?.amount===0
  if(!real.receipt || !free && (real.receipt.currency!=='EUR' || cents<500)) {
    const r=await db.prepare("UPDATE payments SET status='review' WHERE invoice=? AND status='new'").bind(row.invoice).run()
    if(r.meta.changes) notify('Сумма не совпала с тарифом '+plan.name+'. Разборы не зачислены. Проверьте продажу '+row.invoice+'.')
    return 'review'
  }
  const issued=await creditPurchase(db,row.owner,plan,row.invoice,(real.receipt.fee??cents*0.0008)+Math.max(0,plan.eur-cents)/100)
  const r=await db.prepare("UPDATE payments SET status='paid' WHERE invoice=? AND status='new' AND EXISTS(SELECT 1 FROM orders WHERE ref=?)")
    .bind(row.invoice,'lava-'+row.invoice).run()
  if(issued && r.meta.changes) notify((free?'Бесплатно по промокоду · '+plan.name:'Оплачен '+plan.name+' · €'+(cents/100).toFixed(2)+(cents<plan.eur?' со скидкой':''))+'. Зачислено разборов: '+plan.count+'. Продажа '+row.invoice+'.')
  const now=(await find(db,row.invoice))!.status
  return now==='new'?'pending':now
}

/** Credits purchases whose buyer never came back to the site and whose webhook was lost. */
export async function settleOpen(env:Env,user:string,ctx:WorkerContext) {
  if(!lavaReady(env)) return
  const work=(async()=>{
    const rows=(await env.LEDGER!.prepare("SELECT invoice,owner,plan,status FROM payments WHERE owner=? AND status='new' AND created>=datetime('now','-7 days') ORDER BY created DESC,rowid DESC LIMIT 5")
      .bind(await digest(user)).all()).results as Payment[]
    await Promise.all(rows.map(row=>settle(env,row,notifier(env,ctx)).catch(()=>null)))
  })().catch(()=>{}) // before the first payment there is no table yet
  ctx.waitUntil(work)
  // A slow answer must not hold the page: the credit is then there at the next opening.
  let timer:ReturnType<typeof setTimeout>|undefined
  await Promise.race([work,new Promise(done=>{ timer=setTimeout(done,4000) })])
  clearTimeout(timer)
}

export async function checkoutStatus(env:Env,req:Request,user:string,ctx:WorkerContext):Promise<Response> {
  if(!user) return fail(401,'Войдите в аккаунт')
  const body=await req.json().catch(()=>null) as {invoice?:unknown}|null
  if(!lavaReady(env) || typeof body?.invoice!=='string' || !ID.test(body.invoice)) return fail(404,'Оплата не найдена.')
  await table(env.LEDGER!)
  const row=await find(env.LEDGER!,body.invoice)
  if(!row || row.owner!==await digest(user)) return fail(404,'Оплата не найдена.')
  let status:State='pending'
  try { status=await settle(env,row,notifier(env,ctx)) } catch { /* the page asks again */ }
  return json({status,plan:row.plan,count:plans.find(p=>p.name===row.plan)!.count},{headers:{'cache-control':'no-store'}})
}

interface Hook {
  eventType?:string;contractId?:string
  event_type?:string;data?:{parent_invoice_id?:string;refund_type?:string;amount?:number;currency?:string}
}
export async function lavaWebhook(env:Env,req:Request,ctx:WorkerContext):Promise<Response> {
  if(!lavaReady(env)) return fail(503,'not configured')
  // Comparing digests keeps the check independent of how many characters match.
  if(await digest(req.headers.get('x-api-key')||'')!==await digest(env.LAVA_WEBHOOK_KEY!.trim())) return fail(401,'bad key')
  const body=await req.json().catch(()=>null) as Hook|null
  const type=body?.event_type||body?.eventType, db=env.LEDGER!, notify=notifier(env,ctx)
  const invoice=type==='payment.success'?body?.contractId:body?.data?.parent_invoice_id
  const valid=typeof invoice==='string' && ID.test(invoice)
  await table(db)
  // Shown in the admin check: proves that lava.top reaches the site with the right key.
  if(type) ctx.waitUntil(env.PORTRAIT_KV.put('lava:hook',JSON.stringify({type:type.slice(0,60),at:new Date().toISOString()})).catch(()=>{}))
  if(type==='payment.success' && valid) {
    const row=await find(db,invoice)
    if(!row) {
      notify('Оплата не через сайт, аккаунт покупателя неизвестен. Продажа '+invoice+'. Зачислите разборы вручную в админке.')
      return json({ok:true})
    }
    // Any other code than 2xx makes lava.top repeat the event.
    try { if(['pending','failed'].includes(await settle(env,row,notify))) return fail(503,'not completed yet') } catch { return fail(503,'try again') }
  } else if(type==='refund.success' || type==='chargeback.initiated') {
    const partial=type==='refund.success' && body?.data?.refund_type!=='full'
    const what=type==='refund.success'?(partial?'Частичный возврат':'Возврат'):'Банк оспаривает платёж'
    const sum=typeof body?.data?.amount==='number'?' · '+body.data.amount+' '+String(body.data.currency||'').slice(0,3):''
    if(!valid || partial || !await find(db,invoice)) {
      notify(what+sum+'. Проверьте остаток разборов вручную. Продажа '+(valid?invoice:'не указана')+'.')
      return json({ok:true})
    }
    // Marking the payment first also stops a payment event that arrives later.
    const r=await db.prepare("UPDATE payments SET status='refunded' WHERE invoice=? AND status<>'refunded'").bind(invoice).run()
    const ref='lava-'+invoice
    const closed=await db.prepare("UPDATE orders SET status='refunded' WHERE status='ready' AND (ref=? OR ref LIKE ?)").bind(ref,ref+':%').run()
    if(r.meta.changes) notify(what+sum+'. Снято неиспользованных разборов: '+closed.meta.changes+'. Продажа '+invoice+'.')
  }
  return json({ok:true})
}

/** Admin check: keys, products and payments that were left without an answer. */
export async function lavaCheck(env:Env,ctx:WorkerContext) {
  const api=!!env.LAVA_API_KEY?.trim(),webhook=(env.LAVA_WEBHOOK_KEY||'').trim().length>=24,db=env.LEDGER!
  // Tells what is wrong with the pasted value without showing any part of it.
  const key=(env.LAVA_API_KEY||'').trim()
  const hint=!key?'':key===(env.LAVA_WEBHOOK_KEY||'').trim()?'same':/^x-api-key|^bearer|["'\s:={}]/i.test(key)?'extra':key.length<40?'short':''
  const mode=(await db.prepare('SELECT enabled FROM limits_config WHERE id=1').first<{enabled:number}>())?.enabled??0
  let error='',catalog:Awaited<ReturnType<typeof findOffers>>={offers:{},products:0,seen:[]}
  if(api) try { catalog=await findOffers(env) } catch(e) { error=e instanceof Error?e.message:'error' }
  await table(db)
  if(api && !error) {
    const open=(await db.prepare("SELECT invoice,owner,plan,status FROM payments WHERE status='new' AND created>=datetime('now','-7 days') ORDER BY created DESC LIMIT 10").all()).results as Payment[]
    await Promise.all(open.map(row=>settle(env,row,notifier(env,ctx)).catch(()=>null)))
  }
  const open=(await Promise.all(plans.map(async p=>await salesOpen(db,p)?p.name:''))).filter(Boolean)
  const payments=(await db.prepare('SELECT invoice,plan,status,created FROM payments ORDER BY created DESC,rowid DESC LIMIT 15').all()).results
  const hook=JSON.parse(await env.PORTRAIT_KV.get('lava:hook')||'null') as {type:string;at:string}|null
  const last=JSON.parse(await env.PORTRAIT_KV.get('lava:last')||'null') as unknown
  return {api,webhook,error,hint,mode,hook,last,products:catalog.products,seen:catalog.seen,offers:plans.filter(p=>catalog.offers[p.name]).map(p=>p.name),open,payments}
}
