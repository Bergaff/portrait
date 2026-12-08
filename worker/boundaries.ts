/**
 * Границы районов и кварталов из OpenStreetMap.
 *
 * Зачем: сейчас область режется на сетку 250 м, и клетки называются
 * «центр области», «южная окраина». Это честно, но безлико. В OSM у городов
 * есть административные границы (районы, микрорайоны) и полигоны кварталов,
 * поэтому клетку можно подписать настоящим именем: «Тверской, Патриаршие».
 *
 * Почему OSM, а не Wikimapia: у Wikimapia данные богаче, но открытого API нет,
 * условия использования запрещают массовую выгрузку, а часть содержимого
 * закрыта. OSM отдаёт те же границы бесплатно и по лицензии ODbL, то есть их
 * можно показывать в отчёте, если указать источник. Схема тегов:
 *   boundary=administrative + admin_level=8   — район города
 *   boundary=administrative + admin_level=9   — микрорайон
 *   place=suburb | neighbourhood | quarter    — квартал без админстатуса
 *
 * Ответ кешируется в KV на 30 дней: границы меняются раз в годы, а Overpass
 * не любит частые запросы. Если OSM недоступен, слой просто не показывается:
 * анализ области и сетка продолжают работать.
 */

import type { Env } from './env'
import type { BBox } from './geo'

export type BoundaryKind = 'district' | 'microdistrict' | 'quarter'

export type BoundaryItem = {
  id: string
  name: string
  kind: BoundaryKind
  /** Административный уровень OSM: 8 район, 9 микрорайон, 10 квартал, 0 без статуса */
  level: number
  center: { lat: number; lon: number }
  /** Площадь в км², нужна чтобы выбирать самый точный контейнер для клетки */
  area_km2: number
  /** Кольца полигона: первое внешнее, остальные дырки */
  rings: number[][][]
}

export type BoundaryResult = {
  available: boolean
  source: 'osm-overpass' | 'cache' | 'none'
  as_of: number | null
  items: BoundaryItem[]
  note?: string
}

const CACHE_TTL_SEC = 30 * 24 * 60 * 60
const MAX_ITEMS = 400
const DEFAULT_ENDPOINT = 'https://overpass-api.de/api/interpreter'

/** Ключ кеша по грубой сетке координат: границы города не зависят от точности до метра. */
function cacheKey(bbox: BBox): string {
  const round = (n: number) => Math.round(n * 100) / 100
  return `bounds:${round(bbox.south)},${round(bbox.west)},${round(bbox.north)},${round(bbox.east)}`
}

function bboxAreaKm2(bbox: BBox): number {
  const midLat = ((bbox.north + bbox.south) / 2) * (Math.PI / 180)
  const h = (bbox.north - bbox.south) * 111.32
  const w = (bbox.east - bbox.west) * 111.32 * Math.cos(midLat)
  return Math.abs(h * w)
}

/** Площадь кольца по формуле Гаусса в квадратных километрах. */
function ringAreaKm2(ring: number[][]): number {
  if (ring.length < 3) return 0
  const lat0 = ring.reduce((s, p) => s + p[0], 0) / ring.length
  const kx = 111.32 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 111.32
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [y1, x1] = ring[i]
    const [y2, x2] = ring[(i + 1) % ring.length]
    sum += x1 * ky * (y2 * kx) - x2 * ky * (y1 * kx)
  }
  return Math.abs(sum) / 2
}

/** Точка внутри кольца: обычный ray casting, координаты в градусах. */
export function pointInRing(lat: number, lon: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i]
    const [yj, xj] = ring[j]
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + Number.EPSILON) + xi
    if (intersects) inside = !inside
  }
  return inside
}

function kindFor(level: number, tags: Record<string, string>): BoundaryKind | null {
  if (level === 8) return 'district'
  if (level === 9) return 'microdistrict'
  if (level === 10) return 'quarter'
  if (tags.place === 'suburb') return 'district'
  if (tags.place === 'neighbourhood' || tags.place === 'quarter' || tags.place === 'borough') return 'quarter'
  return null
}

/**
 * Запрос к Overpass. Просим только то, что нужно: отношения и замкнутые пути
 * с административными границами и кварталами вокруг области, плюс геометрию.
 */
function buildQuery(bbox: BBox): string {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`
  return `[out:json][timeout:25];
(
  relation["boundary"="administrative"]["admin_level"~"^(8|9|10)$"](${b});
  way["boundary"="administrative"]["admin_level"~"^(8|9|10)$"](${b});
  relation["place"~"^(suburb|neighbourhood|quarter|borough)$"](${b});
  way["place"~"^(suburb|neighbourhood|quarter|borough)$"](${b});
);
out tags geom;`
}

type OverpassElement = {
  type: string
  id: number
  tags?: Record<string, string>
  geometry?: { lat: number; lon: number }[]
  members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[]
}

/** Собираем кольца из ответа: у пути одна геометрия, у отношения — внешние члены. */
function ringsOf(el: OverpassElement): number[][][] {
  const rings: number[][][] = []
  const toRing = (g?: { lat: number; lon: number }[]) => {
    if (!g || g.length < 3) return null
    const ring = g.map((p) => [p.lat, p.lon])
    // Замыкаем, если Overpass не замкнул: формула площади и точка-в-полигоне это терпят.
    const first = ring[0]
    const last = ring[ring.length - 1]
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]])
    return ring
  }
  if (el.type === 'way') {
    const ring = toRing(el.geometry)
    if (ring) rings.push(ring)
  } else if (Array.isArray(el.members)) {
    for (const m of el.members) {
      if (m.role === 'inner') continue
      const ring = toRing(m.geometry)
      if (ring) rings.push(ring)
    }
  }
  return rings
}

async function fetchFromOverpass(env: Env, bbox: BBox): Promise<BoundaryItem[] | null> {
  const endpoint = (env.OVERPASS_URL || DEFAULT_ENDPOINT).trim()
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      /* Overpass просит представиться: так его админам видно, кто грузит. */
      'user-agent': 'Atlas/2 x (district boundaries; contact: tech@tim2030.by)',
    },
    body: 'data=' + encodeURIComponent(buildQuery(bbox)),
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) return null
  const data = (await res.json()) as { elements?: OverpassElement[] }
  if (!Array.isArray(data.elements)) return null

  const items: BoundaryItem[] = []
  for (const el of data.elements) {
    const tags = el.tags || {}
    const name = (tags['name:ru'] || tags.name || '').trim()
    if (!name) continue
    const level = Number(tags.admin_level || 0) || 0
    const kind = kindFor(level, tags)
    if (!kind) continue
    const rings = ringsOf(el)
    if (!rings.length) continue
    const area = rings.reduce((s, r) => s + ringAreaKm2(r), 0)
    if (area <= 0) continue
    const outer = rings[0]
    const center = outer.reduce(
      (acc, p) => ({ lat: acc.lat + p[0] / outer.length, lon: acc.lon + p[1] / outer.length }),
      { lat: 0, lon: 0 },
    )
    items.push({
      id: `${el.type}/${el.id}`,
      name,
      kind,
      level,
      center,
      area_km2: Math.round(area * 1000) / 1000,
      rings,
    })
  }

  /* Мелкие границы полезнее: они точнее описывают место клетки. */
  items.sort((a, b) => a.area_km2 - b.area_km2)
  return items.slice(0, MAX_ITEMS)
}

export async function loadBoundaries(env: Env, bbox: BBox): Promise<BoundaryResult> {
  const key = cacheKey(bbox)
  try {
    const cached = await env.PORTRAIT_KV.get(key)
    if (cached) {
      const parsed = JSON.parse(cached) as { as_of: number; items: BoundaryItem[] }
      return { available: true, source: 'cache', as_of: parsed.as_of, items: parsed.items }
    }
  } catch {
    /* Кеш не обязателен: без него просто спросим Overpass. */
  }

  let items: BoundaryItem[] | null = null
  try {
    items = await fetchFromOverpass(env, bbox)
  } catch {
    items = null
  }

  if (!items) {
    return {
      available: false,
      source: 'none',
      as_of: null,
      items: [],
      note: 'Границы районов сейчас недоступны: OpenStreetMap не ответил. Сетка кварталов считается по данным области.',
    }
  }

  /* Пустой ответ тоже кешируем: иначе для каждого участка без границ
     (например, за городом) Overpass будет дёргаться заново. */
  const asOf = Date.now()
  try {
    await env.PORTRAIT_KV.put(key, JSON.stringify({ as_of: asOf, items }), { expirationTtl: CACHE_TTL_SEC })
  } catch {
    /* Не смогли сохранить: не беда, ответ уже есть. */
  }

  return { available: items.length > 0, source: 'osm-overpass', as_of: asOf, items }
}

/**
 * Имя места для точки: самый мелкий полигон, который её содержит.
 * Возвращает район и квартал отдельно, чтобы в интерфейсе можно было
 * подписать клетку как «Тверской · Патриаршие».
 */
export function nameForPoint(
  items: BoundaryItem[],
  lat: number,
  lon: number,
): { district: string; quarter: string } | null {
  let district = ''
  let quarter = ''
  let bestDistrict = Infinity
  let bestQuarter = Infinity

  for (const item of items) {
    if (!pointInRing(lat, lon, item.rings[0])) continue
    if (item.kind === 'district') {
      if (item.area_km2 < bestDistrict) {
        bestDistrict = item.area_km2
        district = item.name
      }
    } else if (item.area_km2 < bestQuarter) {
      bestQuarter = item.area_km2
      quarter = item.name
    }
  }

  if (!district && !quarter) return null
  return { district, quarter }
}

export { bboxAreaKm2 }
