import assert from 'node:assert/strict'
import worker from '../worker/standalone.js'

const store = new Map()
const env = {
  PORTRAIT_KV:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v)},
  SUPABASE_URL:'https://test.supabase.co', SUPABASE_SERVICE_KEY:'test',
  VIP_EMAILS:'owner@example.org', APIFY_TOKEN:'mock', GOOGLE_PLACES_API_KEY:'mock',
  AI:{run:async()=>({response:'Проверьте шум вечером.'})}
}
const requests = []
global.fetch = async (target,init) => {
  const url = String(target)
  requests.push(url)
  if (url.includes('/auth/v1/user')) return Response.json({id:'owner',email:'owner@example.org'})
  if (url.includes('/interpreter')) {
    const query = new URLSearchParams(init.body).get('data')
    if (query.includes('around:2000')) return Response.json({elements:[
      {lat:52.201,lon:21,tags:{name:'Mokotów',place:'suburb'}},
      {lat:52.202,lon:21,tags:{name:'Sielce',place:'neighbourhood'}},
      {center:{lat:52.203,lon:21},tags:{name:'ЖК Тест',landuse:'residential'}},
      {lat:53,lon:21,tags:{name:'Too far',place:'quarter'}}
    ]})
    if (query.includes(']();')) return new Response(null,{status:400})
    return Response.json({elements:[{id:1,type:'node',lat:52.2,lon:21,tags:{highway:'bus_stop'}}]})
  }
  if (url.includes('/acts/nwua9Gu5YrADL7ZDj/runs?maxTotalChargeUsd=1')) {
    const input = JSON.parse(init.body)
    assert.equal(input.maxReviews,3)
    assert.equal(input.customGeolocation.type,'Polygon')
    assert.equal(init.headers.authorization,'Bearer mock')
    return Response.json({data:{id:'test',defaultDatasetId:'dataset',status:'SUCCEEDED'}})
  }
  if (url.includes('/datasets/dataset/items')) return Response.json([21,21.011].map(lng=>({
    location:{lat:52.205,lng},title:'Cafe',categoryName:'Кафе',placeId:String(lng),
    totalScore:4.7,reviews:[{text:'Шум, шум. PrivateText',name:'Private',reviewerPhotoUrl:'private.jpg'}]
  })))
  return new Response(null,{status:404})
}
const post = (path,body,token='') => worker.fetch(new Request('https://atlas.test/api/'+path,{
  method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},
  body:JSON.stringify(body)
}),env,{waitUntil(){}})
const area = {bbox:'52.19,20.98,52.21,21.02',circle:{lat:52.2,lon:21,radius:800},enrich_data:true}
assert.equal((await post('scrape/start',area)).status,402)
for (let i=0;i<2;i++) {
  const preview = await (await post('analyze',area)).json()
  assert.equal(preview.source,'osm')
  assert.deepEqual(preview.organizations[0].types,['bus_stop'])
}
assert(!requests.some(url=>/apify.com|places.googleapis/.test(url)))
const {token} = await (await post('auth/session',{access_token:'test'})).json()
assert(token)
const pro = await (await post('scrape/start',area,token)).json()
assert.equal(pro.status,'SUCCEEDED',JSON.stringify(pro))
assert.equal(pro.data.length,1)
assert.equal(pro.data[0].rating,4.7)
assert.equal(pro.review_count,1)
assert(pro.summary && !JSON.stringify(pro).includes('Private'))
assert.equal((await (await post('scrape/start',area,token)).json()).from_cache,true)
assert.equal(requests.filter(x=>x.includes('/acts/')).length,1)
assert.equal((await (await post('analyze',area)).json()).source,'osm')
console.log('Rental preview, access control, Google actor, review summary, circle and cache OK')
for(const ai of [env.AI,undefined]){
  env.AI=ai
  const report = await (await post('report',{bbox:area.bbox,scraped_data:pro.data,scores:{overall:60}})).json()
  assert.match(report.report,/Шум и музыка — 1 из 1/)
  assert.match(report.report,/Районы — Mokotów/)
  assert.match(report.report,/Микрорайоны и кварталы — Sielce/)
  assert.match(report.report,/ЖК — ЖК Тест/)
  assert.doesNotMatch(report.report,/Private|private.jpg|Too far/)
}
assert.doesNotMatch(JSON.stringify([...store.values()]),/Private|private.jpg/)
console.log('Report with and without AI, nearby areas and privacy OK')
