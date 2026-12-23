/**
 * Снапшоты местности и «дифф» между ними.
 *
 * Идея: рынок Бали меняется постоянно, поэтому вместо попытки «знать всё
 * в реальном времени» мы сохраняем слепок района (place_id + статус + часы)
 * и при следующем заходе показываем, что реально изменилось:
 *   «с прошлого визита 3 дня назад: +2 открылись, −1 закрылся, 4 новых места».
 *
 * Политика кеширования Google: place_id можно хранить бессрочно, остальные
 * данные — не дольше 30 дней. SNAPSHOT_TTL_DAYS по умолчанию 30, а старые
 * снапшоты автоматически «ослепляются» (остаются только id и статус).
 */

import type { Env } from './env'
import type { NormalizedPlace } from './places'
import type { BBox } from './geo'
import { isPlace } from './osm'

export type SnapshotPlace = {
  id: string
  name?: string
  category: string
  /** Типы нужны, чтобы «быстрый» ответ из кеша считал те же категории */
  types?: string[]
  open_now?: boolean | null
  lat: number
  lon: number
  rating: number
  reviews: number
  status: string
}

export type Snapshot = {
  version: 2
  key: string
  bbox: BBox
  city: string
  /** Кто дал данные: apify | google | osm (для плашки свежести) */
  source?: string
  as_of: number
  place_count: number
  places: SnapshotPlace[]
  analysis: unknown
}

export type SnapshotDiff = {
  available: boolean
  baseline_as_of: string | null
  baseline_age_days: number | null
  opened: number
  closed: number
  new_places: number
  vanished: number
  reopened: number
  total_before: number
  total_after: number
  items: {
    type: 'opened' | 'closed' | 'new' | 'vanished' | 'reopened'
    name: string
    category: string
    rating?: number
  }[]
  headline: string
}

const GEO_PRECISION = 3 // ~110 м — один «квартал»

/**
 * Ключ зоны — только по координатам центра (~110 м).
 * Раньше в ключ входило название города, из-за чего «свежий снапшот»
 * не находился до первого геокодинга и анализ повторял запуск скрапера.
 * Название теперь живёт внутри снапшота.
 */
export function snapshotKey(bbox: BBox, _city = ''): string {
  const lat = ((bbox.south + bbox.north) / 2).toFixed(GEO_PRECISION)
  const lon = ((bbox.west + bbox.east) / 2).toFixed(GEO_PRECISION)
  return `${lat}_${lon}`
}

function kvKey(key: string) {
  return `snapshot:${key}`
}

export async function readSnapshot(env: Env, key: string, bbox?: BBox): Promise<Snapshot | null> {
  try {
    const raw = await env.PORTRAIT_KV.get(kvKey(key))
    if (!raw) return null
    const snap = JSON.parse(raw) as Snapshot
    if (!snap || snap.version !== 2) return null
    // Keys group nearby centers. An overview needs the exact location and radius.
    if (bbox && (!snap.bbox || (['north','south','west','east'] as const)
      .some(side=>Math.abs(snap.bbox[side]-bbox[side])>=0.000001))) return null
    return snap
  } catch {
    return null
  }
}

export function toSnapshotPlace(p: NormalizedPlace, storeNames: boolean): SnapshotPlace {
  const item: SnapshotPlace = {
    id: p.id,
    category: p.category,
    types: p.types,
    open_now: p.open_now,
    lat: p.lat,
    lon: p.lon,
    rating: p.rating,
    reviews: p.reviews_count,
    status: p.status,
  }
  if (storeNames) item.name = p.name
  return item
}

export async function writeSnapshot(
  env: Env,
  snap: Snapshot,
): Promise<void> {
  const ttlDays = Math.max(1, Number(env.SNAPSHOT_TTL_DAYS || '30'))
  const ttl = ttlDays * 86400
  try {
    await env.PORTRAIT_KV.put(kvKey(snap.key), JSON.stringify(snap), { expirationTtl: ttl })
    // Индекс наблюдаемых зон — для ночного обновления по крону
    await env.PORTRAIT_KV.put(
      `watch:${snap.key}`,
      JSON.stringify({
        key: snap.key,
        bbox: snap.bbox,
        city: snap.city,
        last_seen: snap.as_of,
        place_count: snap.place_count,
      }),
      { expirationTtl: 180 * 86400 },
    )
  } catch (e) {
    // KV может быть не настроен в dev — анализ не должен падать из-за этого
    console.warn('snapshot write failed', String(e))
  }
}

/** Сравниваем текущий набор мест с предыдущим слепком. */
export function diffSnapshots(prev: Snapshot | null, places: NormalizedPlace[]): SnapshotDiff {
  if (!prev) {
    return {
      available: false,
      baseline_as_of: null,
      baseline_age_days: null,
      opened: 0,
      closed: 0,
      new_places: 0,
      vanished: 0,
      reopened: 0,
      total_before: 0,
      total_after: places.length,
      items: [],
      headline: 'Первый слепок района — сравнить пока не с чем.',
    }
  }
  // Older snapshots still hold benches and bins; they have not "disappeared".
  prev = {...prev, places: prev.places.filter(p=>prev!.source!=='osm' || isPlace(p.types))}
  const before = new Map(prev.places.map((p) => [p.id, p]))
  const after = new Map(places.map((p) => [p.id, p]))
  const items: SnapshotDiff['items'] = []
  let opened = 0
  let closed = 0
  let newPlaces = 0
  let reopened = 0
  let vanished = 0

  for (const p of places) {
    const old = before.get(p.id)
    if (!old) {
      newPlaces++
      items.push({ type: 'new', name: p.name, category: p.category, rating: p.rating })
      continue
    }
    const wasClosed = old.status === 'CLOSED_PERMANENTLY' || old.status === 'CLOSED_TEMPORARILY'
    const isClosed = p.status === 'CLOSED_PERMANENTLY' || p.status === 'CLOSED_TEMPORARILY'
    if (!wasClosed && isClosed) {
      closed++
      items.push({ type: 'closed', name: p.name, category: p.category, rating: p.rating })
    } else if (wasClosed && !isClosed) {
      reopened++
      items.push({ type: 'reopened', name: p.name, category: p.category, rating: p.rating })
    }
  }
  for (const old of prev.places) {
    if (!after.has(old.id)) {
      vanished++
      items.push({ type: 'vanished', name: old.name || 'место закрылось/удалено', category: old.category })
    }
  }
  opened = newPlaces + reopened
  const ageDays = Math.max(0, Math.round((Date.now() - prev.as_of) / 86400000))
  const parts: string[] = []
  if (opened) parts.push(`+${opened} открылось`)
  if (closed) parts.push(`−${closed} закрылось`)
  if (vanished) parts.push(`${vanished} пропало из карт`)
  return {
    available: true,
    baseline_as_of: new Date(prev.as_of).toISOString(),
    baseline_age_days: ageDays,
    opened,
    closed,
    new_places: newPlaces,
    vanished,
    reopened,
    total_before: prev.places.length,
    total_after: places.length,
    items: items.slice(0, 12),
    headline: parts.length
      ? `С прошлого слепка (${ageDays} дн назад): ${parts.join(', ')}.`
      : `С прошлого слепка (${ageDays} дн назад) статусы не менялись.`,
  }
}

export async function listWatched(env: Env): Promise<{ key: string; bbox: BBox; city: string; last_seen: number }[]> {
  const out: { key: string; bbox: BBox; city: string; last_seen: number }[] = []
  let cursor: string | undefined
  do {
    const page = await env.PORTRAIT_KV.list({ prefix: 'watch:', limit: 200, cursor })
    for (const k of page.keys) {
      const raw = await env.PORTRAIT_KV.get(k.name)
      if (!raw) continue
      try {
        out.push(JSON.parse(raw))
      } catch {
        /* ignore */
      }
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return out
}
