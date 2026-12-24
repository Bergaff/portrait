import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import worker from '../worker/standalone.js'

const db=new DatabaseSync(':memory:')
for(const f of ['0001_budget','0002_questions']) db.exec(readFileSync('migrations/'+f+'.sql','utf8'))
const LEDGER={prepare(sql){const s=db.prepare(sql);let args=[];return {
  bind(...v){args=v;return this},async run(){return {meta:s.run(...args)}},async all(){return {results:s.all(...args)}},async first(){return s.get(...args)??null}}}}
const store=new Map(),HOOK='h'.repeat(40),origin='https://atlas.test'
const env={LEDGER,ADMIN_TOKEN:crypto.randomUUID(),LAVA_API_KEY:'lava-key',LAVA_WEBHOOK_KEY:HOOK,TELEGRAM_BOT_TOKEN:'bot',ADMIN_TELEGRAM_ID:'1',
  PORTRAIT_KV:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v),delete:async k=>{store.delete(k)}},
  SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_KEY:'test',APIFY_TOKEN:'mock',GOOGLE_PLACES_API_KEY:'mock'}
const offers={Single:crypto.randomUUID(),Compare:crypto.randomUUID(),Relocation:crypto.randomUUID()}
const product=(title,id,amount,currency='EUR')=>({type:'PRODUCT',data:{title,offers:[{id,name:title,prices:[{amount,currency,periodicity:'ONE_TIME'}]}]}})
const invoices=new Map(),messages=[],sent=[]
let down=false,who='buyer',strange='',old=false,listed=0
global.fetch=async(target,init={})=>{
  const url=new URL(target)
  if(url.hostname==='api.telegram.org') { messages.push(JSON.parse(init.body).text); return Response.json({ok:true}) }
  if(url.pathname==='/auth/v1/user') return Response.json({id:who,email:who+'@example.org'})
  if(url.hostname==='gate.lava.top') {
    if(init.headers['x-api-key']!=='lava-key') return new Response(null,{status:401})
    if(down) return new Response(null,{status:500})
    // The second page proves that paging works; another product has the same price.
    if(url.pathname==='/api/v2/products' && ++listed) return Response.json(url.searchParams.has('beforeCreatedAt')
      ?{items:[product('City Portrait Relocation',offers.Relocation,19.49)],nextPage:null}
      :{items:[product('Other course',crypto.randomUUID(),5),product('City Portrait Single',offers.Single,5),product('City Portrait Compare',offers.Compare,9.79).data,{type:'POST',data:{title:'News'}}],
        nextPage:strange||'https://gate.lava.top/api/v2/products?beforeCreatedAt=2026-01-01'})
    if(url.pathname==='/api/v3/invoice') {
      const body=JSON.parse(init.body),id=crypto.randomUUID()
      if(body.offerId==='11111111-1111-4111-8111-111111111111') return Response.json({error:'Product not found'},{status:404})
      if(body.promoCode==='WRONG') return Response.json({error:'Invalid promo code',details:{email:'pay@example.org'}},{status:400})
      if(body.promoCode==='USED') return Response.json({error:'Usage limit exceeded'},{status:400})
      sent.push(body)
      if(body.promoCode==='FREE100') {
        invoices.set(id,{id,status:'COMPLETED',receipt:{amount:0,currency:'EUR',fee:0}})
        return Response.json({id,status:'completed',paymentUrl:null},{status:201})
      }
      if(body.promoCode==='FREEPAGE') {
        invoices.set(id,{id,status:'COMPLETED',receipt:{amount:0,currency:'EUR',fee:0}})
        return Response.json({id,status:'completed',amountTotal:{amount:0,currency:'EUR'},paymentUrl:'https://app.lava.top/pay/'+id},{status:201})
      }
      const cents={[offers.Single]:5,[offers.Compare]:9.79,[offers.Relocation]:19.49}[body.offerId]
      invoices.set(id,{id,type:'INVOICE',status:'IN_PROGRESS',receipt:{amount:cents,currency:'EUR',fee:+(cents*0.08).toFixed(2)}})
      return Response.json({id,status:'in-progress',paymentUrl:'https://app.lava.top/pay/'+id},{status:201})
    }
    if(old && url.pathname.includes('/v2/')) return new Response(null,{status:404})
    const found=invoices.get(url.pathname.split('/').pop())
    return found?Response.json(found):new Response(null,{status:404})
  }
  throw Error('unexpected request '+url.host)
}
const waiting=[],ctx={waitUntil:p=>waiting.push(p)}
const post=async(path,body,headers={})=>{
  const r=await worker.fetch(new Request(origin+'/api/'+path,{method:'POST',headers:{'content-type':'application/json',origin,...headers},body:JSON.stringify(body)}),env,ctx)
  await Promise.all(waiting.splice(0))
  return r
}
const signIn=async id=>{ who=id; return {authorization:'Bearer '+(await (await post('auth/session',{access_token:'t'})).json()).token} }
const user=await signIn('buyer'),other=await signIn('stranger'),boss={authorization:'Bearer '+env.ADMIN_TOKEN}
const order={plan:'Compare',email:'pay@example.org'}
const credits=async h=>(await (await post('buyer',{},h)).json()).credits
const hook=(body,key=HOOK)=>post('lava/webhook',body,{'x-api-key':key})
const paid=id=>({eventType:'payment.success',contractId:id,amount:9.79,currency:'EUR',status:'completed',product:{id:crypto.randomUUID(),title:'x'},buyer:{email:'pay@example.org'}})
const buy=async(plan='Compare',h=user)=>{ for(const k of store.keys()) if(/^rl/.test(k)) store.delete(k); const r=await post('checkout',{...order,plan},h); assert.equal(r.status,200,await r.clone().text()); return (await r.json()).url.split('/').pop() }

// Before payment
assert.equal((await post('checkout',order)).status,401)
assert.equal((await post('checkout',order,{...user,origin:'https://evil.test'})).status,403)
assert.equal((await post('checkout',{...order,plan:'Free'},user)).status,400)
assert.equal((await post('checkout',{...order,email:'nope'},user)).status,400)
assert.equal((await post('checkout',order,user)).status,503) // sales are off: nobody is sent to pay
assert.equal(sent.length,0)
assert.equal((await post('admin',{action:'config',enabled:1,daily:5,other:20},boss)).status,200)
const first=await buy()
assert.equal(sent[0].offerId,offers.Compare)
assert.equal(sent[0].currency,'EUR')
assert.match(sent[0].successful_return_url,/^https:\/\/atlas\.test\/\?lang=\w\w&payment=done$/)
assert.equal(await credits(user),0)
assert.equal((await (await post('buyer',{},user)).json()).checkout,true)

// A webhook alone is not proof
assert.equal((await hook(paid(first),'wrong')).status,401)
assert.equal((await hook(paid(first))).status,503)
assert.equal(await credits(user),0)
down=true
invoices.get(first).status='COMPLETED'
assert.equal((await hook(paid(first))).status,503)
down=false
const status=async(id,h=user)=>{ const r=await post('checkout/status',{invoice:id},h); return r.status===200?(await r.json()).status:r.status }
assert.equal(await status(first,other),404)
assert.equal(await status(first),'paid') // the page may be faster than the webhook
assert.equal(await credits(user),3)
assert.equal((await hook(paid(first))).status,200)
assert.equal((await hook(paid(first))).status,200)
assert.equal(await credits(user),3)
assert.equal(messages.length,1)
assert.deepEqual({...db.prepare('SELECT sum(price) price,sum(fee) fee,count(*) n FROM orders').get()},{price:979,fee:79,n:3})

// Paid after sales were switched off: still credited
const late=await buy('Relocation')
db.exec('UPDATE limits_config SET enabled=0')
invoices.get(late).status='COMPLETED'
await Promise.all([hook(paid(late)),hook(paid(late)),status(late)])
assert.equal(await credits(user),10)
db.exec('UPDATE limits_config SET enabled=1')

// A promo code goes with the order. After free access there is no payment page.
assert.equal((await post('checkout',{...order,promo:'a b'},user)).status,400)
assert.match((await (await post('checkout',{...order,promo:'USED'},user)).json()).error,/уже использован/)
assert.match((await (await post('checkout',{...order,promo:'WRONG'},user)).json()).error,/Промокод/)
let last=JSON.parse(store.get('lava:last')) // the owner sees the reason, without the buyer's email
assert.match(last.result,/HTTP 400 · Invalid promo code/)
assert(!store.get('lava:last').includes('example.org'))
const freeUrl=new URL((await (await post('checkout',{...order,plan:'Single',promo:'FREE100'},user)).json()).url)
assert.equal(freeUrl.origin,origin)
assert.equal(freeUrl.searchParams.get('payment'),'done')
old=true // only the older method knows the invoice
assert.equal(await status(freeUrl.searchParams.get('invoiceId')),'paid')
old=false
assert.equal(await credits(user),11)
await hook({event_type:'refund.success',data:{parent_invoice_id:freeUrl.searchParams.get('invoiceId'),refund_type:'full'}})
// The purchase is complete at once, yet lava.top still gives a page that leads nowhere
const spent=new URL((await (await post('checkout',{...order,plan:'Single',promo:'FREEPAGE'},user)).json()).url)
assert.equal(spent.origin,origin)
assert.equal(await credits(user),11)
await hook({event_type:'refund.success',data:{parent_invoice_id:spent.searchParams.get('invoiceId'),refund_type:'full'}})
// The buyer closed that page and the webhook was lost: opening the account is enough
const stuck=await buy('Single')
Object.assign(invoices.get(stuck),{status:'COMPLETED',receipt:{amount:0,currency:'EUR',fee:0}})
assert.equal(await credits(user),11)
assert.equal(await credits(user),11)
await hook({event_type:'refund.success',data:{parent_invoice_id:stuck,refund_type:'full'}})
// Saved offers: no product list on the way to the payment, but a replaced price is found again
listed=0
await buy('Single')
assert.equal(listed,0)
store.set('lava:offers',JSON.stringify({at:Date.now(),offers:{...offers,Single:'11111111-1111-4111-8111-111111111111'}}))
await buy('Single')
assert.equal(sent.at(-1).offerId,offers.Single)
assert.equal(JSON.parse(store.get('lava:last')).result,'')
listed=0; await post('buyer',{},user); assert.equal(listed,0)
store.delete('lava:offers'); await post('buyer',{},user); assert(listed>0)
// Seller's promo codes entered on the lava.top page: free access and a discount
const gift=await buy('Single')
Object.assign(invoices.get(gift),{status:'COMPLETED',receipt:{amount:0,currency:'EUR',fee:0}})
assert.equal((await hook({...paid(gift),amount:0})).status,200)
assert.equal(await status(gift),'paid')
assert.match(messages.at(-1),/Бесплатно по промокоду/)
assert.deepEqual({...db.prepare('SELECT price,fee FROM orders WHERE ref=?').get('lava-'+gift)},{price:500,fee:505})
const sale=await buy('Compare')
Object.assign(invoices.get(sale),{status:'COMPLETED',receipt:{amount:7.79,currency:'EUR',fee:0.62}})
await hook(paid(sale))
assert.match(messages.at(-1),/7\.79 со скидкой/)
assert.equal(await credits(user),14)
await hook({event_type:'refund.success',data:{parent_invoice_id:gift,refund_type:'full'}})
await hook({event_type:'refund.success',data:{parent_invoice_id:sale,refund_type:'full'}})
assert.equal(await credits(user),10)

// Wrong amount, failure, sale outside the site
const cheap=await buy('Single')
Object.assign(invoices.get(cheap),{status:'COMPLETED',receipt:{amount:1,currency:'EUR'}})
assert.equal((await hook(paid(cheap))).status,200)
assert.equal(await status(cheap),'review')
const failed=await buy('Single')
invoices.get(failed).status='FAILED'
assert.equal(await status(failed),'failed')
assert.equal((await hook({eventType:'payment.failed',contractId:failed})).status,200)
assert.equal((await hook(paid(crypto.randomUUID()))).status,200)
assert.match(messages.at(-1),/не через сайт/)
assert.equal((await hook({eventType:'something.new'})).status,200)
assert.equal(await credits(user),10)

// Refunds: only unused credits of that sale go, a repeat changes nothing
db.prepare("UPDATE orders SET status='done' WHERE ref=?").run('lava-'+first)
const refund=(id,refund_type='full')=>({event_id:'e',event_type:'refund.success',data:{parent_invoice_id:id,refund_type,amount:9.79,currency:'EUR'}})
await hook(refund(first,'partial'))
assert.equal(await credits(user),9)
await hook(refund(first)); const count=messages.length; await hook(refund(first))
assert.equal(messages.length,count)
assert.match(messages.at(-1),/Снято неиспользованных разборов: 2/)
assert.equal(await credits(user),7)
await hook(paid(first))
assert.equal(await credits(user),7)
// A refund that overtakes the payment event
const early=await buy('Single')
invoices.get(early).status='COMPLETED'
await hook(refund(early)); await hook(paid(early))
assert.equal(await credits(user),7)
await hook({event_type:'chargeback.initiated',data:{parent_invoice_id:late}})
assert.equal(await credits(user),0)

// Admin check settles a payment whose webhook was lost
const lost=await buy('Single')
invoices.get(lost).status='COMPLETED'
const check=await (await post('admin',{action:'lava-check'},boss)).json()
assert.deepEqual([check.api,check.webhook,check.error,check.offers.length,check.open.length],[true,true,'',3,3])
assert.equal(check.payments[0].status,'paid')
assert.equal(check.products,4)
assert.equal(check.hook.type,'chargeback.initiated')
await post('admin',{action:'config',enabled:1,daily:5,other:135},boss)
assert.deepEqual((await (await post('admin',{action:'lava-check'},boss)).json()).open,['Single','Compare'])
await post('admin',{action:'config',enabled:1,daily:5,other:123},boss)
assert.equal((await (await post('admin',{action:'lava-check'},boss)).json()).open.length,3)
assert(check.seen.includes('City Portrait Compare · City Portrait Compare · 9.79 EUR'))
assert.deepEqual([check.hint,check.mode],['short',1])
env.LAVA_API_KEY=HOOK
const swapped=await (await post('admin',{action:'lava-check'},boss)).json()
assert.equal(swapped.hint,'same')
assert(!JSON.stringify(swapped).includes(HOOK))
env.LAVA_API_KEY='lava-key'
assert.equal(await credits(user),1)
strange='https://evil.test/api/v2/products?beforeCreatedAt=1' // the key never leaves lava.top
assert.deepEqual((await (await post('admin',{action:'lava-check'},boss)).json()).offers,['Single','Compare'])
delete env.LAVA_API_KEY
assert.equal((await (await post('buyer',{},user)).json()).checkout,false)
assert.equal((await post('checkout',order,user)).status,503)
console.log('Lava checkout, webhook, refunds and repeated events OK')
