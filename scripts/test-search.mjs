import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import worker from '../worker/standalone.js'
const db=new DatabaseSync(':memory:')
const env={
  LEDGER:{prepare(sql) {
    const s=db.prepare(sql)
    let args=[]
    return {bind(...values){args=values;return this},async run(){return {meta:s.run(...args)}}}
  }},
  PORTRAIT_KV:{get:async()=>null,put:async()=>{}}
}
const calls=[],cache=new Map()
globalThis.caches={default:{async match(k){return cache.get(k)?.clone()},async put(k,v){cache.set(k,v)}}}
globalThis.fetch=async url=>{
  const u=new URL(url)
  calls.push(u)
  const p={formatted:'Marszałkowska 104, Warszawa',lat:52.23,lon:21.01,result_type:'building'}
  return Response.json(u.hostname==='api.geoapify.com'?{results:[p,p]}:[{display_name:'Warszawa',lat:52,lon:21,addresstype:'city'},{category:'highway',addresstype:'secondary',place_rank:26,lat:52.23,lon:21.01,display_name:'Marszałkowska, Centrum'}])
}
async function search(q='Marsz',extra='') {
  const req=new Request('https://cityportrait.app/api/search?lat=52.232&lon=21.014&q='+q+extra)
  const r=await worker.fetch(req,env,{waitUntil(){}})
  return r.json()
}
assert.equal((await search()).source,'manual')
assert.equal(calls.length,0)
env.GEOAPIFY_API_KEY='sample-secret'
const hit=await search()
assert.equal(hit.source,'geoapify')
assert.equal(hit.results.length,1)
assert.equal(hit.results[0].kind,'point')
assert.equal(calls[0].searchParams.get('bias'),'proximity:21.01,52.23')
assert(!JSON.stringify(hit).includes('sample-secret'))
await search()
assert.equal(calls.length,1)
db.exec("UPDATE search_usage SET used=2900,last_ms=0")
assert.equal((await search('Other')).source,'manual')
assert.equal(calls.length,1)
assert.equal((await search('Other','&submit=1')).results[0].kind,'city')
assert.equal((await search('Other','&submit=1')).results[1].kind,'street')
assert.equal(calls.at(-1).hostname,'nominatim.openstreetmap.org')
db.exec("UPDATE search_usage SET day='2000-01-01',last_ms=0")
assert.equal((await search('Another')).source,'geoapify')
assert.equal(db.prepare("SELECT used FROM search_usage WHERE provider='geoapify'").get().used,1)
console.log('Search quota, cache, fallback and map bias OK')
