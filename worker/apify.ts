import {APIFY_CENTS} from './budget'
import {type AreaShape,distanceMeters,pointInShape,shapeBBox} from './area'
import { countTopics } from './rental-report'
// Google Maps Scraper via Apify. Public previews never call this module.
import type { Env } from './env'
import { type BBox } from './geo'
import type { NormalizedPlace } from './places'

const DEFAULT_ACTOR = 'nwua9Gu5YrADL7ZDj'
const RUN_TTL_SEC = 900 // результат запуска живёт 15 минут

// The actor bills per place, detail page and review; run time is included in the price.
// Time limits can therefore be generous, while places and cents bound the cost.
// Every 4096 MB is one CPU core and the default. Compute is not billed for this actor.
const FAST_MEMORY_MB=8192

const tiers=[
  {radius:400,places:50,cents:50,seconds:210},
  {radius:800,places:72,cents:60,seconds:240},
  {radius:1200,places:120,cents:100,seconds:300},
] as const

/** Search terms for the actor. English works in every country; Russian ones gave weak matches abroad. */
export const CATEGORY_QUERIES: Record<string, string> = {
  Еда: 'cafe',
  Здоровье: 'pharmacy',
  Шопинг: 'supermarket', // 'shop' returned vape and fashion stores first
  Красота: 'beauty salon',
  Спорт: 'gym',
  Образование: 'school',
  Досуг: 'park', // 'tourist attraction' returned murals and plaques
  Авто: 'car repair',
  Финансы: 'bank',
  Услуги: 'laundry',
  Госучреждения: 'local government office',
}
/* One or two categories in a small circle returned a dozen places for the full price.
   A short selection therefore gets related terms. The place limit and cost cap stay the same. */
const EXTRA_QUERIES: Record<string, string[]> = {
  Еда: ['restaurant', 'bar'], Здоровье: ['clinic', 'dentist'], Шопинг: ['convenience store', 'clothing store'],
  Красота: ['hairdresser', 'nail salon'], Спорт: ['yoga studio', 'swimming pool'], Образование: ['kindergarten', 'library'],
  Досуг: ['playground', 'cinema'], Авто: ['parking lot', 'gas station'], Финансы: ['atm'], Услуги: ['post office', 'tailor'],
}
export function searchTerms(categories: string[]): string[] {
  const known = categories.filter(k => CATEGORY_QUERIES[k])
  const extra = known.length === 1 ? 2 : known.length <= 3 ? 1 : 0
  return [...known.map(k => CATEGORY_QUERIES[k]), ...known.flatMap(k => (EXTRA_QUERIES[k] ?? []).slice(0, extra))]
}
const categoryOfTerm = (term: unknown) =>
  Object.keys(CATEGORY_QUERIES).find(k => CATEGORY_QUERIES[k] === term || EXTRA_QUERIES[k]?.includes(String(term)))

export function apifyConfigured(env: Env): boolean {
  return Boolean(apifyToken(env) && actorId(env) === DEFAULT_ACTOR)
}

function actorId(env: Env): string {
  return (env.APIFY_ACTOR_ID || DEFAULT_ACTOR).trim()
}

function policy(env:Env,radius:number) {
  const tier=tiers.find(t=>radius<=t.radius)??tiers[2]
  const n=Number(env.APIFY_MAX_PLACES || 120)
  const wait=Number(env.APIFY_SYNC_WAIT_SEC)
  return {...tier,places:Math.min(tier.places,Number.isInteger(n)&&n>0?n:50),
    cents:Math.min(APIFY_CENTS,tier.cents),
    wait:Math.min(320,Math.max(tier.seconds+15,Number.isFinite(wait)?wait:0))}
}
type Policy=ReturnType<typeof policy>
export function apifyPolicy(env:Env) {
  const limits=tiers.map(t=>{
    const p=policy(env,t.radius)
    return {radius_m:p.radius,actor_timeout_sec:p.seconds,wait_sec:p.wait,max_charge_usd:p.cents/100,max_places:p.places}
  })
  return {...limits[2],partial_results:true,resumable:true,limits}
}

/** Ключ-хеш для дедупликации одновременных запросов по одной зоне. */
function runKey(bbox: BBox, categories: string[]): string {
  const raw = `${bbox.south.toFixed(4)},${bbox.west.toFixed(4)},${bbox.north.toFixed(4)},${bbox.east.toFixed(4)}|${[...categories].sort().join(',')}`
  let h = 0x811c9dc5
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

// Never persist provider response bodies, URLs, credentials or user input.
export class ApifyFailure extends Error {}
function httpFailure(step:string,status:number) {
  const hints:Record<number,string>={
    400:'параметры запроса отклонены',401:'проверьте токен',402:'проверьте оплату и лимиты аккаунта',
    403:'нет доступа',404:'ресурс не найден',429:'слишком много запросов'
  }
  return new ApifyFailure('Apify · '+step+' (HTTP '+status+') — '+(hints[status] || (status>=500?'сбой сервиса':'запрос отклонён'))+'.')
}
function incomplete(status:string){
  switch(status){
    case 'SUCCEEDED': return ''
    case 'TIMED-OUT': return 'Apify остановил сбор по таймауту.'
    case 'ABORTED': return 'Запуск остановлен в Apify.'
    case 'FAILED': return 'Актор Apify завершился с ошибкой. Проверьте журнал запуска.'
    default: return 'Истекло время ожидания завершения Apify.'
  }
}

function apifyToken(env:Env):string {
  return env.APIFY_TOKEN?.trim().replace(/^Bearer\s+/i,'') || ''
}

async function apifyFetch(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `https://api.apify.com/v2${path}`
  return fetch(url, {
    // Workers reject the redirect mode "error" with a TypeError before any request is sent.
    ...init,redirect:"manual",
    headers: { authorization: `Bearer ${apifyToken(env)}`, accept: 'application/json', ...(init.headers as Record<string, string> | undefined) },
    signal: AbortSignal.timeout(20_000),
  })
}

type ApifyRun = {
  usageTotalUsd?: number
  id: string
  status: 'READY' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'ABORTED' | 'TIMED-OUT' | 'TIMING-OUT' | 'ABORTING'
  defaultDatasetId?: string
  startedAt?: string
  finishedAt?: string
  stats?: { durationMillis?: number }
}

/** The square around a circle is 27% larger, and places in its corners were paid for and then dropped. */
function searchRing(shape:AreaShape):number[][] {
  if(shape.kind!=='circle') {
    const {west:w,east:e,north:n,south:s}=shapeBBox(shape)
    return [[w,s],[e,s],[e,n],[w,n],[w,s]]
  }
  const sides=24, reach=shape.radius/Math.cos(Math.PI/sides)/111320
  const ring=Array.from({length:sides},(_,i)=>{
    const turn=2*Math.PI*i/sides
    return [shape.lon+reach*Math.cos(turn)/Math.cos(shape.lat*Math.PI/180),shape.lat+reach*Math.sin(turn)].map(v=>+v.toFixed(6))
  })
  return [...ring,ring[0]]
}

async function startRun(
  env: Env,
  shape: AreaShape,
  categories: string[],
  reviews: boolean,
  limit: Policy,
): Promise<{ run: ApifyRun; input: Record<string, unknown>; queries: string[] }> {
  const queries = searchTerms(categories).slice(0,limit.places)
  if (!queries.length) throw new ApifyFailure('Нет поисковых категорий для Apify.')
  const input = {
    searchStringsArray:queries,
    customGeolocation:{type:'Polygon',coordinates:[searchRing(shape)]},
    maxCrawledPlacesPerSearch:Math.max(1,Math.floor(limit.places/queries.length)),
    language:env.UI_LANG || 'en', maxReviews:reviews ? 3 : 0, scrapeReviewsPersonalData:false,
    maxImages:0, scrapeContacts:false
  }

  const launch=(memory='')=>apifyFetch(env, `/acts/${actorId(env)}/runs?maxTotalChargeUsd=${limit.cents/100}&timeout=${limit.seconds}&restartOnError=false${memory}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  let r = await launch(`&memory=${FAST_MEMORY_MB}`)
  // Apify refused the request, so no run exists. The account may lack memory for a faster run.
  if (r.status===400 || r.status===402) r = await launch()
  if (!r.ok) throw httpFailure('запуск',r.status)
  const payload = (await r.json()) as { data?: ApifyRun }
  const run = payload.data
  if (!run?.id) throw new ApifyFailure('Apify не вернул идентификатор запуска.')
  return { run, input, queries }
}

function terminal(run:ApifyRun) {
  return ['SUCCEEDED','ABORTED','TIMED-OUT','FAILED'].includes(run.status)
}

async function readRun(env:Env,id:string,last:boolean):Promise<ApifyRun|null>{
  try {
    const response=await apifyFetch(env,`/actor-runs/${encodeURIComponent(id)}?waitForFinish=6`)
    if(!response.ok) {
      if(last) throw httpFailure('проверка статуса',response.status)
      return null
    }
    const {data}=await response.json() as {data?:ApifyRun}
    return data?.id===id?data:null
  } catch(e) {if(last) throw e;return null}
}

async function fetchItems(env: Env, datasetId: string, limit:number): Promise<unknown[]> {
  const r = await apifyFetch(env, `/datasets/${datasetId}/items?clean=true&format=json&limit=${limit}`)
  if (!r.ok) throw httpFailure('загрузка мест',r.status)
  const data = (await r.json()) as unknown
  return Array.isArray(data) ? data : []
}

/* ------------------------------------------------------------------ */
/* Нормализация                                                       */
/* ------------------------------------------------------------------ */

function pick<T = unknown>(obj: Record<string, unknown>, keys: string[]): T | undefined {
  for (const k of keys) {
    const v = obj[k]
    if (v !== undefined && v !== null && v !== '') return v as T
  }
  return undefined
}

function num(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^\d.,-]/g, '').replace(',', '.'))
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

function extractCoords(raw: Record<string, unknown>): { lat: number; lon: number } | null {
  const loc = raw.location as Record<string, unknown> | undefined
  const ll = raw.ll as string | undefined
  if (ll && /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(ll)) {
    const [a, b] = ll.split(',').map(Number)
    // в Яндекс-выдаче бывает и lat,lon, и lon,lat — привязываемся к широте Бали/РФ
    const latFirst = Math.abs(a) <= 90 && Math.abs(b) <= 180
    if (latFirst) return { lat: a, lon: b }
    return { lat: b, lon: a }
  }
  const lat = num(pick(raw, ['lat', 'latitude', 'coord_lat', 'locationLat']) ?? loc?.lat)
  const lon = num(pick(raw, ['lon', 'lng', 'longitude', 'coord_lon', 'locationLon']) ?? loc?.lng ?? loc?.lon)
  if (lat && lon) return { lat, lon }
  const coords = pick<unknown>(raw, ['coordinates', 'coord'])
  if (Array.isArray(coords) && coords.length >= 2) {
    const a = num(coords[0])
    const b = num(coords[1])
    if (Math.abs(a) <= 90) return { lat: a, lon: b }
    return { lat: b, lon: a }
  }
  return null
}

function extractStatus(raw: Record<string, unknown>): NormalizedPlace['status'] {
  const bool = pick<boolean>(raw, ['permanentlyClosed', 'isPermanentlyClosed', 'closedPermanently'])
  if (bool === true) return 'CLOSED_PERMANENTLY'
  const temp = pick<boolean>(raw, ['temporarilyClosed', 'isTemporarilyClosed', 'closedTemporarily'])
  if (temp === true) return 'CLOSED_TEMPORARILY'
  const text = String(pick(raw, ['status', 'businessStatus', 'workingStatus', 'closedStatus', 'state']) || '').toLowerCase()
  if (text.includes('permanently') || /закрыт(о)?\s+навсегда/.test(text)) return 'CLOSED_PERMANENTLY'
  if (text.includes('temporarily') || /временно/.test(text)) return 'CLOSED_TEMPORARILY'
  if (text.includes('open') || /работает|открыто/.test(text)) return 'OPERATIONAL'
  // Важно: «сейчас закрыто» (ночью) — это НЕ «закрыто навсегда».
  // Если актор вообще не отдал статус, но отдал часы/признак работы — считаем рабочей.
  const openNow = pick<boolean>(raw, ['openNow', 'isOpen', 'isOpenNow', 'opened'])
  if (typeof openNow === 'boolean') return 'OPERATIONAL'
  const hours = pick(raw, ['workingHours', 'openingHours', 'schedule', 'hours', 'workingHoursText'])
  if (hours || (bool === false && temp === false)) return 'OPERATIONAL'
  return 'UNKNOWN'
}

function extractOpenNow(raw: Record<string, unknown>): boolean | null {
  const v = pick<boolean>(raw, ['openNow', 'isOpen', 'isOpenNow', 'opened'])
  if (typeof v === 'boolean') return v
  const now = String(pick(raw, ['openNowText', 'statusText', 'workingStatus', 'openStatus']) || '').toLowerCase()
  if (/открыто|open/.test(now)) return true
  if (/закрыто|closed/.test(now)) return false
  return null
}

export function normalizeApifyItem(raw: unknown): NormalizedPlace | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const coords = extractCoords(r)
  if (!coords) return null

  // Координаты вне планеты — почти наверняка мусор формата
  if (Math.abs(coords.lat) > 90 || Math.abs(coords.lon) > 180) return null

  const name = String(pick(r, ['name', 'title', 'businessName', 'displayName', 'nameRu']) || '').trim()
  if (!name) return null

  const ids = pick<string | string[] | number>(r, ['id', 'placeId', 'businessId', 'uri', 'url'])
  const id =
    (Array.isArray(ids) ? ids[0] : ids) != null
      ? `apify:${String(Array.isArray(ids) ? ids[0] : ids)}`
      : `apify:${coords.lat.toFixed(5)},${coords.lon.toFixed(5)}:${name}`

  const categoriesRaw = pick<string | string[]>(r, [
    'categories',
    'primaryCategory',
    'category',
    'categoryName',
    'rubric',
    'rubrics',
    'types',
    'categoryTitles',
  ])
  const categories = Array.isArray(categoriesRaw) ? categoriesRaw.map(String) : []
  const primary = categories[0] || String(categoriesRaw || 'другое')

  const searchedFor = categoryOfTerm(r.searchString)
  const rating = num(pick(r, ['totalScore','rating', 'score', 'avgRating', 'ratingValue', 'aggregateRating']))
  const reviews = num(pick(r, ['reviewsCount', 'reviews', 'numReviews', 'reviewCount', 'reviewCountAll']))

  return {
    id,
    name,
    lat: coords.lat,
    lon: coords.lon,
    category: primary,
    types: searchedFor ? [...categories, 'found:' + searchedFor] : categories,
    rating: Math.min(5, Math.max(0, rating)),
    reviews_count: Math.max(0, Math.round(reviews)),
    status: extractStatus(r),
    open_now: extractOpenNow(r),
    price_level: (pick<string>(r, ['priceLevel', 'price', 'priceCategory']) as string) || null,
    address: String(pick(r, ['address', 'fullAddress', 'addressString', 'addr']) || ''),
    source: 'apify',
    fetched_at: Date.now(),
  }
}

/* ------------------------------------------------------------------ */
/* Публичный вызов                                                    */
/* ------------------------------------------------------------------ */

export type ApifyResult = {
  partial?: boolean
  incompleteReason?: string
  usageTotalUsd?: number
  places: NormalizedPlace[]
  run_id: string
  actor_id: string
  items_raw: number
  items_used: number
  duration_ms: number
  cached: boolean
  queries: string[]
  asOf:number
  reviewStats: Record<string,ReturnType<typeof countTopics>>
  items_rejected: number
}

type CachedApify = { at: number; result: ApifyResult }

/* Completed samples are shared between accounts. They hold places and topic counts, not review text. */
const SAMPLE_DAYS=7
const SAMPLE_SHIFT=0.12 // centre shift plus radius change, as a share of the radius; about 90% overlap
type Circle=Extract<AreaShape,{kind:'circle'}>
type SharedSample={area:Circle;result:ApifyResult}
const sampleKey=(kind:string,y:number,x:number)=>`gm:v3:${kind}:${y}:${x}`
const cell=(v:number)=>Math.floor(v*100)
async function readSamples(env:Env,key:string):Promise<SharedSample[]> {
  try {
    const rows=JSON.parse(await env.PORTRAIT_KV.get(key)||'[]') as SharedSample[]
    return rows.filter(s=>s.result.asOf>Date.now()-SAMPLE_DAYS*86400_000)
  } catch {return []}
}
async function findSample(env:Env,area:Circle,kind:string):Promise<ApifyResult|null> {
  const reach=area.radius*SAMPLE_SHIFT, dy=reach/111320, dx=dy/Math.max(0.2,Math.cos(area.lat*Math.PI/180))
  const keys=new Set<string>()
  for(let y=cell(area.lat-dy);y<=cell(area.lat+dy);y++)
    for(let x=cell(area.lon-dx);x<=cell(area.lon+dx);x++) keys.add(sampleKey(kind,y,x))
  const rows=(await Promise.all([...keys].map(k=>readSamples(env,k)))).flat().sort((a,b)=>b.result.asOf-a.result.asOf)
  const hit=rows.find(s=>{
    if(distanceMeters(area.lat,area.lon,s.area.lat,s.area.lon)+Math.abs(area.radius-s.area.radius)>reach) return false
    const inside=(shape:Circle)=>s.result.places.filter(p=>pointInShape(shape,p.lat,p.lon)).length
    const now=inside(area)
    return now>0 && now>=inside(s.area)*0.8
  })
  if(!hit) return null
  // "Open now" was true at collection time only.
  const fresh=Date.now()-hit.result.asOf<RUN_TTL_SEC*1000
  return {...hit.result,cached:true,places:fresh?hit.result.places:hit.result.places.map(p=>({...p,open_now:null}))}
}
async function keepSample(env:Env,area:Circle,kind:string,result:ApifyResult) {
  const key=sampleKey(kind,cell(area.lat),cell(area.lon))
  const rows=await readSamples(env,key)
  await env.PORTRAIT_KV.put(key,JSON.stringify([{area,result},...rows].slice(0,6)),{expirationTtl:SAMPLE_DAYS*86400})
}

export async function fetchApifyPlaces(
  env: Env,
  shape: AreaShape,
  categories: string[],
  opts: { authorize:(cents:number)=>Promise<boolean>; resume?:string; elapsed?:number; refresh?: boolean; reviews?:boolean; onUsage?:(usd:number)=>void },
): Promise<ApifyResult|{pending:string}|{blocked:true}> {
  const bbox=shapeBBox(shape)
  const radius=shape.kind==='circle'?shape.radius:Math.max(bbox.north-bbox.south,
    (bbox.east-bbox.west)*Math.cos((bbox.north+bbox.south)*Math.PI/360))*55660
  const limit=policy(env,radius)
  const key = `google-counts-v7:${env.UI_LANG || 'en'}:${limit.radius}:${!!opts.reviews}:${limit.places}:${runKey(bbox, categories)}`

  const kind=[env.UI_LANG||'en',limit.radius,+!!opts.reviews,limit.places,runKey({south:0,west:0,north:0,east:0},categories)].join(':')

  // Кеш на 15 минут экономит запуски, но кнопка «Обновить» обязана его обходить.
  if (!opts.refresh && !opts.resume) {
    const cached = await env.PORTRAIT_KV.get(key).catch(() => null)
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as CachedApify
        if (Date.now() - parsed.at < RUN_TTL_SEC * 1000) {
          return { ...parsed.result, cached: true }
        }
      } catch {
        /* ignore */
      }
    }
    const shared=shape.kind==='circle' ? await findSample(env,shape,kind).catch(()=>null) : null
    if(shared) return shared
  }

  const started = Date.now()
  const queries=searchTerms(categories)
  if(!opts.resume && !await opts.authorize(limit.cents)) return {blocked:true}
  const done=opts.resume ? await readRun(env,opts.resume,(opts.elapsed??0)>=limit.wait) : (await startRun(env,shape,categories,!!opts.reviews,limit)).run
  if(!done || !terminal(done)){
    if((opts.elapsed??0)<limit.wait) return {pending:done?.id || opts.resume!}
    if(!done?.defaultDatasetId) throw new ApifyFailure('Не удалось получить статус или результаты Apify до конца ожидания.')
  }
  const partial=done.status!=='SUCCEEDED'
  const cost=terminal(done) && typeof done.usageTotalUsd==='number' && Number.isFinite(done.usageTotalUsd) && done.usageTotalUsd>=0 ? done.usageTotalUsd : undefined
  if(cost!==undefined) opts.onUsage?.(cost)
  if(!done.defaultDatasetId) throw new ApifyFailure((incomplete(done.status)+' Apify не вернул набор данных.').trim())

  const items = (await fetchItems(env,done.defaultDatasetId,limit.places)).slice(0,limit.places)
  const normalized = items.map(normalizeApifyItem).filter((x): x is NormalizedPlace => x !== null)
  const places: NormalizedPlace[] = []
  const seen = new Set<string>()
  for (const p of normalized) {
    if (seen.has(p.id)) continue
    // Приблизительная отбраковка мусора далеко за пределами зоны
    if (p.lat < bbox.south - 0.05 || p.lat > bbox.north + 0.05) continue
    if (p.lon < bbox.west - 0.05 || p.lon > bbox.east + 0.05) continue
    seen.add(p.id)
    places.push(p)
  }

  const reviewStats:ApifyResult["reviewStats"] = {}
  if (opts.reviews) for (const raw of items) {
    const p = normalizeApifyItem(raw)
    const reviews = (raw as {reviews?:{text?:string}[]})?.reviews
    if (p && seen.has(p.id))
      reviewStats[p.id] = countTopics(Array.isArray(reviews) ? reviews : [])
  }
  const result: ApifyResult = {
    reviewStats, asOf:Date.now(),
    usageTotalUsd:cost, partial, incompleteReason:incomplete(done.status),
    places,
    run_id: done.id,
    actor_id: actorId(env),
    items_raw: items.length,
    items_used: places.length,
    duration_ms: Date.now() - started,
    cached: false,
    queries,
    items_rejected: items.length - places.length,
  }

  if(!partial && places.length) await env.PORTRAIT_KV.put(key, JSON.stringify({ at: Date.now(), result }), {
    expirationTtl: RUN_TTL_SEC,
  }).catch(() => {})
  if(!partial && places.length && shape.kind==='circle') await keepSample(env,shape,kind,result).catch(()=>{})

  return result
}
