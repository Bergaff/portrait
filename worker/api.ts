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
import { bboxAreaKm2, bboxToString, geocodeSearch, parseBbox, reversePlace } from './geo'
import { verifyArea } from './geo-verify'
import { fetchOsmPlaces } from './osm'
import { collectPlaces, placesConfigured, type NormalizedPlace } from './places'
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
import { apifyConfigured, fetchApifyPlaces } from './apify'
import { buildDistrictReport } from './districts'
import { parseArea, pointInShape, shapeAreaKm2, shapeBBox } from './area'
import { clearSessionCookie, oauthCallback, signinConfig, signinMe, startOAuth, telegramCallback } from './signin'
import type { Provider } from './signin'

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
    return true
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
  placeName: string
  verify: Awaited<ReturnType<typeof verifyArea>>
  freshness: Freshness
}

async function analyzeCore(
  env: Env,
  bbox: NonNullable<ReturnType<typeof parseBbox>>,
  categories: string[],
  opts: { refresh?: boolean; radius?: number; maxRequests?: number; warmOnly?: boolean } = {},
): Promise<AnalyzeCore> {
  const key = snapshotKey(bbox)
  const prev = await readSnapshot(env, key)
  const ttlMin = Number(env.SNAPSHOT_TTL_DAYS || '30') * 24 * 60
  const fresh = prev && Date.now() - prev.as_of < FRESH_TTL_MIN * 60000 && !opts.refresh

  let places: NormalizedPlace[] = []
  let demo = false
  let source: 'apify' | 'google' | 'osm' = 'apify'
  let requests = 0
  let truncated = false
  let coverage = ''

  if (fresh && prev) {
    places = prev.places.map((p) => ({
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
    coverage = 'Данные из недавнего слепка (< 20 мин) — без нового запуска скрапера.'
    return {
      places,
      snapshot: prev,
      diff: diffSnapshots(prev, places),
      source,
      requests: 0,
      truncated: false,
      coverage,
      lat: (bbox.south + bbox.north) / 2,
      lon: (bbox.west + bbox.east) / 2,
      placeName: prev.city,
      verify: await verifyArea(env, bbox, places.length),
      freshness: buildFreshness({ asOf: prev.as_of, source, cached: true, ttlMin: FRESH_TTL_MIN, changes: 0 }),
    }
  }

  let apifyInfo: AnalyzeCore['apify'] = undefined
  let apifyError = ''

  // 1) Apify — основной путь: скрапер карт, те же данные, что видит человек
  if (apifyConfigured(env)) {
    try {
      const res = await fetchApifyPlaces(env, bbox, categories, { refresh: opts.refresh })
      places = res.places
      requests = 1
      source = 'apify'
      apifyInfo = {
        run_id: res.run_id,
        items_raw: res.items_raw,
        items_used: res.items_used,
        duration_ms: res.duration_ms,
        cached: res.cached,
      }
      const dup = res.items_rejected ? `, отброшено ${res.items_rejected} вне зоны/без координат` : ''
      coverage = res.cached
        ? `Apify (актор ${res.actor_id}), результат из кеша последних 20 минут. Мест: ${res.items_used}.`
        : `Apify (актор ${res.actor_id}), запуск ${res.run_id}: ${res.items_raw} строк → ${res.items_used} мест${dup}, ${Math.round(res.duration_ms / 1000)} с.`
    } catch (e) {
      apifyError = String((e as Error)?.message || e)
      console.warn('apify failed:', apifyError)
    }
  }

  // 2) Google Places — только если явно включён и Apify не дал данных
  if (!places.length && placesConfigured(env)) {
    try {
      const res = await collectPlaces(env, bbox, categories, {
        radius: opts.radius,
        maxRequests: opts.maxRequests,
      })
      places = res.places
      requests = res.requests
      truncated = res.truncated
      source = 'google'
      coverage = res.coverage_note
    } catch (e) {
      console.warn('places failed:', String(e))
    }
  }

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
    places = await fetchOsmPlaces(bbox)
    coverage = `OpenStreetMap (бесплатно). ${places.length} объектов; рейтинги и статусы недоступны — для них нужен ключ Google Places.`
  }

  const middle = { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 }
  const place = await reversePlace(env, middle.lat, middle.lon)
  const placeName = place?.name || prev?.city || (demo ? 'Убуд, Бали (демо)' : '')
  const snapKey = key
  const diff = diffSnapshots(prev, places)
  const verify = await verifyArea(env, bbox, places.length)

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

  if (apifyError && !places.length) {
    coverage = `Apify не ответил (${apifyError}). Показаны данные OpenStreetMap.`
  }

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

function toOrgText(places: NormalizedPlace[]): string {
  return places
    .slice(0, 200)
    .map((p) => {
      const bits = [`- ${p.name}: ${p.category || 'другое'}`]
      if (p.rating) bits.push(`★${p.rating}`)
      if (p.reviews_count) bits.push(`${p.reviews_count} отз.`)
      if (p.status === 'CLOSED_PERMANENTLY') bits.push('ЗАКРЫТО НАВСЕГДА')
      if (p.status === 'CLOSED_TEMPORARILY') bits.push('временно закрыто')
      return bits.join(' ')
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
    const kept = shape.kind === 'circle'
      ? core.places.filter((p) => pointInShape(shape, p.lat, p.lon))
      : core.places
    const scores = calculateScores(kept, bbox, core.source === 'google')
    const cats = categoriesForPlaces(kept)
    const alerts = buildAlerts(kept, core.diff)
    const gaps = findGaps(cats, scores)
    const brief = buildBrief(core.placeName, scores, cats, core.diff)
    if (shape.kind === 'circle' && kept.length !== core.places.length) {
      core.coverage = (core.coverage ? core.coverage + ' ' : '') +
        `Внутри круга ${kept.length} мест из ${core.places.length} найденных по рамке.`
    }

    return json({
      // ---- контракт старого фронта ----
      organizations: toOrganizations(kept),
      scores,
      categories: cats,
      org_text: toOrgText(kept),
      // ---- новые данные ----
      area: {
        name: core.placeName,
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
  } catch (e) {
    return fail(500, `Анализ не удался: ${String((e as Error)?.message || e)}`)
  }
}

async function handleScrapeStart(env: Env, req: Request): Promise<Response> {
  const status = await planStatus(env, req)
  const body = (await req.json().catch(() => ({}))) as {
    bbox?: string
    categories?: string[]
    max_results?: number
    enrich_data?: boolean
  }
  const bbox = parseBbox(body.bbox)
  if (!bbox) return fail(400, 'Bad bbox')

  // Совместимость: старый фронт не присылает токен. Когда начнём продавать —
  // поставьте PRO_REQUIRE_AUTH=true в wrangler.toml.
  const requireAuth = (env as Env & { PRO_REQUIRE_AUTH?: string }).PRO_REQUIRE_AUTH === 'true'
  if (requireAuth && !status.is_pro) return fail(402, 'PRO-анализ доступен после входа и активации тарифа')

  const categories = Array.isArray(body.categories) && body.categories.length ? body.categories : DEFAULT_CATEGORIES
  const runId = `cf_${hash(bboxToString(bbox) + categories.join(',') + Date.now())}`
  try {
    const core = await analyzeCore(env, bbox, categories, { refresh: true, radius: 1200, maxRequests: 12 })
    const scores = calculateScores(core.places, bbox, core.source === 'google')
    const cats = categoriesForPlaces(core.places)
    const payload = {
      run_id: runId,
      status: 'SUCCEEDED',
      detected_city: core.placeName,
      from_cache: false,
      counts: { total: core.places.length, categories: cats },
      data: toOrganizations(core.places),
      scores,
      freshness: core.freshness,
      changes: core.diff,
      source: core.source,
    }
    // Старый фронт поллит статус отдельным запросом — отдаём результат из KV
    await env.PORTRAIT_KV.put(`run:${runId}`, JSON.stringify(payload), { expirationTtl: 3600 }).catch(() => {})
    return json({ run_id: runId, status: 'SUCCEEDED', detected_city: core.placeName, from_cache: false })
  } catch (e) {
    return fail(500, `Парсинг не удался: ${String((e as Error)?.message || e)}`)
  }
}

async function handleScrapeStatus(env: Env, runId: string): Promise<Response> {
  const raw = await env.PORTRAIT_KV.get(`run:${runId}`).catch(() => null)
  if (!raw) return json({ status: 'FAILED', detail: 'run not found or expired' }, { status: 404 })
  return new Response(raw, { headers: { 'content-type': 'application/json; charset=utf-8' } })
}

async function handleChat(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    question?: string
    message?: string
    org_text?: string
    scores?: Record<string, unknown>
    history?: { role: string; content: string }[]
    context_data?: Record<string, unknown>
    city?: string
  }
  const question = String(body.question || body.message || '').slice(0, 600).trim()
  if (!question) return json({ answer: 'Задайте вопрос.', response: 'Задайте вопрос.' })

  if (!(await rateLimit(env, req, 'chat', 60, 3600))) {
    const m = 'Слишком много вопросов подряд. Подождите минуту.'
    return json({ answer: m, response: m }, { status: 429 })
  }

  const history = (body.history || []).slice(-6)
  const historyText = history
    .map((m) => `${m.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${String(m.content || '').slice(0, 500)}`)
    .join('\n')

  let prompt = `${AI_SYSTEM_RULES}\n\n`
  if (body.city) prompt += `Город/место: ${body.city}\n`
  if (body.scores) prompt += `Оценка района: ${JSON.stringify(body.scores).slice(0, 800)}\n`
  if (body.context_data) prompt += `Контекст: ${JSON.stringify(body.context_data).slice(0, 600)}\n`
  if (body.org_text) prompt += `Организации:\n${String(body.org_text).slice(0, 2500)}\n`
  if (historyText) prompt += `История:\n${historyText}\n`
  prompt += `Вопрос: ${question}\nОтвет (до 180 слов, 3-6 предложений или короткий список):`

  const { text, ok } = await askAI(env, prompt, { maxTokens: 700 })
  if (ok) return json({ answer: text, response: text, model: 'workers-ai' })

  const answer =
    'AI сейчас недоступен (лимит или ключ не задан). Данные анализа при этом актуальны — ' +
    'смотрите метрики, «что изменилось» и идеи для бизнеса в отчёте.'
  return json({ answer, response: answer, model: 'none' })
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
  }
  const scores = body.scores || {}
  let prompt = `${AI_SYSTEM_RULES}\nТы опытный городской эксперт. Пишешь живо, с конкретикой, без воды. На русском.\n\n`
  prompt += `=== РАЙОН ===\nГород/место: ${body.city || 'не определено'}\n`
  prompt += `Индекс: ${scores.overall ?? '?'}/100\nПлощадь: ${scores.area_km2 ?? '?'} км², мест: ${scores.total_places ?? '?'}\n`
  prompt += `Метрики: Еда ${scores.food ?? '?'}, Здоровье ${scores.health ?? '?'}, Шопинг ${scores.shopping ?? '?'}, Спорт ${scores.sport ?? '?'}, Образование ${scores.education ?? '?'}, Досуг ${scores.entertainment ?? '?'}, Разнообразие ${scores.diversity ?? '?'}\n`
  if (scores.closed_permanently) prompt += `Закрыто навсегда: ${scores.closed_permanently}\n`
  if (body.changes?.available) prompt += `Изменения: ${body.changes.headline}\n`

  const scraped = body.scraped_data || []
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

  prompt += `\nНапиши КРАТКО (3-4 предложения на раздел):\n## Характер квартала\n## Куда стоит сходить\n## Куда лучше не ходить\n## Плюсы\n## Минусы\n## О чём говорят жители\n## Идеи для бизнеса\n## Что изменилось\n`

  const { text, ok } = await askAI(env, prompt, { maxTokens: 1400 })
  if (ok) return json({ report: text, model: 'workers-ai' })

  const bbox = parseBbox(body.bbox)
  const fallback = reportFallbackMarkdown(
    String(body.city || 'Район'),
    {
      overall: Number(scores.overall || 0),
      density: Number(scores.density || 0),
      food: Number(scores.food || 0),
      health: Number(scores.health || 0),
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
  return json({ report: fallback, model: 'template', note: 'AI недоступен — отчёт собран по данным анализа' })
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
  env: Env,
  ctx: WorkerContext,
): Promise<Response> {
  const url = new URL(req.url)
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const method = req.method.toUpperCase()

  if (method === 'OPTIONS') return new Response(null, { status: 204 })

  // --- health ---
  if (path === '/api/health') {
    const checks: Record<string, boolean> = {
      assets: Boolean(env.ASSETS),
      kv: Boolean(env.PORTRAIT_KV),
      apify: apifyConfigured(env),
      supabase_service_key: Boolean(env.SUPABASE_SERVICE_KEY),
      ai: Boolean(env.AI),
    }
    const problems: string[] = []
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
      apify_actor: env.APIFY_ACTOR_ID || 'fRSgBvgbsRB4o7t30',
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
      snapshot: !!(await readSnapshot(env, snapshotKey(bbox))),
    })
  }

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
    if (q.length < 2) return json({ results: [] })
    const res = await geocodeSearch(env, q)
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
  if (path === '/api/analyze' && method === 'POST') return handleAnalyze(env, req, url)
  if (path === '/api/scrape/start' && method === 'POST') return handleScrapeStart(env, req)
  if (path.startsWith('/api/scrape/status/')) return handleScrapeStatus(env, path.split('/').pop() || '')

  // --- AI ---
  if (path === '/api/chat' && method === 'POST') return handleChat(env, req)
  if (path === '/api/report' && method === 'POST') return handleReport(env, req)

  // --- auth / plans ---
  if (path === '/api/auth/status') return handleStatus(env, req)
  if (path === '/api/auth/session' && method === 'POST') return handleSession(env, req)
  if (path === '/api/auth/trial' && method === 'POST') return handleTrial(env, req)

  // --- вход через Telegram, Яндекс и Mail.ru ---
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
  if (path === '/api/auth/yandex/start') return startOAuth(env, 'yandex', url.origin)
  if (path === '/api/auth/mailru/start') return startOAuth(env, 'mailru', url.origin)
  if (path === '/api/auth/yandex/callback') return oauthCallback(env, 'yandex', url)
  if (path === '/api/auth/mailru/callback') return oauthCallback(env, 'mailru', url)
  if (path === '/api/auth/telegram/callback') return telegramCallback(env, url)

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
  if (!apiKey) return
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
      from: 'Atlas <digest@portrait.dev>',
      to: ['tech@tim2030.by'],
      subject: 'Atlas: что изменилось в наблюдаемых зонах',
      text,
    }),
  }).catch(() => {})
}

export const apiCtxRun = (ctx: WorkerContext, p: Promise<unknown>) => ctx.waitUntil(p)
