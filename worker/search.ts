import type {Env} from './env'

// One atomic reservation per uncached lookup across all Worker instances.
// No addresses in D1. Fail closed if the binding or the counter is unavailable.
const ready = new WeakSet<object>()
async function reserve(env:Env, source:string) {
  const db=env.LEDGER
  if(!db) return false
  if(!ready.has(db)) {
    await db.prepare('CREATE TABLE IF NOT EXISTS search_usage (provider TEXT PRIMARY KEY, day TEXT, used INTEGER, last_ms INTEGER)').run()
    ready.add(db)
  }
  const result=await db.prepare(`INSERT INTO search_usage VALUES (?,date('now'),1,?)
    ON CONFLICT(provider) DO UPDATE SET day=excluded.day,last_ms=excluded.last_ms,
    used=CASE WHEN day=excluded.day THEN used+1 ELSE 1 END
    WHERE excluded.last_ms-last_ms>=? AND (day<>excluded.day OR used<?)`)
    .bind(source,Date.now(),source==='geoapify'?250:1100,source==='geoapify'?2900:500).run()
  return result.meta.changes===1
}

type Hit={display_name:string;lat:number;lon:number;kind:string}
const manual={source:'manual',results:[]}
async function lookup(env:Env,q:string,url:URL,geo:boolean) {
  const source=geo?'geoapify':'nominatim'
  const params=new URLSearchParams({limit:'8'})
  if(geo) {
    params.set('text',q)
    params.set('format','json')
    params.set('lang',env.UI_LANG||'en')
  } else {
    params.set('q',q)
    params.set('format','jsonv2')
    params.set('accept-language',env.UI_LANG||'en')
  }
  const lat=Number(url.searchParams.get('lat')), lon=Number(url.searchParams.get('lon'))
  if(url.searchParams.has('lat') && url.searchParams.has('lon') && Math.abs(lat)<=90 && Math.abs(lon)<=180) {
    if(geo) params.set('bias','proximity:'+lon.toFixed(2)+','+lat.toFixed(2))
    else if(Math.abs(lat)<89 && Math.abs(lon)<179)
      params.set('viewbox',[lon-.25,lat+.18,lon+.25,lat-.18].map(n=>n.toFixed(2)).join(','))
  }
  const cache=(globalThis.caches as CacheStorage & {default?:Cache})?.default
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('v2:'+source+params.toString()))
  const key=url.origin+'/__address/'+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
  const cached=await cache?.match(key)
  if(cached) return {source,results:await cached.json() as Hit[]}
  if(!await reserve(env,source)) return null
  if(geo) params.set('apiKey',env.GEOAPIFY_API_KEY!)
  const endpoint=geo?'https://api.geoapify.com/v1/geocode/autocomplete':'https://nominatim.openstreetmap.org/search'
  const res=await fetch(endpoint+'?'+params,{headers:{'User-Agent':'CityPortrait/1.0 (+https://cityportrait.app)'},signal:AbortSignal.timeout(4000)})
  if(!res.ok) return null
  const data:any=await res.json()
  const results:Hit[]=[]
  for(const p of geo?data.results:data) {
    const lat=Number(p.lat),lon=Number(p.lon)
    const display_name=String(p.formatted||p.display_name||'').slice(0,220)
    if(!display_name || !(Math.abs(lat)<=90 && Math.abs(lon)<=180)) continue
    const type=geo?p.result_type:p.category==='highway' || p.class==='highway'?'street':p.addresstype
    const kind=['city','town','village','municipality','hamlet'].includes(type)?'city':
      ['state','county','country','region'].includes(type)?'region':
      ['district','suburb','neighbourhood','quarter','borough','city_district'].includes(type)?'district':
      ['street','road','highway','primary','secondary','trunk','tertiary','residential','pedestrian','living_street','service','unclassified'].includes(type)?'street':
      ['building','house','amenity','shop','office','tourism'].includes(type)||p.housenumber?'point':'district'
    if(results.some(r=>r.display_name===display_name || (kind==='street' && r.kind==='street' &&
      r.display_name.split(',')[0]===display_name.split(',')[0] && Math.abs(lat-r.lat)<.015 && Math.abs(lon-r.lon)<.025))) continue
    results.push({lat,lon,kind,display_name})
  }
  await cache?.put(key,new Response(JSON.stringify(results),{headers:{'Cache-Control':'public, max-age=3600'}})).catch(()=>{})
  return {source,results}
}

export async function geocodeSearch(env:Env,q:string,url:URL) {
  if(env.GEOAPIFY_API_KEY) {
    const hits=await lookup(env,q,url,true).catch(()=>null)
    if(hits?.results.length) return hits
  }
  // Public Nominatim is never used for autocomplete.
  if(url.searchParams.get('submit')!=='1') return manual
  return await lookup(env,q,url,false).catch(()=>null) || {source:'unavailable',results:[]}
}
