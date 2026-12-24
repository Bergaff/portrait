// Every phrase the interface shows must be translated, English is the default,
// and the new server routes behave.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {JSDOM} from 'jsdom'
import ts from 'typescript'
import {buildSync} from 'esbuild'
import worker from '../worker/standalone.js'

const cyr=/[А-Яа-яЁё]/
const html=fs.readFileSync('frontend/index.html','utf8').replace(/<script[^>]*><\/script>/g,'')
const source=fs.readFileSync('frontend/js/i18n.js','utf8')
function page(lang) {
  const dom=new JSDOM(html,{url:'https://atlas.test/'+(lang?'?lang='+lang:''),runScripts:'outside-only'})
  dom.window.eval(source+'\n;Object.assign(window,{tr,trText,setLanguage,PHRASES,uiLocale,get LANG(){return LANG}})')
  return dom.window
}
const visible=w=>{
  const out=[],walk=w.document.createTreeWalker(w.document.documentElement,4)
  while(walk.nextNode()) if(!/SCRIPT|STYLE/.test(walk.currentNode.parentElement.tagName) && walk.currentNode.data.trim()) out.push(walk.currentNode.data.trim())
  return out
}
const en=page(),ru=page('ru'),de=page('de')
assert.equal(en.LANG,'en')
assert.equal(en.document.documentElement.lang,'en')
assert.deepEqual(visible(en).filter(t=>cyr.test(t)),[])
assert.deepEqual(visible(de).filter(t=>cyr.test(t)),[])
for(const w of [ru,de]) assert.equal(w.document.querySelector('#plans th:nth-child(4)').textContent,'Compare')
assert.equal(ru.document.getElementById('analyze-btn').textContent.replace(/\s+/g,' ').trim(),'Обзор района Бесплатно')
assert.equal(ru.document.querySelector('.cp-links a').getAttribute('href'),'/terms.html')

const rows=en.PHRASES.split('\n').filter(Boolean).map(l=>l.split(' | '))
for(const r of rows) {
  assert.equal(r.length,3,r[0])
  assert(!cyr.test(r[1]+r[2]),r[0])
  const count=t=>(t.match(/\{\w?\}/g)||[]).length
  assert.equal(count(r[1]),count(r[0]),r[0])
  assert.equal(count(r[2]),count(r[0]),r[0])
}

// Whole phrases in the code. Fragments joined with values are covered by the samples below.
const unused=new Set(['openWatchlist','loadDigest','openChanges','exportMapPng'])
const missing=[]
for(const file of ['app','rent','search','preferences','view']) {
  const tree=ts.createSourceFile(file,fs.readFileSync('frontend/js/'+file+'.js','utf8'),99,true)
  const visit=node=>{
    if(ts.isFunctionDeclaration(node) && unused.has(node.name?.text)) return
    if(ts.isStringLiteral(node) && /^[А-ЯЁ][^<]*[.?!…]$/.test(node.text) && cyr.test(en.tr(node.text))) missing.push(file+': '+node.text)
    ts.forEachChild(node,visit)
  }
  visit(tree)
}
assert.deepEqual(missing,[])
for(const [text,expected] of [
  ['Радиус 800 м · Город: Rīga · 2.01 км²','Radius 800 m · City: Rīga · 2.01 km²'],
  ['Заведений в доме: 3. Проверьте, не мешают ли они соседям.','Businesses in the building: 3. Check whether they disturb the residents.'],
  ['стр. 1 из 3','page 1 of 3'],
  ['Не удалось завершить этап «сбор данных Apify». Обратитесь в поддержку. Автоматического перезапуска не было.','Could not finish the step “Apify data collection”. Please contact support. It was not restarted automatically.'],
  ['улица Ленина, 5','улица Ленина, 5']
]) assert.equal(en.tr(text),expected)
assert.equal(en.trText('## Что проверить перед арендой\n**Солнце.** Для утреннего света выбирайте восточные окна, для вечернего — западные.'),
  '## What to check before you commit\n**Sunlight.** Choose east-facing windows for morning light and west-facing ones for the evening.')
assert.equal(ru.tr('Обзор района'),'Обзор района')

// The language changes in place: markup, text added by scripts, attributes and legal links come back intact.
{
  const w=page(), box=w.document.createElement('p'), raw=w.document.createElement('p')
  w.document.body.append(box,raw)
  raw.dataset.raw=''; raw.textContent='Парк'
  const start=visible(w)
  box.textContent='Обзор района'; box.title='Один клик'
  await new Promise(r=>w.setTimeout(r,0))
  assert.equal(box.textContent,'Area overview')
  let redraws=0
  w.document.addEventListener('cp-language',()=>redraws++)
  w.setLanguage('de')
  assert.deepEqual(visible(w).filter(t=>cyr.test(t)),['Парк'])
  assert.equal(box.title,'Ein Klick')
  w.setLanguage('ru')
  assert.equal(box.textContent,'Обзор района')
  assert.equal(w.document.querySelector('.cp-links a').getAttribute('href'),'/terms.html')
  assert.deepEqual(visible(w).slice(0,-2),visible(ru))
  w.setLanguage('en')
  box.remove()
  assert.deepEqual(visible(w),start)
  assert.equal(redraws,3)
}
assert.equal(en.tr('Ближайший адрес относится к району Śródmieście. На карте эта часть района обозначена как Mokotów.'),
  'The nearest address belongs to the Śródmieście district. The map calls this part Mokotów.')
assert.equal(en.trText('**Бары и клубы** · в радиусе 800 м'),'**Bars and clubs** · within 800 m')
assert.equal(en.tr("- MORANDI: Women's clothing store · ★4.9 · 71 отз. · временно закрыто"),"- MORANDI: Women's clothing store · ★4.9 · 71 reviews · temporarily closed")

// The map-based report sections: a rich centre, a bare suburb and an empty map, in every language.
{
  const {outputFiles}=buildSync({entryPoints:['worker/insights.ts'],bundle:true,format:'esm',write:false})
  const {briefSection,collectFacts,daySection,viewingChecklist}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
  const spot=(types,m,name='Place '+types+m)=>({name,category:'',types:[types],rating:4.5,reviews_count:50,status:'OPERATIONAL',lat:52.2+m/111320,lon:21})
  const facts=(places,rest={})=>collectFacts(places,52.2,21,{mapKnown:true,radius:800,inHouse:0,reviews:'',...rest})
  const all=['bus_stop','supermarket','pharmacy','cafe','restaurant','park','school','fitness_centre','clinic']
  const topics=['Шум и музыка','Стройка и ремонт','Запахи']
  const runs=[
    facts([...all.map((t,i)=>spot(t,100+i*10)),...Array.from({length:12},(_,i)=>spot('cafe',200+i)),spot('bar',150)],{inHouse:3}),
    ...topics.map(t=>facts([],{mapKnown:false,reviews:'- **'+t+'.** трудно найти свободное место'})),
    facts([spot('pub',290),spot('pub',300),spot('pub',310),spot('pub',320),spot('pub',330)]),
    facts(['pharmacy','school','park'].map(t=>spot(t,390))),facts(all.map(t=>spot(t,750)))]
  for(const f of runs) for(const text of [briefSection(f),daySection(f),viewingChecklist(f)])
    for(const w of [en,de]) assert.doesNotMatch(w.trText(text),cyr)
  assert.match(briefSection(runs[0]),/Плюсы[\s\S]*ближайший бар или клуб в 150 м[\s\S]*без машины/)
  // A failed map request must not turn into "there are no shops here".
  assert.doesNotMatch(briefSection(facts([],{mapKnown:false})),/не отмечены/)
  assert.equal(daySection(facts([])),'')
  assert.doesNotMatch(daySection(facts([...all.map(t=>spot(t,300)),{...spot('school',50,'Drive'),category:'Driving school'}])),/Drive/)
}

// The example report reads fully in every language.
{
  const sample=JSON.parse(fs.readFileSync('frontend/sample.json','utf8'))
  for(const [lang,w] of [['en',en],['de',de]]) assert.doesNotMatch(w.trText(sample.report.replace('{{AI}}',sample.ai[lang])),cyr)
  assert.match(sample.ai.ru,cyr)
}
// The comparison names a winner only for a real difference and never on missing data.
{
  const code=fs.readFileSync('frontend/js/rent.js','utf8')
  const part=code.slice(code.indexOf('const criteria = ['),code.indexOf('function drawComparison()'))
  const {compareAddresses,verdict,ignored}=new Function('FAR','houseVenues',part+';return {compareAddresses,verdict,ignored}')(99999,()=>[])
  const home=(name,bars,stop,shop,park,extra={})=>({name,radius:800,rows:{'Рейтинг мест':4.5},houseCount:0,
    facts:{bars,near:{'Транспорт':stop,'Продукты':shop,'Парки':park,'Школы и сады':300}},...extra})
  const quiet=home('Quiet, 1',0,400,90,200),busy=home('Busy, 2',6,120,100,99999)
  const result=compareAddresses([quiet,busy])
  assert.equal(result.leaders[0],quiet)
  assert.equal(result.lines.find(l=>l.name==='Ближе продукты').text,'почти одинаково')
  assert.equal(result.lines.find(l=>l.name==='Ближе остановка').winner,'Busy, 2')
  ignored.add('Меньше баров рядом'); ignored.add('Ближе парк')
  assert.equal(compareAddresses([quiet,busy]).leaders[0],busy)
  ignored.clear()
  // 400 m around one home says nothing about a park 600 m away.
  const small=home('Small, 3',0,400,90,99999,{radius:400})
  assert.equal(compareAddresses([small,home('Far, 4',0,400,90,600)]).lines.find(l=>l.name==='Ближе парк').text,'не хватает данных')
  assert(compareAddresses([quiet,{...busy,facts:null}]).leaders.length===0)
  // Venue types of the first analysis take part, but two ratings are not enough for a winner.
  const rated=(p,average,count)=>({...p,paid:{categories:['Еда'],ratings:{'Еда':{average,count}}}})
  const food=list=>compareAddresses(list).lines.find(l=>l.name==='Выше оценки: Еда')
  const [good,poor]=[rated(quiet,4.6,12),rated(busy,4.1,9)]
  assert.equal(food([good,poor]).home,good)
  assert.deepEqual(food([good,poor]).all,['★ 4.6','★ 4.1'])
  assert.equal(food([good,rated(busy,3,2)]).home,undefined)
  assert.equal(food([quiet,busy]),undefined)
  for(const list of [[quiet,busy],[quiet,{...quiet}],[quiet,home('B',0,100,90,900)]])
    for(const w of [en,de]) for(const t of [...verdict(compareAddresses(list)),...compareAddresses(list).lines.flatMap(l=>[l.name,l.text])]) assert.doesNotMatch(w.tr(t),cyr)
}

// Workers reject redirect:"error" at run time; Node accepts it, so check the source.
for(const file of fs.readdirSync('worker').filter(f=>/^(?!inline|standalone).*\.ts$/.test(f)))
  assert.doesNotMatch(fs.readFileSync('worker/'+file,'utf8'),/redirect\s*:\s*['"]error/,file)

const store=new Map(),sent=[]
const env={PORTRAIT_KV:{get:async k=>store.get(k)??null,put:async(k,v)=>{store.set(k,v)},delete:async k=>{store.delete(k)}},
  SUPABASE_URL:'https://db.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_KEY:'secret'}
const box=(a,b,c,d)=>[{lat:a,lon:b},{lat:a,lon:d},{lat:c,lon:d},{lat:c,lon:b},{lat:a,lon:b}]
let mapDown=false
global.fetch=async(target,init={})=>{
  const url=String(target)
  if(url.includes('api.telegram.org')) { sent.push(JSON.parse(init.body)); return Response.json({ok:true}) }
  if(url.includes('/auth/v1/user')) return Response.json({id:'user-1',email:'a@b.c'})
  if(url.includes('db.test')) return Response.json([])
  if(/overpass|interpreter|ovp/.test(url)) return mapDown?new Response(null,{status:503}):Response.json({elements:[
    {type:'relation',id:1,tags:{building:'yes',type:'building','addr:street':'Main','addr:housenumber':'5','building:levels':'4'},
      members:[{type:'way',role:'outline',geometry:box(52.1999,20.9999,52.2001,21.0001)},{type:'way',role:'part',geometry:box(52.1999,20.9999,52.2,21)}]},
    {type:'node',id:2,lat:52.20005,lon:21,tags:{shop:'bakery',name:'Inside'}},
    {type:'node',id:3,lat:52.203,lon:21,tags:{amenity:'bar',name:'Outside'}}]})
  return new Response(null,{status:404})
}
const call=(path,init)=>worker.fetch(new Request('https://atlas.test/api/'+path,init),env,{waitUntil(){}})
const home=await (await call('building?lat=52.2&lon=21&house=5')).json()
assert.equal(home.building.address,'Main 5')
assert.deepEqual(home.places.map(p=>p.name),['Inside'])
assert.equal((await call('building?lat=x&lon=21')).status,400)
mapDown=true
assert.equal((await call('building?lat=53.2&lon=21')).status,503)

const support=(body,token='',origin='https://atlas.test')=>call('support',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)})
assert.equal((await support({kind:'delete'})).status,401)
const {token}=await (await call('auth/session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({access_token:'x'})})).json()
assert(token)
assert.equal((await support({kind:'delete'},token)).status,503)
Object.assign(env,{TELEGRAM_BOT_TOKEN:'1:x',ADMIN_TELEGRAM_ID:'42'})
assert.equal((await support({kind:'delete'},token,'https://evil.test')).status,403)
assert.equal((await support({kind:'nope'},token)).status,400)
assert.equal((await (await support({kind:'delete',contact:'@me'},token)).json()).ok,true)
assert.equal(sent.length,1)
assert.match(sent[0].text,/Удаление аккаунта[\s\S]*user-1[\s\S]*@me/)

// A signed-in user must never be told to sign in because of a server setting.
const start=(token)=>call('scrape/start',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:'{}'})
assert.equal((await start('')).status,401)
delete env.SUPABASE_SERVICE_KEY
assert.equal((await start(token)).status,503)
console.log('Languages, building, support and sign-in statuses OK')
{
  const load=async file=>{
    const {outputFiles}=buildSync({entryPoints:[file],bundle:true,format:'esm',write:false})
    return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
  }
  const {wrongLanguage,withoutRussianLabels}=await load('worker/lang.ts')
  assert.equal(wrongLanguage('Бар в 98 м по прямой. Проверьте окна.','en'),true)
  assert.equal(wrongLanguage('The bar is 98 m away. Check the windows of the flat.','en'),false)
  assert.equal(wrongLanguage('The bar is 98 m away. Check the windows of the flat.','de'),true)
  assert.equal(wrongLanguage('Die Bar ist 98 m entfernt. Prüfen Sie, wohin die Fenster gehen.','de'),false)
  assert.equal(withoutRussianLabels('One government institution (Госучреждения) and 49 in Авто.','en'),'One government institution and 49 in car services and parking lots.')
  assert.equal(withoutRussianLabels('Кафе «Еда» рядом','ru'),'Кафе «Еда» рядом')
  const {searchTerms}=await load('worker/apify.ts')
  assert.deepEqual(searchTerms(['Еда','Здоровье']),['cafe','pharmacy','restaurant','clinic'])
  assert.deepEqual(searchTerms(['Еда']),['cafe','restaurant','bar'])
  assert.equal(searchTerms(['Еда','Здоровье','Шопинг','Красота','Спорт']).length,5)
  console.log('Answer language, category labels and search terms OK')
}
