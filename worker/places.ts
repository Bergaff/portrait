/**
 * Живые данные заведений — Google Places API (New).
 *
 * Почему Google, а не OSM/парсеры:
 *  - OSM в Юго-Восточной Азии сильно отстаёт (закрытые кафе висят годами);
 *  - бизнес-статус (OPERATIONAL / CLOSED_TEMPORARILY / CLOSED_PERMANENTLY)
 *    и часы работы приходят вместе с точкой — это ровно та «актуальная
 *    инфа», за которую на Бали можно цепляться;
 *  - работает из Workers, кешируется по их правилам (см. snapshots.ts).
 *
 * Если ключа нет — работаем на OSM (Overpass), как раньше.
 */

import type { Env } from './env'
import { type BBox, bboxAreaKm2, bboxToString } from './geo'

export type NormalizedPlace = {
  id: string
  name: string
  lat: number
  lon: number
  category: string // «сырая» категория (primaryType), как в Яндексе
  types: string[]
  rating: number
  reviews_count: number
  status: 'OPERATIONAL' | 'CLOSED_TEMPORARILY' | 'CLOSED_PERMANENTLY' | 'UNKNOWN'
  open_now: boolean | null
  price_level: string | null
  address: string
  source: 'apify' | 'google' | 'osm'
  fetched_at: number
}

const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.types',
  'places.rating',
  'places.userRatingCount',
  'places.businessStatus',
  'places.regularOpeningHours.openNow',
  'places.priceLevel',
  'places.shortFormattedAddress',
].join(',')

/** Категории интерфейса -> типы Google Places (New). */
export const CATEGORY_TYPES: Record<string, string[]> = {
  Еда: ['cafe', 'restaurant', 'bakery', 'bar', 'fast_food_restaurant', 'coffee_shop', 'ice_cream_shop'],
  Здоровье: ['pharmacy', 'doctor', 'dentist', 'hospital', 'veterinary_care'],
  Шопинг: ['supermarket', 'clothing_store', 'convenience_store', 'gift_shop', 'jewelry_store', 'book_store', 'shoe_store'],
  Красота: ['beauty_salon', 'hair_salon', 'massage', 'spa', 'nail_salon'],
  Спорт: ['gym', 'fitness_center', 'yoga_studio', 'sports_complex', 'swimming_pool'],
  Образование: ['school', 'preschool', 'university', 'library', 'language_school'],
  Досуг: ['tourist_attraction', 'museum', 'movie_theater', 'night_club', 'park', 'art_gallery'],
  Авто: ['car_repair', 'car_wash', 'gas_station', 'parking'],
  Финансы: ['bank', 'atm'],
  Услуги: ['laundry', 'post_office', 'travel_agency', 'coworking_space'],
  Госучреждения: ['city_hall', 'police', 'local_government_office'],
}

export function placesConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_MAPS_API_KEY)
}

type GooglePlace = {
  id?: string
  displayName?: { text?: string }
  location?: { latitude?: number; longitude?: number }
  primaryType?: string
  primaryTypeDisplayName?: { text?: string }
  types?: string[]
  rating?: number
  userRatingCount?: number
  businessStatus?: string
  regularOpeningHours?: { openNow?: boolean }
  priceLevel?: string
  shortFormattedAddress?: string
}

async function searchNearby(
  env: Env,
  lat: number,
  lon: number,
  radius: number,
  includedTypes: string[],
  maxResultCount = 20,
): Promise<NormalizedPlace[]> {
  const key = env.GOOGLE_MAPS_API_KEY
  if (!key) return []
  const body: Record<string, unknown> = {
    locationRestriction: { circle: { center: { latitude: lat, longitude: lon }, radius } },
    maxResultCount: Math.min(Math.max(maxResultCount, 1), 20),
    rankPreference: 'POPULARITY',
    languageCode: env.UI_LANG || 'en',
  }
  if (includedTypes.length) body.includedTypes = includedTypes
  const r = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  if (!r.ok) {
    const text = await r.text().catch(() => '')
    throw new Error(`Places ${r.status}: ${text.slice(0, 200)}`)
  }
  const data = (await r.json()) as { places?: GooglePlace[] }
  return (data.places || [])
    .map((p): NormalizedPlace | null => {
      const plat = p.location?.latitude
      const plon = p.location?.longitude
      if (!p.id || !Number.isFinite(plat) || !Number.isFinite(plon)) return null
      const status = (p.businessStatus || 'UNKNOWN') as NormalizedPlace['status']
      return {
        id: p.id,
        name: p.displayName?.text || 'Без названия',
        lat: plat as number,
        lon: plon as number,
        category: p.primaryTypeDisplayName?.text || p.primaryType || 'другое',
        types: p.types || [],
        rating: Number(p.rating || 0),
        reviews_count: Number(p.userRatingCount || 0),
        status,
        open_now: typeof p.regularOpeningHours?.openNow === 'boolean' ? p.regularOpeningHours.openNow : null,
        price_level: p.priceLevel || null,
        address: p.shortFormattedAddress || '',
        source: 'google',
        fetched_at: Date.now(),
      }
    })
    .filter((x): x is NormalizedPlace => x !== null)
}

/**
 * Нарезаем bbox на круги поиска и собираем точки.
 * Ограничение по числу запросов держит счёт за Places API под контролем:
 * 1 запрос ~ $0.032 (Nearby Search Pro). 9 запросов ≈ 30¢ на анализ.
 */
export async function collectPlaces(
  env: Env,
  bbox: BBox,
  categories: string[],
  opts: { maxRequests?: number; radius?: number } = {},
): Promise<{
  places: NormalizedPlace[]
  requests: number
  truncated: boolean
  radius: number
  coverage_note: string
}> {
  const radius = Math.min(Math.max(opts.radius ?? 1000, 200), 5000)
  const maxRequests = Math.min(Math.max(opts.maxRequests ?? 9, 1), 20)
  const areaKm2 = bboxAreaKm2(bbox)
  const spanLat = bbox.north - bbox.south
  const spanLon = bbox.east - bbox.west
  // ~1.8 радиуса между центрами кругов
  const kmPerDegLat = 111.32
  const kmPerDegLon = 111.32 * Math.cos((((bbox.south + bbox.north) / 2) * Math.PI) / 180)
  const stepKm = (radius / 1000) * 1.6
  const cellsLat = Math.max(1, Math.ceil((spanLat * kmPerDegLat) / stepKm))
  const cellsLon = Math.max(1, Math.ceil((spanLon * kmPerDegLon) / stepKm))

  const centers: { lat: number; lon: number }[] = []
  for (let i = 0; i < cellsLat; i++) {
    for (let j = 0; j < cellsLon; j++) {
      centers.push({
        lat: bbox.south + ((i + 0.5) * spanLat) / cellsLat,
        lon: bbox.west + ((j + 0.5) * spanLon) / cellsLon,
      })
    }
  }
  // Слишком большая область — берём равномерную выборку центров
  let used = centers
  let truncated = false
  if (centers.length > maxRequests) {
    truncated = true
    used = []
    for (let k = 0; k < maxRequests; k++) {
      used.push(centers[Math.round((k * (centers.length - 1)) / (maxRequests - 1))])
    }
  }

  const includedTypes = [...new Set(categories.flatMap((c) => CATEGORY_TYPES[c] || []))].slice(0, 40)
  const seen = new Map<string, NormalizedPlace>()
  let requests = 0
  let lastError: unknown = null

  // Параллелим по 3, чтобы не ловить QPS-лимиты
  for (let i = 0; i < used.length; i += 3) {
    const chunk = used.slice(i, i + 3)
    const results = await Promise.allSettled(
      chunk.map((c) => searchNearby(env, c.lat, c.lon, radius, includedTypes, 20)),
    )
    for (const res of results) {
      requests++
      if (res.status === 'fulfilled') {
        for (const p of res.value) if (!seen.has(p.id)) seen.set(p.id, p)
      } else {
        lastError = res.reason
      }
    }
  }

  const places = [...seen.values()]
  const note = truncated
    ? `Область большая (${areaKm2.toFixed(1)} км²) — опрошено ${used.length} из ${centers.length} секторов, данные выборочные.`
    : `Область ${areaKm2.toFixed(1)} км², радиус поиска ${radius} м, секторов: ${used.length}.`

  if (places.length === 0 && lastError) {
    throw new Error(String((lastError as Error)?.message || lastError))
  }
  return { places, requests, truncated, radius, coverage_note: note }
}

export function bboxHashInput(bbox: BBox, categories: string[], extra = ''): string {
  return `${bboxToString(bbox)}|${[...categories].sort().join(',')}|${extra}`
}
