/**
 * Apify — основной источник данных о заведениях.
 *
 * Логика:
 *  1. Проверяем наличие снапшота, который ещё «свежий» (см. analyzeCore).
 *  2. Запускаем выбранный актор (по умолчанию — Yandex Maps Scraper v4,
 *     тот же `fRSgBvgbsRB4o7t30`, что был в проекте) с координатами + span.
 *  3. Поллим `/actor-runs/:id` до SUCCEEDED (бюджет времени — ~50 c, чтобы
 *     уложиться в лимит воркера), затем забираем `/datasets/:id/items`.
 *  4. Нормализуем поля: у разных акторов они называются по-разному
 *     (categories/primaryCategory, reviewsCount/reviews/numReviews, ...).
 *  5. Пишем результат в KV (`apify:<hash>`), чтобы отдать повторно даже после
 *     завершения запроса, и чтобы дедуплицировать одновременные запуски.
 *
 * Почему Apify, а не Places API:
 *  - те же данные, что видит человек в Яндекс/Google картах (включая
 *    «закрыто навсегда», рейтинг, число отзывов, иногда часы);
 *  - не нужно вести биллинг Google и привязывать карту;
 *  - один и тот же воркер можно переключить на другой актор (р2/2GIS/Google)
 *    поменяв APIFY_ACTOR_ID в переменных.
 */

import type { Env } from './env'
import { type BBox, bboxAreaKm2 } from './geo'
import type { NormalizedPlace } from './places'

const DEFAULT_ACTOR = 'fRSgBvgbsRB4o7t30' // Yandex Maps Scraper v4 (как в исходном проекте)
const RUN_TTL_SEC = 900 // результат запуска живёт 15 минут
const MAX_WAIT_MS = 48_000
const POLL_MS = 2_500

/** Карта наших категорий в поисковые запросы актора. */
export const CATEGORY_QUERIES: Record<string, string[]> = {
  Еда: ['кафе', 'ресторан', 'кофейня'],
  Здоровье: ['аптека', 'клиника'],
  Шопинг: ['магазин', 'супермаркет'],
  Красота: ['салон красоты', 'массаж'],
  Спорт: ['фитнес', 'йога'],
  Образование: ['школа', 'детский сад'],
  Досуг: ['достопримечательность', 'музей'],
  Авто: ['автосервис', 'прокат'],
  Финансы: ['банк', 'банкомат'],
  Услуги: ['прачечная', 'почта'],
  Госучреждения: ['администрация'],
}

export function apifyConfigured(env: Env): boolean {
  return Boolean(env.APIFY_TOKEN)
}

function actorId(env: Env): string {
  return (env.APIFY_ACTOR_ID || DEFAULT_ACTOR).trim()
}

function syncWaitSec(env: Env): number {
  const n = Number(env.APIFY_SYNC_WAIT_SEC || '55')
  return Math.min(Math.max(Number.isFinite(n) ? n : 55, 10), 90)
}

function maxPlaces(env: Env): number {
  const n = Number(env.APIFY_MAX_PLACES || '120')
  return Math.min(Math.max(Number.isFinite(n) ? n : 120, 10), 500)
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

async function apifyFetch(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  const url = `https://api.apify.com/v2${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(env.APIFY_TOKEN || '')}`
  return fetch(url, {
    ...init,
    headers: { accept: 'application/json', ...(init.headers as Record<string, string> | undefined) },
    signal: AbortSignal.timeout(20_000),
  })
}

type ApifyRun = {
  id: string
  status: 'READY' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'ABORTED' | 'TIMED-OUT'
  defaultDatasetId?: string
  startedAt?: string
  finishedAt?: string
  stats?: { durationMillis?: number }
}

async function startRun(
  env: Env,
  bbox: BBox,
  categories: string[],
): Promise<{ run: ApifyRun; input: Record<string, unknown>; queries: string[] }> {
  const spanLat = Math.abs(bbox.north - bbox.south)
  const spanLon = Math.abs(bbox.east - bbox.west)
  const centerLat = (bbox.north + bbox.south) / 2
  const centerLon = (bbox.east + bbox.west) / 2

  const queries = [...new Set(categories.flatMap((c) => CATEGORY_QUERIES[c] || []))].slice(0, 4)
  if (!queries.length) throw new Error('Categories have no Apify queries')

  // Город намеренно не передаём: ищем строго по координатам и span.
  // Это важно для Бали — «Ubud» как текстовый запрос уводит актор в чужие точки.
  const input: Record<string, unknown> = {
    query: queries,
    coordinates: `${centerLon.toFixed(6)},${centerLat.toFixed(6)}`,
    viewportSpan: `${spanLon.toFixed(6)},${spanLat.toFixed(6)}`,
    maxResults: maxPlaces(env),
    language: 'ru',
    includeReviews: false,
    maxPhotos: 0,
    maxPosts: 0,
    enrichBusinessData: false,
  }

  const r = await apifyFetch(env, `/acts/${actorId(env)}/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!r.ok) {
    const text = await r.text().catch(() => '')
    throw new Error(`Apify start ${r.status}: ${text.slice(0, 300)}`)
  }
  const payload = (await r.json()) as { data?: ApifyRun }
  const run = payload.data
  if (!run?.id) throw new Error('Apify: no run id in response')
  return { run, input, queries }
}

async function unstick(env: Env, runId: string): Promise<void> {
  // Страховка: если вышли из строя по времени, даём абортиться,
  // чтобы не жечь кредиты за «висящие» запуски.
  try {
    await apifyFetch(env, `/actor-runs/${runId}/abort`, { method: 'POST' })
  } catch {
    /* ignore */
  }
}

async function waitRun(env: Env, initial: ApifyRun): Promise<ApifyRun> {
  let run = initial
  const deadline = Date.now() + MAX_WAIT_MS
  while (run.status === 'READY' || run.status === 'RUNNING') {
    if (Date.now() > deadline) {
      await unstick(env, run.id)
      throw new Error('Apify не успел за отведённое время (запуск отправлен, данные появятся в кеше позже)')
    }
    await new Promise((res) => setTimeout(res, POLL_MS))
    const r = await apifyFetch(env, `/actor-runs/${run.id}`)
    if (!r.ok) continue
    const payload = (await r.json()) as { data?: ApifyRun }
    if (payload.data) run = payload.data
  }
  return run
}

async function fetchItems(env: Env, datasetId: string): Promise<unknown[]> {
  const r = await apifyFetch(env, `/datasets/${datasetId}/items?clean=true&format=json&limit=1000`)
  if (!r.ok) throw new Error(`Apify dataset ${r.status}`)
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
  if (hours) return 'OPERATIONAL'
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

  const rating = num(pick(r, ['rating', 'score', 'avgRating', 'ratingValue', 'aggregateRating']))
  const reviews = num(pick(r, ['reviewsCount', 'reviews', 'numReviews', 'reviewCount', 'reviewCountAll']))

  return {
    id,
    name,
    lat: coords.lat,
    lon: coords.lon,
    category: primary,
    types: categories,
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
  places: NormalizedPlace[]
  run_id: string
  actor_id: string
  items_raw: number
  items_used: number
  duration_ms: number
  cached: boolean
  queries: string[]
  items_rejected: number
}

type CachedApify = { at: number; result: ApifyResult }

export async function fetchApifyPlaces(
  env: Env,
  bbox: BBox,
  categories: string[],
  opts: { refresh?: boolean } = {},
): Promise<ApifyResult> {
  const key = `apify:${runKey(bbox, categories)}`

  // Кеш на 20 минут экономит запуски, но кнопка «Обновить» обязана его обходить.
  if (!opts.refresh) {
    const cached = await env.PORTRAIT_KV.get(key).catch(() => null)
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as CachedApify
        if (Date.now() - parsed.at < 20 * 60_000) {
          return { ...parsed.result, cached: true }
        }
      } catch {
        /* ignore */
      }
    }
  }

  const started = Date.now()
  const { run, queries } = await startRun(env, bbox, categories)
  const done = await waitRun(env, run)

  if (done.status !== 'SUCCEEDED') {
    throw new Error(`Apify run ${done.status}${done.defaultDatasetId ? '' : ' (dataset нет)'}`)
  }
  if (!done.defaultDatasetId) throw new Error('Apify: dataset id missing after SUCCEEDED')

  const items = await fetchItems(env, done.defaultDatasetId)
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

  const result: ApifyResult = {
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

  await env.PORTRAIT_KV.put(key, JSON.stringify({ at: Date.now(), result }), {
    expirationTtl: RUN_TTL_SEC,
  }).catch(() => {})

  return result
}

/** Площадь и подсказка «на сколько запросов это тянет» — для логов и health. */
export function apifyBudget(env: Env, bbox: BBox) {
  const area = bboxAreaKm2(bbox)
  return {
    area_km2: Math.round(area * 1000) / 1000,
    max_places: maxPlaces(env),
    sync_wait_sec: syncWaitSec(env),
    actor_id: actorId(env),
  }
}

export { syncWaitSec }
