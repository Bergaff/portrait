import {prepareSpend,reserveActor,releaseUnstarted} from './apify-budget'
import { topicFor } from './chat'
import {nearbyAreas} from './nearby-areas'
import {saveSample,syncVenues,venueKind} from './venue-sync'
import {recordReport,activeReport,buyerReference,claimTest,claim,metric,deepReportIn,followUp,CHAT_LIMIT,CHAT_SECONDS} from './budget'
import { briefSection, collectFacts, daySection, ratedPlaces, teaser, viewingChecklist } from './insights'
import { openShared, shareReport } from './share'
import { REPORT_SECONDS, cleanName, deleteReport, listReports, type ReportCard } from './reports'
import { nearbyReport, reviewReport, sunParagraph, type countTopics } from './rental-report'
/**
 * HTTP-роутер воркера. Контракты старых эндпоинтов сохранены:
 *   POST /api/analyze        {bbox}                 -> {organizations, scores, categories, org_text, ...}
 *   POST /api/scrape/start   {bbox, categories...}  -> {run_id, status, ...}
 *   GET  /api/scrape/status/:runId                  -> {status, data, ...}
 *   POST /api/chat           {question|message,...} -> {answer, response}
 *   POST /api/report         {scores, org_text...}  -> {report}
 *   GET  /api/search?q=                             -> {results, source}
 *   POST /api/auth/status                           -> {is_pro, is_vip, plan}
 *
 * Плюс новые:
 *   POST /api/analyze?refresh=1  — принудительно свежие данные
 *   GET  /api/watchlist          — наблюдаемые зоны и их последние диффы
 *   GET  /api/digest?days=7      — «что изменилось за неделю» по всем зонам
 *   POST /api/auth/session       — Supabase-сессия -> подписанный план-токен
 *   POST /api/auth/trial         — 7 дней PRO один раз
 */

import type { Env, WorkerContext } from './env'
import { AI_SYSTEM_RULES, askAI } from './ai'
import {
  buildBrief,
  buildAlerts,
  calculateScores,
  categoryOf,
  countCategories,
  findGaps,
  reportFallbackMarkdown,
} from './analysis'
import { geocodeSearch } from "./search"
import { bboxAreaKm2, bboxToString, parseBbox, reversePlace, localityNames } from './geo'
import { verifyArea } from './geo-verify'
import { fetchOsmPlaces, isPlace } from './osm'
import { placesConfigured, type NormalizedPlace } from './places'
import {
  diffSnapshots,
  listWatched,
  readSnapshot,
  snapshotKey,
  toSnapshotPlace,
  writeSnapshot,
  type Snapshot,
  type SnapshotDiff,
} from './snapshots'
import { buildFreshness, fail, json, type Freshness } from './http'
import { handleSession, handleStatus, handleTrial, planStatus } from './auth'
import { demoPlaces, nearUbud } from './demo'
import { ApifyFailure, apifyConfigured, fetchApifyPlaces, apifyPolicy } from './apify'
import { buildDistrictReport } from './districts'
import { distanceMeters, parseArea, pointInShape, shapeAreaKm2, shapeBBox } from './area'
import { canTestReports, clearSessionCookie, oauthCallback, signinConfig, signinMe, startOAuth, telegramCallback } from './signin'
import type { Provider } from './signin'
import { buildingAt, insideBuilding } from './building'
import { langNames, namedCategories, questionLang, requestLang, writeIn } from './lang'
import { countLang, logQuestion, visit } from './stats'
import {checkout,checkoutStatus,lavaWebhook,settleOpen,warmOffers} from './lava'
import { supportRequest } from './support'

const LEGACY_SLUG: Record<string, string> = {
  Еда: 'cafe',
  Здоровье: 'pharmacy',
  Шопинг: 'supermarket',
  Красота: 'beauty',
  Спорт: 'gym',
  Образование: 'school',
  Досуг: 'cinema',
  Авто: 'car_repair',
  Финансы: 'bank',
  Услуги: 'laundry',
  Госучреждения: 'townhall',
}

const DEFAULT_CATEGORIES = ['Еда', 'Здоровье', 'Шопинг', 'Красота', 'Спорт', 'Образование', 'Досуг']

/** Быстрый асинхронный хеш строки (FNV-1a + длина) — для ключей кеша. */
function hash(input: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36) + input.length.toString(36)
}

async function rateLimit(env: Env, req: Request, bucket: string, limit: number, windowSec: number): Promise<boolean> {
  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'local'
  const key = `rl:${bucket}:${ip}`
  try {
    const raw = await env.PORTRAIT_KV.get(key)
    const count = raw ? Number(raw) || 0 : 0
    if (count >= limit) return false
    await env.PORTRAIT_KV.put(key, String(count + 1), { expirationTtl: windowSec })
    return true
  } catch {
    return !bucket.startsWith("pro:")
  }
}

const FRESH_TTL_MIN = 20

type AnalyzeCore = {
  places: NormalizedPlace[]
  snapshot: Snapshot | null
  diff: SnapshotDiff
  source: 'apify' | 'google' | 'osm'
  requests: number
  apify?: { run_id: string; items_raw: number; items_used: number; duration_ms: number; cached: boolean }
  truncated: boolean
  coverage: string
  lat: number
  lon: number
  locality: string
  placeName: string
  verify: Awaited<ReturnType<typeof verifyArea>>
  fallback?: boolean
  freshness: Freshness
}

async function analyzeCore(
  env: Env,
  bbox: NonNullable<ReturnType<typeof parseBbox>>,
  categories: string[],
  opts: { refresh?: boolean; radius?: number; maxRequests?: number; warmOnly?: boolean } = {},
): Promise<AnalyzeCore> {
  const key = snapshotKey(bbox)
  const middle = { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 }
  const location=reversePlace(env,middle.lat,middle.lon).catch(()=>null)
  const stored = await readSnapshot(env, key, bbox)
  const prev = stored?.source === 'osm' || (env as Env & { DEMO_ANALYSIS?: string }).DEMO_ANALYSIS === 'true' ? stored : null
  const fresh = prev && Date.now() - prev.as_of < FRESH_TTL_MIN * 60000 && !opts.refresh

  let places: NormalizedPlace[] = []
  let demo = false
  let source: 'apify' | 'google' | 'osm' = 'apify'
  let requests = 0
  let truncated = false
  let coverage = ''

  async function fromSnapshot(prev:NonNullable<typeof stored>,fallback:boolean):Promise<AnalyzeCore> {
    const place=await location
    source = prev.source === "osm" ? "osm" : "apify"
    places = prev.places.filter(p=>prev.source!=='osm' || isPlace(p.types)).map((p) => ({
      id: p.id,
      name: p.name || 'Без названия',
      lat: p.lat,
      lon: p.lon,
      category: p.category,
      types: p.types || [],
      rating: p.rating,
      reviews_count: p.reviews,
      status: (p.status as NormalizedPlace['status']) || 'UNKNOWN',
      open_now: typeof p.open_now === 'boolean' ? p.open_now : null,
      price_level: null,
      address: '',
      source: (prev.source as NormalizedPlace['source']) || 'apify',
      fetched_at: prev.as_of,
    }))
    coverage = fallback ? 'Сохранённые данные за последние сутки.' : 'Сохранённые данные за последние 20 минут.'
    return {
      places,
      snapshot: prev,
      fallback,
      diff: diffSnapshots(prev, places),
      source,
      requests: 0,
      truncated: false,
      coverage,
      lat: (bbox.south + bbox.north) / 2,
      lon: (bbox.west + bbox.east) / 2,
      locality: localityNames(place),
      placeName: prev.city,
      verify: await verifyArea(env, bbox, places.length, {place}),
      freshness: buildFreshness({ asOf: prev.as_of, source, cached: true, ttlMin: FRESH_TTL_MIN, changes: 0 }),
    }
  }

  if(fresh && prev) return fromSnapshot(prev,false)

  let apifyInfo: AnalyzeCore['apify'] = undefined
  // Public previews and scheduled updates must never start paid actors.
  // 3) Демо-фикстура — только локально
  if (
    !places.length &&
    !apifyConfigured(env) &&
    !placesConfigured(env) &&
    (env as Env & { DEMO_ANALYSIS?: string }).DEMO_ANALYSIS === 'true' &&
    nearUbud((bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2)
  ) {
    places = demoPlaces()
    demo = true
    source = 'apify'
    coverage = 'Демо-данные (DEMO_ANALYSIS=true): сеть недоступна, показан образец района Убуд.'
  }
  if (!places.length) {
    source = 'osm'
    try {
      places = await fetchOsmPlaces(bbox, 1500, env.OVERPASS_URL)
    } catch (error) {
      // Never renew stale data or use it for scheduled refreshes.
      if (!opts.warmOnly && prev?.source==='osm' && prev.places.length && Date.now()-prev.as_of<86400000)
        return fromSnapshot(prev,true)
      throw error
    }
    coverage = `OpenStreetMap (бесплатно). ${places.length} объектов; рейтинги и статусы недоступны — для них нужен ключ Google Places.`
  }

  const place=await location
  const placeName = place?.name || prev?.city || (demo ? 'Убуд, Бали (демо)' : '')
  const snapKey = key
  const diff = diffSnapshots(prev, places)
  const verify = await verifyArea(env, bbox, places.length, {place})

  const snapshot: Snapshot = {
    version: 2,
    key: snapKey,
    bbox,
    city: placeName,
    source,
    as_of: Date.now(),
    place_count: places.length,
    places: places.map((p) => toSnapshotPlace(p, env.SNAPSHOT_STORE_NAMES !== 'false')),
    analysis: null,
  }
  if (!opts.warmOnly) await writeSnapshot(env, snapshot)

  return {
    places,
    snapshot: prev,
    diff,
    source,
    requests,
    apify: apifyInfo,
    truncated,
    coverage,
    lat: middle.lat,
    lon: middle.lon,
    placeName,
    locality: localityNames(place),
    verify,
    freshness: buildFreshness({
      asOf: snapshot.as_of,
      source,
      cached: false,
      ttlMin: FRESH_TTL_MIN,
      changes: diff.opened + diff.closed + diff.vanished,
    }),
  }
}

function toOrganizations(places: NormalizedPlace[]) {
  return places.map((p) => {
    const ui = categoryOf(p)
    return {
      name: p.name,
      types: p.types,
      amenity: LEGACY_SLUG[ui] || 'другое',
      category: p.category,
      category_ui: ui,
      rating: p.rating,
      reviews_count: p.reviews_count,
      status: p.status,
      open_now: p.open_now,
      lat: p.lat,
      lon: p.lon,
      address: p.address,
      source: p.source,
    }
  })
}

/** No double blank lines and no gap between a heading and its text. */
const tidy=(md:string)=>md.replace(/\n{3,}/g,'\n\n').replace(/^(## .+)\n\n/gm,'$1\n')

function toOrgText(places: NormalizedPlace[]): string {
  return places
    .slice(0, 200)
    .map((p) => {
      const bits = [`- ${p.name}: ${p.category || 'другое'}`]
      if (p.rating) bits.push(`★${p.rating}`)
      if (p.reviews_count) bits.push(`${p.reviews_count} отз.`)
      if (p.status === 'CLOSED_PERMANENTLY') bits.push('ЗАКРЫТО НАВСЕГДА')
      if (p.status === 'CLOSED_TEMPORARILY') bits.push('временно закрыто')
      return bits.join(' · ')
    })
    .join('\n')
}

function categoriesForPlaces(places: NormalizedPlace[]) {
  return countCategories(places)
}

async function handleAnalyze(env: Env, req: Request, url: URL): Promise<Response> {
  if (!(await rateLimit(env, req, 'analyze', 40, 3600))) return fail(429, 'Слишком много запросов, подождите минуту')
  const body = (await req.json().catch(() => ({}))) as {
    bbox?: string
    circle?: { lat?: number; lon?: number; radius?: number } | string
    categories?: string[]
    radius?: number
  }
  /* Область приходит либо рамкой, либо кругом. Из круга получаем ту же
     рамку для запросов к картам, а радиус уходит в скрапер отдельно:
     сервер карт умеет искать по центру и радиусу, и это точнее, чем
     описанный прямоугольник (он шире круга по углам). */
  const circleBody = body.circle
    ? typeof body.circle === 'string'
      ? body.circle
      : [body.circle.lat, body.circle.lon, body.circle.radius].join(',')
    : null
  const shape = parseArea({ bbox: body.bbox || null, circle: circleBody, shape: body.circle ? 'circle' : 'bbox' })
  if (!shape) return fail(400, 'Область не разобрана: ожидается bbox "south,west,north,east" или circle "lat,lon,радиус в метрах"')
  const bbox = shapeBBox(shape)

  const categories = Array.isArray(body.categories) && body.categories.length ? body.categories : DEFAULT_CATEGORIES
  const areaKm2 = shapeAreaKm2(shape, bboxAreaKm2)
  if (areaKm2 > 60) {
    return fail(
      400,
      `Область слишком большая (${areaKm2.toFixed(1)} км²). Выделите квартал до ~60 км², иначе данные будут выборочными и дорогими.`,
    )
  }

  const refresh = url.searchParams.get('refresh') === '1'
  try {
    const core = await analyzeCore(env, bbox, categories, {
      refresh,
      radius: shape.kind === 'circle' ? Math.round(shape.radius) : body.radius,
      maxRequests: areaKm2 > 12 ? 12 : 9,
    })
    /* Для круга засчитываем только точки внутри круга: скрапер ищет по
       описанному прямоугольнику, и его углы выходят за пределы выделения.
       Без этого отсечения в круге оказались бы места из-за его края. */
    const inside = shape.kind === 'circle'
      ? core.places.filter((p) => pointInShape(shape, p.lat, p.lon))
      : core.places
    const {places:kept,synced} = core.source==='osm' ? await syncVenues(env,shape,inside) : {places:inside,synced:false}
    // A provider change does not constitute a real opening or closure.
    if(synced) {
      core.diff=diffSnapshots(null,kept)
      core.coverage='Для сверенных типов заведений показана выборка Google Maps. Остальные объекты взяты из OpenStreetMap.'
    }
    const scores = calculateScores(kept, bbox, core.source === 'google',areaKm2)
    const cats = categoriesForPlaces(kept)
    const alerts = buildAlerts(kept, core.diff)
    const gaps = findGaps(cats, scores)
    const brief = buildBrief(core.placeName, scores, cats, core.diff)
    if (!synced && shape.kind === 'circle' && kept.length !== core.places.length) {
      core.coverage = (core.coverage ? core.coverage + ' ' : '') +
        `Внутри круга ${kept.length} мест из ${core.places.length} найденных по рамке.`
    }

    const preview = shape.kind === 'circle' && kept.length ? teaser(collectFacts(kept, shape.lat, shape.lon,
      { mapKnown: core.source === 'osm' && !core.fallback, radius: Math.round(shape.radius), inHouse: 0, reviews: '' })) : null
    return json({
      teaser: preview,
      // ---- контракт старого фронта ----
      organizations: toOrganizations(kept),
      synced, fallback:!!core.fallback,
      scores,
      categories: cats,
      org_text: toOrgText(kept),
      // ---- новые данные ----
      area: {
        name: core.placeName,
        locality: core.locality,
        lat: core.lat,
        lon: core.lon,
        bbox: bboxToString(bbox),
        shape: shape.kind,
        circle: shape.kind === 'circle' ? { lat: shape.lat, lon: shape.lon, radius: shape.radius } : null,
        area_km2: Math.round(areaKm2 * 1000) / 1000,
        verify: core.verify,
      },
      freshness: core.freshness,
      changes: core.diff,
      alerts,
      gaps,
      brief,
      source: core.source,
      demo: core.source === "apify" && !core.apify,
      coverage: core.coverage,
      apify: core.apify || null,
      limits: {
        places_requests: core.requests,
        truncated: core.truncated,
        snapshot_ttl_days: Number(env.SNAPSHOT_TTL_DAYS || '30'),
        snapshot_store_names: env.SNAPSHOT_STORE_NAMES !== 'false',
        snapshot_key: snapshotKey(bbox),
        fresh_ttl_min: FRESH_TTL_MIN,
      },
    })
  } catch {
    const center=await reversePlace(env,(bbox.north+bbox.south)/2,(bbox.west+bbox.east)/2)
    return json({error:'Не удалось загрузить обзор. Попробуйте ещё раз.',locality:localityNames(center)},{status:503})
  }
}

async function handleScrapeStart(env: Env, req: Request): Promise<Response> {
  const status = await planStatus(env, req)
  // Distinguish a configuration fault from an expired session. Neither is a payment problem.
  if (!env.SUPABASE_SERVICE_KEY) return fail(503, 'Вход временно не настроен на сервере. Обратитесь в поддержку.')
  if (!status.user_id) return fail(401, 'Сеанс истёк. Войдите в аккаунт заново.')
  if (!env.PORTRAIT_KV) return fail(503, "Для глубокого анализа требуется KV")
  if (!apifyConfigured(env)) return fail(503, 'Сбор Google Maps пока не подключён')
  if (!req.headers.get('content-type')?.includes('application/json')) return fail(415, 'Ожидается JSON')
  const body = await req.json().catch(() => null) as {
    test?: boolean; resume?:boolean; reopen?:boolean; bbox?: string; circle?: {lat:number;lon:number;radius:number}; categories?: string[]; house?: string; name?: string
  } | null
  if (!body || typeof body.bbox !== 'string') return fail(400, 'Укажите область')
  const c = body.circle
  const area = parseArea({bbox: body.bbox, shape: c ? 'circle' : 'bbox',
    circle: c ? [c.lat,c.lon,c.radius].join(',') : null})
  if (!area || (area.kind==='circle' && area.radius>1200)) return fail(400,'Выберите радиус до 1200 м')
  const bbox = shapeBBox(area)
  const width=(bbox.east-bbox.west)*111.32*Math.max(0.2,Math.cos((bbox.south+bbox.north)*Math.PI/360))
  if (width>2.41 || (bbox.north-bbox.south)*111.32>2.41 || bbox.west < -180 || bbox.east>180 ||
      bbox.north>90 || bbox.south < -90 || (area.kind==='bbox' && bboxAreaKm2(bbox)>4.53))
    return fail(400,'Слишком большая область. Выберите один адрес или уменьшите выделение до 4,53 км² и 2,4 км по каждой стороне.')
  if(!env.LEDGER) return fail(503,'Учёт расходов не подключён. Платный сбор заблокирован.')
  const categories = Array.isArray(body.categories) && body.categories.length
    ? DEFAULT_CATEGORIES.concat(['Авто','Финансы','Услуги','Госучреждения']).filter(k=>body.categories!.includes(k))
    : DEFAULT_CATEGORIES
  if (!categories.length) return fail(400,'Выберите категорию')
  const selection=JSON.stringify([area,categories,true])
  if(req.headers.has('cookie') && req.headers.get('origin')!==new URL(req.url).origin)
    return fail(403,'Недопустимый источник запроса.')
  const test=body.test===true
  if(test && (req.headers.get('origin')!==new URL(req.url).origin || !await canTestReports(env,req,status.user_id)))
    return fail(403,'Тестовый разбор недоступен для этого аккаунта.')
  const active=await activeReport(env,status.user_id,selection,test)
  const polling=!!active || body.resume===true
  if(!await rateLimit(env,req,(polling?'poll:':'pro:')+status.user_id,polling?360:14,3600))
    return fail(429,'Лимит запросов исчерпан. Попробуйте позже.')
  const pending=(run:string,elapsed:number)=>json({status:'RUNNING',run_id:run,elapsed},{status:202,headers:{'cache-control':'no-store'}})
  if(active && !(active.stage?.startsWith('apify:') && active.stage.length>6)){
    // Up to 320 s of collection plus the report itself.
    if(active.elapsed<440) return pending(active.run,active.elapsed)
    return fail(409,'Предыдущий разбор прервался. Новый сбор не запущен. Обратитесь в поддержку.')
  }
  if(body.resume===true && !active){
    if(test){
      const previous=await claimTest(env,status.user_id,selection,true)
      return previous && 'replay' in previous && previous.replay?handleScrapeStatus(env,req,previous.run):fail(409,'Сбор прерван. Повторного запуска не было.')
    }
  }
  if(!active) await prepareSpend(env.LEDGER)
  const ticket=active ?? (test ? await claimTest(env,status.user_id,selection) : await claim(env,status.user_id,selection,body.reopen===true || body.resume===true))
  if(ticket && 'error' in ticket) return fail('empty' in ticket ? 402 : 409,ticket.error!)
  if(!ticket) return fail(409,'Разбор уже запущен или выдача временно недоступна. Новый разбор не списан.')
  if(ticket.replay) return handleScrapeStatus(env,req,ticket.run)
  let locked=false
  let charged:number|null=null
  let stage='сбор данных Apify'
  let diagnostic=''
  let aiCode:string|null=null
  try {
    const res = await fetchApifyPlaces(env,area,categories,{
      authorize:async cents=>{
        stage='резервирование бюджета Apify в D1'
        const reserved=await reserveActor(env.LEDGER!,ticket.run,cents)
        stage='сбор данных Apify'
        return reserved
      },
      reviews:true,onUsage:usd=>{charged=usd},
      resume:active?.stage?.slice(6),elapsed:active?.elapsed})
    if('blocked' in res){
      await releaseUnstarted(env.LEDGER,ticket.run,test)
      return fail(429,'Суточный бюджет сбора исчерпан или запуск приостановлен. Разбор не списан. Лимит обновится в 03:00 UTC+3.')
    }
    if('pending' in res){
      stage='запись запуска Apify в D1'
      if(!active) await env.LEDGER.prepare("UPDATE orders SET ai=? WHERE digest=? AND status='running' AND ai IS NULL")
        .bind('apify:'+res.pending,ticket.key).run()
      return pending(ticket.run,active?.elapsed??0)
    }
    stage='запись результатов сбора в D1'
    const lock=await env.LEDGER.prepare("UPDATE orders SET ai='building',actor_usd=? WHERE digest=? AND status='running' AND ai IS ?")
      .bind(res.cached?0:charged,ticket.key,active?.stage??null).run()
    if(!lock.meta.changes) return pending(ticket.run,active?.elapsed??0)
    locked=true
    if(res.cached) charged=0
    stage='проверка мест в радиусе'
    const places = res.places.filter(p=>pointInShape(area,p.lat,p.lon))
    const classified=places.map(p=>{
      const kind=venueKind(p)
      return kind?{...p,types:[kind,...p.types]}:p
    })
    const data = toOrganizations(classified).map((item,i)=>{
      return {...item, reviewStats:res.reviewStats[places[i].id]}
    })
    const groups=new Map<string,number[]>()
    for(const p of data){
      if(p.status==='CLOSED_PERMANENTLY'||!(p.rating>0 && p.rating<=5)) continue
      const ratings=groups.get(p.category_ui)??[]
      ratings.push(p.rating)
      groups.set(p.category_ui,ratings)
    }
    const ratingsByCategory=[...groups].map(([category,values])=>({
      category,count:values.length,average:Math.round(10*values.reduce((sum,v)=>sum+v,0)/values.length)/10
    })).sort((a,b)=>b.count-a.count)
    const ratingSection=ratingsByCategory.some(g=>g.category!=='Другое')?'\n\n## Средние оценки по категориям\n'+ratingsByCategory.filter(g=>g.category!=='Другое').map(g=>
      '- '+g.category+' — ★ '+g.average.toFixed(1).replace('.',',')+' из 5').join('\n')+'\n\n':''
    const summary = reviewReport(data)
    const review_count = data.reduce((n,p)=>n+(p.reviewStats?.count||0),0)
    if(!places.length) {
      const why=!res.items_raw?'Apify вернул пустой список мест.':!res.places.length?
        'В ответе нет подходящих карточек с названием и координатами.':'Все полученные места за пределами выбранной зоны.'
      diagnostic=[res.incompleteReason,why].filter(Boolean).join(' ')
      throw Error('Empty dataset')
    }
    stage='подготовка отчёта'
    const runId = ticket.run
    // The capped sample supplies ratings. Infrastructure also includes the
    // wider OSM inventory, even if the customer skipped the free overview.
    const infrastructure=analyzeCore(env,bbox,DEFAULT_CATEGORIES).then(core=>{
      if(core.source!=='osm') return []
      const norm=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
      const names=new Map<string,NormalizedPlace[]>()
      for(const p of classified) {
        const key=norm(p.name)
        if(key) names.set(key,[...(names.get(key)||[]),p])
      }
      return core.places.filter(p=>pointInShape(area,p.lat,p.lon) &&
        !names.get(norm(p.name))?.some(q=>distanceMeters(p.lat,p.lon,q.lat,q.lon)<60))
    }).catch(()=>[])
    const nearby=nearbyReport(env,bbox,area).catch(()=>'')
    const house=area.kind==='circle'?buildingAt(env,area.lat,area.lon,typeof body.house==='string'?body.house.slice(0,20):'').catch(()=>null):null
    const extra=await infrastructure
    const inventory=[...classified.filter(p=>p.status!=='CLOSED_PERMANENTLY'),...extra]
    const categoriesAll=categoriesForPlaces(inventory)
    const scores=calculateScores(inventory,bbox,false,shapeAreaKm2(area,bboxAreaKm2))
    // Only cards from Google carry a status. Map objects have none and are not counted as working.
    scores.working=classified.filter(p=>p.status==='OPERATIONAL').length
    scores.closed_permanently=classified.filter(p=>p.status==='CLOSED_PERMANENTLY').length
    const overview=extra.length?'## Что есть вокруг дома\nНа карте отмечено '+inventory.length+' объектов. Плотность — '+scores.poi_density+' на км².\n\n':''
    const center=[(bbox.south+bbox.north)/2,(bbox.west+bbox.east)/2]
    const nearbyTypes=[
      ['остановки',['bus_stop','tram_stop','subway_entrance','station']],
      ['продуктового магазина',['supermarket','convenience','grocery']],
      ['аптеки',['pharmacy']],
      ['бара или клуба',['bar','nightclub','pub']],
      ['школы',['school']],
      ['кафе или ресторана',['restaurant','cafe','fast_food']]
    ] as const
    const routes=nearbyTypes.flatMap(([label,kinds])=>{
      let nearest=Infinity
      for(const p of inventory) if(p.types.some(tag=>kinds.some(k=>k===tag)))
        nearest=Math.min(nearest,distanceMeters(center[0],center[1],p.lat,p.lon))
      return Number.isFinite(nearest)?[{label,meters:Math.round(nearest)}]:[]
    })
    const trip=routes.find(r=>r.meters>=15)
    const viewing='## Что проверить перед арендой\n'+(trip?
      'От дома до '+trip.label+' около '+trip.meters+' м по прямой. Пройдите этот путь пешком, чтобы понять, сколько времени займут переходы и обходы дворов. ':
      'Назначьте просмотр на время, когда вы обычно возвращаетесь с работы. По пути от остановки посмотрите, хорошо ли освещены переходы и двор. ')+
      'В спальне откройте окно на минуту, а затем закройте. Так вы услышите, насколько окна приглушают уличный шум.\n'
    // Counts by exact type: broad categories hide bars, stops and schools from the chat.
    const kinds=Object.fromEntries(nearbyTypes.map(([label,tags])=>{
      const found=inventory.filter(p=>p.types.some(tag=>tags.some(k=>k===tag)))
        .map(p=>({name:p.name.slice(0,40),m:Math.round(distanceMeters(center[0],center[1],p.lat,p.lon))})).sort((a,b)=>a.m-b.m)
      return [tags[0],{count:found.length,nearest:found.slice(0,3)}]
    }))
    const routeFacts=routes.map(({label,meters})=>'до '+label+' — '+meters+' м').join(', ')
    const lang=env.UI_LANG||'en'
    const ai = await deepReportIn(env, lang, writeIn(env)+AI_SYSTEM_RULES+
      '\nWrite the section "What to check before you commit" for a person going to a viewing, with this heading in the output language. '+
      'Link local features to everyday situations and give exactly two concrete tips in plain words. Use only the facts below. '+
      'Do not describe the method, the sample size, visitors or what happens in the yard. Do not repeat the review topics. '+
      'Do not list all distances, do not call any place the nearest of all, do not convert metres into minutes and do not write a checklist. '+
      'Many parking lots or car services nearby do not show that parking is hard. A small number of places in a category is not a shortage when the nearest one is close. '+
      'No first person, no disclaimers, no introduction to the tips. A mention in reviews does not prove a problem. Do not name people.\n'+
      'Straight-line distances: '+routeFacts+'\n'+summary+
      '\nPlaces by category: '+JSON.stringify(namedCategories(categoriesAll,lang))+
      '\nThe data labels may be Russian. Write everything, including the heading, in '+langNames[lang]+'.')
    aiCode=ai.code
    stage="запись расхода DeepSeek в D1"
    // Keep billed usage even if the subsequent report storage fails.
    await env.LEDGER.prepare("UPDATE orders SET tokens_in=?, tokens_out=? WHERE digest=?")
      .bind(ai.input,ai.output,ticket.key).run()
    const warning=res.partial?'**Неполная выборка.** Сбор не завершился. Показаны только полученные места в выбранном радиусе.\n\n':''
    const found=await house
    const inHouse=new Set<string>()
    if(found?.building) {
      for(const p of found.places) inHouse.add(p.name)
      for(const p of places) if(p.status!=='CLOSED_PERMANENTLY' && insideBuilding(found.building,p.lat,p.lon)) inHouse.add(p.name)
      inHouse.delete('')
    }
    const houseSection=inHouse.size?'## Заведения в самом доме\n'+[...inHouse].slice(0,40).map(name=>'- '+name).join('\n')+'\n\n':''
    const rated=ratedPlaces(classified,center[0],center[1])
    const facts=collectFacts(inventory,center[0],center[1],{mapKnown:extra.length>0,inHouse:inHouse.size,reviews:summary,
      radius:area.kind==='circle'?Math.round(area.radius):0})
    if(!facts.radius) facts.mapKnown=false
    const report = tidy(warning + briefSection(facts) + houseSection + overview + summary + ratingSection + sunParagraph(bbox).replace('**Солнце.** ','## Солнце\n') + daySection(facts) + await nearby + (ai.text || viewing) + '\n\n' + viewingChecklist(facts) +
      (rated?'\n\n## Лучшие места рядом по отзывам\n'+rated:''))
    const created=Date.now(), name=cleanName(body.name)
    const payload = {
      created, name, selected:categories, area:{bbox:body.bbox,circle:area.kind==='circle'?{lat:area.lat,lon:area.lon,radius:area.radius}:null},
      expires:Date.now()+CHAT_SECONDS*1000, questions_left:CHAT_LIMIT, report, plan:ticket.plan, capacity:ticket.capacity, run_id:runId, status:'SUCCEEDED', from_cache:res.cached, data,
      infrastructure:toOrganizations(extra),scores,categories:categoriesAll,
      ratingsByCategory,chatFacts:{places:inventory.length,kinds,categories:namedCategories(categoriesAll,lang),routes,ratingsByCategory,reviews:summary},
      partial:!!res.partial, summary, review_count, source:'apify',
      freshness:buildFreshness({asOf:res.asOf,source:'apify',cached:res.cached,ttlMin:15,changes:0})
    }
    stage='сохранение отчёта в KV'
    await env.PORTRAIT_KV.put('run:'+status.user_id+':'+runId,JSON.stringify(payload),{expirationTtl:REPORT_SECONDS,
      metadata:{at:created,name,radius:area.kind==='circle'?area.radius:0,score:Number(scores.overall)||0,places:data.length,plan:ticket.plan} satisfies ReportCard})
    stage="запись готового отчёта в D1"
    await env.LEDGER.prepare("UPDATE orders SET status='done',cached=?,places=?,reviews=?,actor_usd=?,ai=? WHERE digest=?")
      .bind(+res.cached,places.length,review_count,res.cached?0:res.usageTotalUsd??null,ai.model,ticket.key).run()
    await recordReport(env.LEDGER,runId,res.incompleteReason||'',aiCode)
    await countLang(env,'report',env.UI_LANG||'en')
    if(!res.partial && !res.cached) await saveSample(env,area,places,res.asOf).catch(()=>console.warn('Optional venue cache unavailable'))
    return json(payload)
  } catch (error) {
    const reason=diagnostic || (error instanceof ApifyFailure ? error.message :
      'Этап «'+stage+'». '+(error instanceof SyntaxError?'Получен некорректный ответ.':
        error instanceof Error && ['AbortError','TimeoutError'].includes(error.name)?'Истекло время ожидания.':
        error instanceof TypeError && stage==='сбор данных Apify'?'Не удалось соединиться с Apify.':'Этап не завершён. Подробности в журнале Worker.'))
    const failed=await env.LEDGER.prepare("UPDATE orders SET status='failed',actor_usd=?,ai=NULL WHERE digest=? AND status='running' AND ai IS ?").bind(charged,ticket.key,locked?'building':active?.stage??null).run()
    if(failed.meta.changes) await recordReport(env.LEDGER,ticket.run,reason,aiCode)
    console.warn('Report failed',ticket.run,reason)
    const problem=stage==='проверка мест в радиусе'?'В выбранном радиусе не получено подходящих мест.':'Не удалось завершить этап «'+stage+'».'
    return fail(502,problem+(test?' Проверьте запуск в админке.':' Обратитесь в поддержку.')+' Автоматического перезапуска не было.')
  }
}

async function handleScrapeStatus(env: Env, req: Request, runId: string): Promise<Response> {
  const status = await planStatus(env,req)
  if (!env.SUPABASE_SERVICE_KEY || !status.user_id) return fail(403,'PRO')
  const raw = await env.PORTRAIT_KV.get('run:'+status.user_id+':'+runId)
  if (!raw) return json({ status: 'FAILED', detail: 'Срок хранения отчёта истёк или результат ещё недоступен.' }, { status: 404 })
  const usage=await env.LEDGER?.prepare('SELECT questions FROM orders WHERE run=?').bind(runId).first<{questions:number}>()
  return json({...JSON.parse(raw),questions_left:Math.max(0,CHAT_LIMIT-(usage?.questions??CHAT_LIMIT))}, {headers:{'cache-control':'no-store'}})
}

async function handleChat(env: Env, req: Request): Promise<Response> {
  const body = await req.json().catch(()=>null) as {run_id?:string,question?:string,message?:string}|null
  if(typeof body?.run_id!=='string' || !/^[a-f0-9-]{36}$/.test(body.run_id))
    return fail(402,'Чат доступен после платного разбора.')
  const question=body?.question ?? body?.message
  const lang=questionLang(typeof question==='string'?question.slice(0,300):'',env.UI_LANG||'en')
  const respond=(answer:string)=>json({answer,response:answer,lang})
  if(!await rateLimit(env,req,'chat',120,3600)) return respond('Лимит вопросов исчерпан. Попробуйте позже.')
  const intent=typeof question==='string' && topicFor(question.trim())
  const account=await planStatus(env,req)
  if(!intent) {
    // Only owners of a report count, so that strangers cannot fill the statistics.
    if(typeof question==='string' && account.user_id && await env.PORTRAIT_KV.get('run:'+account.user_id+':'+body.run_id))
      await logQuestion(env,question,lang,'')
    return respond('Обсуждаю только выбранный район. Спросите про шум, транспорт, магазины, парки, школы или просмотр квартиры.')
  }
  const reply=await followUp(env,body.run_id,account.user_id,intent.topic,await canTestReports(env,req,account.user_id),lang)
  if(!reply) return respond('Проверьте доступ к отчёту. На один разбор доступны 10 вопросов в течение 24 часов.')
  await logQuestion(env,question!,lang,intent.row)
  return json({lang,answer:reply.text,response:reply.text,row:reply.ok || intent.row==='Жители'?intent.row:null,questions_left:reply.left})
}

async function handleReport(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    org_text?: string
    scores?: Record<string, number | string>
    scraped_data?: Record<string, unknown>[]
    city?: string
    changes?: SnapshotDiff
    categories?: Record<string, number>
    bbox?: string
    circle?: string
  }
  const scores = body.scores || {}
  let prompt = `${writeIn(env)}${AI_SYSTEM_RULES}\nТы опытный городской эксперт. Пишешь живо, с конкретикой, без воды.\n\n`
  prompt += `=== РАЙОН ===\nГород/место: ${body.city || 'не определено'}\n`
  prompt += `Индекс: ${scores.overall ?? '?'}/100\nПлощадь: ${scores.area_km2 ?? '?'} км², мест: ${scores.total_places ?? '?'}\n`
  prompt += `Метрики: Еда ${scores.food ?? '?'}, Здоровье ${scores.health ?? '?'}, Шопинг ${scores.shopping ?? '?'}, Спорт ${scores.sport ?? '?'}, Образование ${scores.education ?? '?'}, Досуг ${scores.entertainment ?? '?'}, Разнообразие ${scores.diversity ?? '?'}\n`
  if (scores.closed_permanently) prompt += `Закрыто навсегда: ${scores.closed_permanently}\n`
  if (body.changes?.available) prompt += `Изменения: ${body.changes.headline}\n`

  const scraped = Array.isArray(body.scraped_data) ? body.scraped_data.filter(Boolean).slice(0,500) : []
  const reviews = reviewReport(scraped as {reviewStats?:ReturnType<typeof countTopics>}[])
  const bbox = parseBbox(body.bbox)
  const circle=typeof body.circle==='string'?parseArea({shape:'circle',circle:body.circle}):null
  const nearby = bbox ? nearbyReport(env,bbox,circle??undefined) : Promise.resolve('')
  if (scraped.length) {
    prompt += `\n=== ЗАВЕДЕНИЯ ===\n`
    for (const item of scraped.slice(0, 25)) {
      const line = [
        `- ${String(item.name || '').slice(0, 60)}`,
        item.category ? `[${String(item.category).slice(0, 30)}]` : '',
        item.rating ? `★${item.rating}` : '',
        item.reviews_count ? `(${item.reviews_count} отзывов)` : '',
        item.status === 'CLOSED_PERMANENTLY' ? 'ЗАКРЫТО НАВСЕГДА' : '',
      ]
        .filter(Boolean)
        .join(' ')
      if (line.trim() !== '-') prompt += line + '\n'
    }
  } else if (body.org_text) {
    prompt += `\n=== ОРГАНИЗАЦИИ ===\n${String(body.org_text).slice(0, 1800)}\n`
  }

  prompt += `\nНе выдумывай отзывы, имена людей и названия районов. Напиши КРАТКО (3-4 предложения на раздел):\n## Характер квартала\n## Что есть рядом\n## Что проверить перед арендой\nПропускай разделы без фактов. Не делай выводов по отсутствующим рейтингам.\n`

  const { text, ok } = env.DEEPSEEK_API_KEY || env.PUBLIC_AI !== 'true' ? {text:'',ok:false} : await askAI(env, prompt, { maxTokens: 1400 })
  const context = reviews + (bbox ? sunParagraph(bbox) : '') + await nearby
  if (ok) return json({ report: tidy(context + text), model: 'workers-ai' })
  const fallback = reportFallbackMarkdown(
    String(body.city || 'Район'),
    {
      overall: Number(scores.overall || 0),
      density: Number(scores.density || 0),
      food: Number(scores.food || 0),
      health: Number(scores.health || 0),
      beauty: Number(scores.beauty || 0),
      sport: Number(scores.sport || 0),
      education: Number(scores.education || 0),
      shopping: Number(scores.shopping || 0),
      entertainment: Number(scores.entertainment || 0),
      diversity: Number(scores.diversity || 0),
      area_km2: Number(scores.area_km2 || bboxAreaKm2(bbox || { south: 0, west: 0, north: 0, east: 0 })),
      total_places: Number(scores.total_places || scraped.length || 0),
      avg_rating: Number(scores.avg_rating || 0),
      poi_density: Number(scores.poi_density || 0),
      open_now: Number(scores.open_now || 0),
      closed_permanently: Number(scores.closed_permanently || 0),
      closed_temporarily: Number(scores.closed_temporarily || 0),
      unknown_status: Number(scores.unknown_status || 0),
    },
    body.categories || {},
    scraped as unknown as NormalizedPlace[],
    body.changes || { available: false } as SnapshotDiff,
  )
  return json({ report: tidy(context + fallback), model: 'template', note: 'AI недоступен — отчёт собран по данным анализа' })
}

async function handleDigest(env: Env, url: URL): Promise<Response> {
  const days = Math.min(Math.max(Number(url.searchParams.get('days') || '7'), 1), 90)
  const items: unknown[] = []
  let cursor: string | undefined
  do {
    const page = await env.PORTRAIT_KV.list({ prefix: 'watch:', limit: 100, cursor })
    for (const k of page.keys) {
      const listKey = `digest:${k.name.slice('watch:'.length)}`
      const raw = await env.PORTRAIT_KV.get(listKey)
      if (!raw) continue
      try {
        const parsed = JSON.parse(raw) as { history?: { as_of: number }[] }
        const since = Date.now() - days * 86400000
        if ((parsed.history || []).some((h) => h.as_of >= since)) items.push(parsed)
      } catch {
        /* ignore */
      }
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return json({ days, zones: items.length, items })
}

async function handleWatchlist(env: Env): Promise<Response> {
  try {
    const watched = await listWatched(env)
    const enriched = await Promise.all(
      watched.map(async (w) => {
        const snap = await readSnapshot(env, w.key)
        return { ...w, snapshot_as_of: snap?.as_of || null, places: snap?.place_count || 0 }
      }),
    )
    return json({ zones: enriched.sort((a, b) => (b.last_seen || 0) - (a.last_seen || 0)) })
  } catch (e) {
    return json({ zones: [], error: String((e as Error)?.message || e) })
  }
}

export async function handleApi(
  req: Request,
  bindings: Env,
  ctx: WorkerContext,
): Promise<Response> {
  const env: Env = { ...bindings, UI_LANG: requestLang(req) }
  const url = new URL(req.url)
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const method = req.method.toUpperCase()

  if (method === 'OPTIONS') return new Response(null, { status: 204 })

  // --- health ---
  if (path === '/api/health') {
    // Check both migrations with a read-only query. Never return records or SQL errors.
    let schema = false
    if (env.LEDGER) {
      try {
        schema = !!(await env.LEDGER.prepare(
          'SELECT 1 AS ok FROM limits_config WHERE id=1 AND ' +
          '(SELECT questions FROM orders LIMIT 0) IS NULL AND (SELECT previews FROM traffic LIMIT 0) IS NULL'
        ).first())
      } catch { /* missing migration or unavailable D1 */ }
    }
    const checks: Record<string, boolean> = {
      d1: Boolean(env.LEDGER),
      d1_schema: schema,
      deepseek: Boolean(env.DEEPSEEK_API_KEY),
      assets: Boolean(env.ASSETS),
      kv: Boolean(env.PORTRAIT_KV),
      apify: apifyConfigured(env),
      supabase_service_key: Boolean(env.SUPABASE_SERVICE_KEY),
      ai: Boolean(env.AI),
    }
    const problems: string[] = []
    if (!checks.d1) problems.push('Подключите базу D1 под именем LEDGER')
    else if (!schema) problems.push('Проверьте доступность D1 и обе миграции LEDGER')
    if (!checks.deepseek) problems.push('DEEPSEEK_API_KEY не задан')
    if (!checks.assets) problems.push('ASSETS не привязан: в дашборде, скорее всего, остался Hello world — задеплойте из папки проекта (npm run cf:deploy)')
    if (!checks.kv) problems.push('PORTRAIT_KV не привязан: вставьте id namespace в wrangler.toml')
    if (!checks.apify) problems.push('APIFY_TOKEN не задан: данные будут без рейтингов и статусов')
    if (!checks.supabase_service_key) problems.push('SUPABASE_SERVICE_KEY не задан: вход и VIP/PRO недоступны')
    if (!checks.ai) problems.push('Workers AI не привязан: чат и отчёт будут в шаблонном режиме')
    return json({
      status: problems.length ? 'degraded' : 'healthy',
      engine: 'cloudflare-workers',
      version: env.APP_VERSION,
      worker_name: 'portrait',
      checks,
      problems,
      apify_configured: checks.apify,
      apify_policy: apifyPolicy(env),
      apify_actor: env.APIFY_ACTOR_ID || 'nwua9Gu5YrADL7ZDj',
      google_places_configured: placesConfigured(env),
      ai_configured: checks.ai,
      kv: checks.kv,
      snapshot_policy_days: Number(env.SNAPSHOT_TTL_DAYS || '30'),
      // Готовые ссылки для проверки из адресной строки (без терминала)
      links: {
        diag: `${url.origin}/diag`,
        ready: `${url.origin}/ready`,
        ui: `${url.origin}/`,
      },
      time: new Date().toISOString(),
    })
  }

  // --- область: разбор формы и проверка, что это город, а не вода ---
  /* Вызывается сразу после того, как человек нарисовал круг или рамку.
     Отвечает на два вопроса: в каком городе выделение и не попал ли он
     в реку. Пока не нарисовано, возвращает ok:false без ошибки, чтобы
     интерфейс мог просто ничего не показывать. */
  if (path === '/api/area/shape') {
    const shape = parseArea({
      bbox: url.searchParams.get('bbox'),
      circle: url.searchParams.get('circle'),
      shape: url.searchParams.get('shape'),
    })
    if (!shape) return fail(400, 'Область не разобрана: нужен bbox или circle=lat,lon,radius')
    const bbox = shapeBBox(shape)
    const verdict = await verifyArea(
      env,
      bbox,
      null,
      shape.kind === 'circle' ? { circle: { lat: shape.lat, lon: shape.lon, radius: shape.radius } } : {},
    )
    const areaKm2 = Math.round(shapeAreaKm2(shape, bboxAreaKm2) * 1000) / 1000
    return json({
      shape: shape.kind,
      bbox: bboxToString(bbox),
      circle: shape.kind === 'circle' ? { lat: shape.lat, lon: shape.lon, radius: shape.radius } : null,
      area_km2: areaKm2,
      diameter_km: shape.kind === 'circle' ? Math.round((shape.radius * 2) / 100) / 10 : null,
      place: verdict.place_name,
      land: verdict.land,
      ok: verdict.ok,
      kind: verdict.kind,
      message: verdict.message,
      snapshot: !!(await readSnapshot(env, snapshotKey(bbox),bbox)),
    })
  }

  if (path === '/api/areas' && method === 'GET') {
    const lat=Number(url.searchParams.get('lat')||NaN),lon=Number(url.searchParams.get('lon')||NaN)
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85||Math.abs(lon)>180)
      return fail(400,'Проверьте координаты')
    if(!await rateLimit(env,req,'outlines',60,3600)) return fail(429,'Слишком много запросов')
    return json({items:await nearbyAreas(env,lat,lon)})
  }

  // --- заведения внутри дома ---
  if (path === '/api/building' && method === 'GET') {
    const lat=Number(url.searchParams.get('lat')||NaN),lon=Number(url.searchParams.get('lon')||NaN)
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85||Math.abs(lon)>180) return fail(400,'Проверьте координаты')
    if(!await rateLimit(env,req,'building',60,3600)) return fail(429,'Слишком много запросов')
    const report=await buildingAt(env,lat,lon,(url.searchParams.get('house')||'').slice(0,20))
    return report?json(report):fail(503,'Карта домов временно недоступна.')
  }
  if (path === '/api/support' && method === 'POST')
    return supportRequest(env,req,id=>rateLimit(env,req,'support:'+id,5,86400))

  // --- кварталы внутри области ---
  if (path === '/api/districts') {
    const shape = parseArea({
      bbox: url.searchParams.get('bbox'),
      circle: url.searchParams.get('circle'),
      shape: url.searchParams.get('shape'),
    })
    if (!shape) return fail(400, 'Область не разобрана: нужен bbox=south,west,north,east или circle=lat,lon,radius')
    try {
      const report = await buildDistrictReport(env, shape)
      return json(report)
    } catch (e) {
      return fail(500, `Кварталы не посчитались: ${String((e as Error)?.message || e)}`)
    }
  }

  // --- geocoding ---
  if (path === '/api/search' || path === '/api/geocode/search') {
    const q = (url.searchParams.get('q') || '').trim()
    if (q.length < 3 || q.length > 160) return json({ results: [] })
    if (!await rateLimit(env,req,"search",90,60)) return fail(429,"Подождите минуту")
    const res = await geocodeSearch(env, q, url)
    return json(res)
  }
  if (path === '/api/geocode/resolve') {
    const lat = Number(url.searchParams.get('lat'))
    const lon = Number(url.searchParams.get('lon'))
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fail(400, 'lat/lon required')
    const place = await reversePlace(env, lat, lon)
    return json({ place, area: place?.name || '' })
  }
  if (path === '/api/geocode/verify') {
    const bbox = parseBbox(url.searchParams.get('bbox'))
    if (!bbox) return fail(400, 'bbox required')
    return json(await verifyArea(env, bbox, null))
  }

  // --- analysis ---
  if (path === '/api/analyze' && method === 'POST') {
    const response=await handleAnalyze(env, req, url)
    if(response.ok) await Promise.all([metric(env,'previews'),countLang(env,'preview',env.UI_LANG!)])
    return response
  }
  if (path === '/api/scrape/start' && method === 'POST') {
    const response=await handleScrapeStart(env,req)
    if(response.status>=400 && response.status<500) await metric(env,'blocked')
    return response
  }
  if (path.startsWith('/api/scrape/status/')) return handleScrapeStatus(env, req, path.split('/').pop() || '')

  // --- finished paid reports of the account ---
  if (path === '/api/reports' && (method === 'GET' || method === 'POST')) {
    if (!(await rateLimit(env, req, 'reports', 120, 3600))) return fail(429, 'Слишком много запросов, подождите минуту')
    const user = (await planStatus(env, req)).user_id
    return method === 'GET' ? listReports(env, user) : deleteReport(env, req, user)
  }

  // --- report by link ---
  if (path === '/api/share' && method === 'POST') {
    if (!(await rateLimit(env, req, 'share', 30, 3600))) return fail(429, 'Слишком много запросов, подождите минуту')
    return shareReport(env, req, (await planStatus(env, req)).user_id)
  }
  if (path.startsWith('/api/share/') && method === 'GET') return openShared(env, path.split('/').pop() || '')

  // --- AI ---
  if (path === '/api/chat' && method === 'POST') return handleChat(env, req)
  if (path === '/api/report' && method === 'POST') {
    const response=await handleReport(env, req)
    if(response.ok) await metric(env,'reports')
    return response
  }

  if (path === '/api/visit' && method === 'POST') return visit(env,req)

  // --- auth / plans ---
  if (path === '/api/buyer' && method === 'POST') {
    const user = (await planStatus(env, req)).user_id
    if (user) {
      ctx.waitUntil(warmOffers(env))
      await settleOpen(env, user, ctx)
    }
    return buyerReference(env, user)
  }
  if (path === '/api/checkout' && method === 'POST') {
    const [allowed, account] = await Promise.all([rateLimit(env, req, 'checkout', 15, 3600), planStatus(env, req)])
    if (!allowed) return fail(429, 'Слишком много запросов')
    return checkout(env, req, account.user_id, ctx)
  }
  if (path === '/api/checkout/status' && method === 'POST') {
    if (!(await rateLimit(env, req, 'checkout-status', 120, 3600))) return fail(429, 'Слишком много запросов')
    return checkoutStatus(env, req, (await planStatus(env, req)).user_id, ctx)
  }
  if (path === '/api/lava/webhook' && method === 'POST') return lavaWebhook(env, req, ctx)
  if (path === '/api/auth/status') return handleStatus(env, req)
  if (path === '/api/auth/session' && method === 'POST') return handleSession(env, req)
  if (path === '/api/auth/trial' && method === 'POST') return handleTrial(env, req)

  // --- вход через Telegram и Mail.ru ---
  /* Адреса возврата от провайдеров должны существовать, поэтому они отдаются
     здесь, а не уходят в статику: у SPA-фолбэка они вернули бы index.html. */
  if (path === '/api/auth/config') return signinConfig(env, url.origin)
  if (path === '/api/auth/me') return signinMe(env, req)
  if (path === '/api/auth/logout') {
    return new Response(null, {
      status: 204,
      headers: { 'set-cookie': clearSessionCookie(), 'cache-control': 'no-store' },
    })
  }
  if (path === '/api/auth/mailru/start') return startOAuth(env, 'mailru', url.origin)
  if (path === '/api/auth/mailru/callback') return oauthCallback(env, 'mailru', url)
  if (path === '/api/auth/telegram/callback') return telegramCallback(env, url, req)

  // --- watchlist / digest ---
  if (path === '/api/watchlist') return handleWatchlist(env)
  if (path === '/api/digest') return handleDigest(env, url)

  return fail(404, `Неизвестный маршрут: ${path}`)
}

/**
 * Ночное/недельное обновление наблюдаемых зон.
 * Пишет историю изменений в KV, чтобы дайджест «что нового на Бали» был
 * бесплатным (данные уже посчитаны), а не требовал живых запросов.
 */
export async function runCron(env: Env): Promise<{ zones: number; errors: number }> {
  const zones = await listWatched(env)
  let errors = 0
  let done = 0
  const entries: {
    key: string
    city: string
    headline: string
    opened: number
    closed: number
    new_places: number
    vanished: number
    as_of: number
  }[] = []

  for (const zone of zones.slice(0, 25)) {
    try {
      const prev = await readSnapshot(env, zone.key)
      const core = await analyzeCore(env, zone.bbox, DEFAULT_CATEGORIES, { refresh: true, warmOnly: true })
      const diff = diffSnapshots(prev, core.places)
      const snapshot: Snapshot = {
        version: 2,
        key: zone.key,
        bbox: zone.bbox,
        city: core.placeName || zone.city,
        source: core.source,
        as_of: Date.now(),
        place_count: core.places.length,
        places: core.places.map((p) => toSnapshotPlace(p, env.SNAPSHOT_STORE_NAMES !== 'false')),
        analysis: null,
      }
      await writeSnapshot(env, snapshot)

      const prevDigestRaw = await env.PORTRAIT_KV.get(`digest:${zone.key}`)
      const prevDigest = prevDigestRaw
        ? (JSON.parse(prevDigestRaw) as { history?: unknown[] })
        : { history: [] }
      const history = [
        {
          as_of: Date.now(),
          headline: diff.headline,
          opened: diff.opened,
          closed: diff.closed,
          new_places: diff.new_places,
          vanished: diff.vanished,
        },
        ...((prevDigest.history || []) as unknown[]),
      ].slice(0, 52)
      await env.PORTRAIT_KV.put(
        `digest:${zone.key}`,
        JSON.stringify({
          key: zone.key,
          city: core.placeName || zone.city,
          bbox: zone.bbox,
          history,
        }),
        { expirationTtl: 400 * 86400 },
      )
      entries.push({
        key: zone.key,
        city: core.placeName || zone.city,
        headline: diff.headline,
        opened: diff.opened,
        closed: diff.closed,
        new_places: diff.new_places,
        vanished: diff.vanished,
        as_of: Date.now(),
      })
      done++
    } catch (e) {
      errors++
      console.warn('cron zone failed', zone.key, String(e))
    }
  }

  if (entries.length && env.RESEND_API_KEY) {
    ctxFreeDigestEmail(env, entries)
  }
  return { zones: done, errors }
}

/** Опциональная рассылка дайджеста (Resend). Ошибки не ломают крон. */
function ctxFreeDigestEmail(env: Env, entries: unknown[]): void {
  const apiKey = env.RESEND_API_KEY
  if (!apiKey || !env.DIGEST_FROM || !env.DIGEST_TO) return
  const text = entries
    .map((e) => {
      const row = e as { city: string; headline: string }
      return `${row.city}: ${row.headline}`
    })
    .join('\n')
  void fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.DIGEST_FROM,
      to: [env.DIGEST_TO],
      subject: 'City Portrait: что изменилось в наблюдаемых зонах',
      text,
    }),
  }).catch(() => {})
}

export const apiCtxRun = (ctx: WorkerContext, p: Promise<unknown>) => ctx.waitUntil(p)
