import {syncVenues} from './venue-sync'
/**
 * Разбор соседних кварталов внутри выделенной области.
 *
 * Зачем: человек выделяет свой район, а видит только средний индекс по всей
 * области. Дальше начинается «а что там, за улицей?» — и это самый частый
 * вопрос обычного пользователя: где жить, куда идти, где открывать.
 *
 * Как считаем: область режется на клетки примерно 250 м, в каждой считаются
 * те же метрики, что и для всей области. Точки берутся из уже собранных
 * данных анализа, поэтому дополнительных запусков скрапера здесь нет: новая
 * фича не увеличивает стоимость запроса.
 *
 * Всё считается на сервере, потому что фронтенд не должен знать, откуда
 * пришли заведения, и потому что тем же ответом потом будет пользоваться
 * отчёт и паспорт района.
 */

import type { Env } from './env'
import type { BBox } from './geo'
import { bboxAreaKm2, bboxToString, osmLocation, localityNames } from './geo'
import { calculateScores, countCategories, type Scores } from './analysis'
import { nearbyNames } from './rental-report'
import { readSnapshot, snapshotKey } from './snapshots'
import { loadBoundaries, nameForPoint, type BoundaryItem, type BoundaryKind } from './boundaries'
import { pointInShape, shapeAreaKm2, shapeBBox, type AreaShape } from './area'
import type { NormalizedPlace } from './places'

/** Размер клетки в градусах: ~250 м по широте, это 2–3 городских квартала. */
const CELL_DEG = 0.0025

/** Больше 36 клеток считать бессмысленно: получится «решето» из мелких чисел. */
const MAX_CELLS = 36

/** Минимум мест в клетке, чтобы её вообще показывать. */
const MIN_PLACES = 3

export type DistrictMetrics = {
  id: string
  /** Подпись клетки: имя из OSM, если границы нашлись, иначе «центр области» */
  label: string
  /** Район города из OSM: Тверской, Оболонский и т.п. */
  district?: string
  /** Квартал или микрорайон из OSM: Патриаршие пруды, Минск-Мир */
  quarter?: string
  /** Административный уровень подписи: 8 район, 9 микрорайон, 10 квартал */
  admin_level?: number
  bbox: string
  center: { lat: number; lon: number }
  area_km2: number
  places: number
  poi_density: number
  avg_rating: number
  closed_permanently: number
  /** Средний индекс по клетке, 0–100 */
  index: number
  categories: Record<string, number>
  /** Чего в этой клетке нет, при том что в области есть */
  gaps: string[]
  /** Что здесь заметно сильнее, чем в среднем по области */
  strong: string[]
  verdict: string
}

export type DistrictReport = {
  bbox: string
  /** Как выделена область: рамкой или кругом. Для круга bbox это описанная рамка. */
  shape: 'bbox' | 'circle'
  /** Площадь выделенной области в км²: для круга πr², для рамки по границам */
  area_km2: number
  city: string
  /** Источник данных и возраст: тот же контракт, что у анализа */
  source: string
  as_of: number
  age_min: number
  total_places: number
  cells: DistrictMetrics[]
  summary: {
    best: string | null
    quietest: string | null
    /** Сколько кварталов получилось разобрать */
    count: number
    /** Названия соседних кварталов, которые попали в область */
    area_name: string
    /** Районы города, которые задевает область (по границам OSM) */
    locality?: string
    nearby?: string
    districts?: string[]
    /** Соседние кварталы рядом с областью, для сравнения */
    neighbors?: { name: string; kind: string; index: number; places: number }[]
  }
  /** Откуда взялись имена: osm-overpass, cache или none */
  boundaries?: { available: boolean; source: string; as_of: number | null; note?: string }
  /** Что делать дальше: подсказки по продукту, а не по географии */
  hints: string[]
  note: string
}

/**
 * Название клетки словами, без технических «юг-запад».
 * Считаем в долях половины области: 0 — центр, 1 — край.
 */
/** Подпись клетки: имя квартала и район, если OSM их знает. */
function labelFromBoundaries(
  boundaries: BoundaryItem[],
  lat: number,
  lon: number,
): { label: string; district?: string; quarter?: string; level?: number } | null {
  const named = nameForPoint(boundaries, lat, lon)
  if (!named) return null
  const parts = [named.quarter, named.district].filter(Boolean)
  const label = named.quarter || named.district
  const level = named.quarter
    ? boundaries.find((b) => b.name === named.quarter)?.level
    : boundaries.find((b) => b.name === named.district)?.level
  return { label: label || parts.join(' · '), district: named.district || undefined, quarter: named.quarter || undefined, level }
}

function cellLabel(lat: number, lon: number, bbox: BBox): string {
  const midLat = (bbox.north + bbox.south) / 2
  const midLon = (bbox.east + bbox.west) / 2
  const dLat = (lat - midLat) / Math.max(0.0001, (bbox.north - bbox.south) / 2)
  const dLon = (lon - midLon) / Math.max(0.0001, (bbox.east - bbox.west) / 2)
  const edge = Math.max(Math.abs(dLat), Math.abs(dLon))

  if (edge < 0.3) return 'центр области'
  if (edge < 0.7) return 'ближе к центру'

  /* Дальний край: уточняем сторону, но по-человечески */
  const vertical = dLat > 0 ? 'северная окраина' : 'южная окраина'
  const horizontal = dLon > 0 ? 'восточная окраина' : 'западная окраина'
  if (Math.abs(dLat) - Math.abs(dLon) > 0.35) return vertical
  if (Math.abs(dLon) - Math.abs(dLat) > 0.35) return horizontal
  return 'угол области'
}

/** Порядок клеток в списке: сначала центр, потом окраины, внутри — по индексу. */
function cellPriority(label: string): number {
  if (label === 'центр области') return 0
  if (label === 'ближе к центру') return 1
  if (label === 'угол области') return 3
  return 2
}

function placesInCell(places: NormalizedPlace[], cell: BBox): NormalizedPlace[] {
  return places.filter(
    (p) => p.lat >= cell.south && p.lat <= cell.north && p.lon >= cell.west && p.lon <= cell.east,
  )
}

function toBBox(centerLat: number, centerLon: number, size: number): BBox {
  return {
    south: centerLat - size / 2,
    north: centerLat + size / 2,
    west: centerLon - size / 2,
    east: centerLon + size / 2,
  }
}

/**
 * Считает сетку кварталов по уже сохранённому снапшоту области.
 * Если снапшота нет (человек ещё не запускал анализ), возвращает пустой
 * результат с понятным текстом, а не ошибку.
 *
 * Область приходит формой, а не bbox: для круга считаются только клетки,
 * чей центр внутри круга. Иначе выделенный круг на карте и расчёт по его
 * углам разошлись бы, и человек увидел бы кварталы за пределами круга.
 */
export async function buildDistrictReport(env: Env, area: AreaShape | BBox): Promise<DistrictReport> {
  const shape: AreaShape = area && 'kind' in area ? area : { kind: 'bbox', bbox: area as BBox }
  const bbox = shapeBBox(shape)
  const key = snapshotKey(bbox)
  // A larger inventory can cover a smaller grid. Filter individual places
  // below, and never extrapolate from a partially covered grid.
  const stored = await readSnapshot(env, key)
  const snap = stored?.bbox && stored.bbox.south <= bbox.south && stored.bbox.north >= bbox.north &&
    stored.bbox.west <= bbox.west && stored.bbox.east >= bbox.east ? stored : null

  const base: DistrictReport = {
    bbox: bboxToString(bbox),
    shape: shape.kind,
    area_km2: Math.round(shapeAreaKm2(shape, bboxAreaKm2) * 1000) / 1000,
    city: snap?.city || '',
    source: snap?.source || 'нет данных',
    as_of: snap?.as_of || 0,
    age_min: snap ? Math.max(0, Math.round((Date.now() - snap.as_of) / 60000)) : 0,
    total_places: 0,
    cells: [],
    summary: { best: null, quietest: null, count: 0, area_name: snap?.city || '' },
    hints: [],
    note: '',
  }

  if (!snap) {
    base.note = 'Сначала нажмите «Обзор района» и запустите анализ.'
    base.hints = ['Кварталы и районы появятся здесь сразу после анализа этой области.']
    return base
  }

  /* Снапшот хранит урезанные точки: категорию, координаты, статус, рейтинг.
     Для сетки этого достаточно, а лишние поля восстанавливаем заглушками. */
  const raw: NormalizedPlace[] = snap.places.filter(p=>pointInShape(shape,p.lat,p.lon)).map((p) => ({
    id: p.id,
    name: p.name || '',
    lat: p.lat,
    lon: p.lon,
    category: p.category,
    types: p.types || [],
    rating: p.rating || 0,
    reviews_count: p.reviews || 0,
    status: (p.status || 'OPERATIONAL') as NormalizedPlace['status'],
    open_now: p.open_now ?? null,
    price_level: null,
    address: '',
    source: (snap.source === 'google' || snap.source === 'osm' ? snap.source : 'apify') as NormalizedPlace['source'],
    fetched_at: snap.as_of,
  }))

  const places = snap.source==="osm" ? (await syncVenues(env,shape,raw)).places : raw
  base.total_places = places.length

  /* Сетка по области. Клетка может быть «пустой»: такие не показываем,
     иначе карта превращается в решето из нулей. */
  const width = Math.max(1, Math.round((bbox.east - bbox.west) / CELL_DEG))
  const height = Math.max(1, Math.round((bbox.north - bbox.south) / CELL_DEG))
  let cols = Math.min(width, MAX_CELLS)
  let rows = Math.min(height, Math.max(1, Math.floor(MAX_CELLS / Math.max(cols, 1))))

  /* Если область вытянутая, колонок может оказаться больше, чем рядов:
     выравниваем, чтобы сетка оставалась квадратной. */
  if (cols * rows > MAX_CELLS) rows = Math.max(1, Math.floor(MAX_CELLS / cols))
  cols = Math.max(1, Math.min(cols, MAX_CELLS))
  rows = Math.max(1, Math.min(rows, MAX_CELLS))

  const stepLon = (bbox.east - bbox.west) / cols
  const stepLat = (bbox.north - bbox.south) / rows

  const wholeArea = calculateScores(places, bbox, snap.source === 'google')
  const areaCategoryAvg: Record<string, number> = {}
  const areaCats = countCategories(places)
  const areaTotal = Math.max(1, places.filter((p) => p.status !== 'CLOSED_PERMANENTLY').length)
  Object.entries(areaCats).forEach(([name, n]) => {
    areaCategoryAvg[name] = (n / areaTotal) * 100
  })

  /* Границы районов нужны только для подписей: если OSM не ответил,
     сетка считается как раньше, без имён. */
  const [bounds,centerPlace] = await Promise.all([
    loadBoundaries(env,bbox),
    osmLocation(env,(bbox.north+bbox.south)/2,(bbox.east+bbox.west)/2)
  ])

  const cells: DistrictMetrics[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell: BBox = {
        south: bbox.south + r * stepLat,
        north: bbox.south + (r + 1) * stepLat,
        west: bbox.west + c * stepLon,
        east: bbox.west + (c + 1) * stepLon,
      }
      const inside = placesInCell(places, cell)
      /* Для круга клетка засчитывается, только если её центр внутри круга:
         клетки у края не должны тянуть область за пределы выделения. */
      if (shape.kind === 'circle' && !pointInShape(shape, (cell.south + cell.north) / 2, (cell.west + cell.east) / 2)) {
        continue
      }
      if (inside.length < MIN_PLACES) continue

      const scores: Scores = calculateScores(inside, cell, snap.source === 'google')
      const cats = countCategories(inside.filter((p) => p.status !== 'CLOSED_PERMANENTLY'))
      const closed = inside.filter((p) => p.status === 'CLOSED_PERMANENTLY').length
      const totalAlive = Math.max(1, inside.filter((p) => p.status !== 'CLOSED_PERMANENTLY').length)

      /* Чего в клетке нет, хотя в области это есть заметно: сравнение
         с долей по области, а не с абсолютными числами. */
      const gaps = Object.entries(areaCategoryAvg)
        .filter(([name, share]) => share >= 8 && !(cats[name] || 0))
        .map(([name]) => name)
        .slice(0, 3)

      /* Что здесь сильнее: доля категории в клетке выше средней по области
         хотя бы в полтора раза. */
      const strong = Object.entries(cats)
        .map(([name, n]) => ({ name, share: (n / totalAlive) * 100 }))
        .filter((x) => areaCategoryAvg[x.name] && x.share >= areaCategoryAvg[x.name] * 1.5)
        .sort((a, b) => b.share - a.share)
        .slice(0, 2)
        .map((x) => x.name)

      const centerLat = (cell.south + cell.north) / 2
      const centerLon = (cell.west + cell.east) / 2

      let verdict = 'обычный квартал, похож на соседние'
      if (scores.overall >= wholeArea.overall + 8) verdict = 'заметно живее среднего по области'
      else if (scores.overall <= wholeArea.overall - 8) verdict = 'спокойнее среднего, инфраструктуры меньше'
      if (closed >= Math.max(2, totalAlive * 0.3)) verdict = 'много закрытых точек, стоит присмотреться'

      const named = labelFromBoundaries(bounds.items, centerLat, centerLon)

      cells.push({
        id: `${r}-${c}`,
        label: named?.label || cellLabel(centerLat, centerLon, bbox),
        district: named?.district,
        quarter: named?.quarter,
        admin_level: named?.level,
        bbox: bboxToString(cell),
        center: { lat: centerLat, lon: centerLon },
        area_km2: Math.round(bboxAreaKm2(cell) * 1000) / 1000,
        places: inside.length,
        poi_density: scores.poi_density,
        avg_rating: scores.avg_rating,
        closed_permanently: closed,
        index: scores.overall,
        categories: cats,
        gaps,
        strong,
        verdict,
      })
    }
  }

  /* Сортировка: центр области первым, дальше по индексу внутри группы.
     Так список читается как «центр, около центра, окраины». */
  const priority = (c: DistrictMetrics) =>
    c.quarter || c.district ? 0 : cellPriority(c.label)
  cells.sort((a, b) => {
    const p = priority(a) - priority(b)
    return p !== 0 ? p : b.index - a.index
  })

  const best = cells[0]?.label || null
  const quietest = cells.length ? [...cells].sort((a, b) => a.index - b.index)[0].label : null

  /* Какие районы города задевает область: берём те, чей центр или любая
     вершина клетки попала внутрь. Для отчёта это ответ на вопрос «что это
     за район» без ручного ввода. */
  const touched = new Map<string, BoundaryKind>()
  for (const cell of cells) {
    const hit = labelFromBoundaries(bounds.items, cell.center.lat, cell.center.lon)
    if (hit?.district) touched.set(hit.district, 'district')
    if (hit?.quarter) touched.set(hit.quarter, 'quarter')
  }

  /* Соседние кварталы: границы, чьи центры рядом с областью, но внутрь не
     попали. По ним считаем только то, что можно узнать из границ: площадь и
     число мест из найденного, иначе показываем имя без цифр. */
  const neighbors = bounds.items
    .filter((b) => b.kind !== 'district')
    .map((b) => {
      const inside = places.filter(
        (p) => p.lat >= b.center.lat - 0.02 && p.lat <= b.center.lat + 0.02 &&
               p.lon >= b.center.lon - 0.02 && p.lon <= b.center.lon + 0.02,
      )
      return { name: b.name, kind: b.kind, index: 0, places: inside.length, area: b.area_km2 }
    })
    .filter((n) => n.places > 0 && !touched.has(n.name))
    .sort((a, b) => b.places - a.places)
    .slice(0, 6)
    .map((n) => ({ name: n.name, kind: n.kind, index: n.index, places: n.places }))

  base.boundaries = {
    available: bounds.available,
    source: bounds.source,
    as_of: bounds.as_of,
    note: bounds.note,
  }

  base.cells = cells
  base.summary = {
    best,
    quietest,
    count: cells.length,
    area_name: snap.city || '',
    locality: localityNames(centerPlace),
    nearby: bounds.available ? '' : await nearbyNames(env,(bbox.north+bbox.south)/2,(bbox.west+bbox.east)/2),
    districts: [...touched.entries()].filter(([, k]) => k === 'district').map(([n]) => n),
    neighbors,
  }

  base.hints = []
  if (cells.length) {
    base.hints.push(
      cells.length < 4
        ? 'Область маленькая: чтобы увидеть соседние кварталы, выделите территорию пошире.'
        : 'Кварталы считаются по сетке около 250 м: это 2–3 городских квартала в клетке.',
    )
    if (!bounds.available) {
      base.hints.push('Подписи участков показывают их положение относительно выбранной точки.')
    } else if (cells.some((c) => c.district || c.quarter)) {
      base.hints.push('Имена кварталов взяты из OpenStreetMap (ODbL). Внутри одного района может быть несколько клеток.')
    }
    base.hints.push('Сравнить два квартала и получить паспорт района можно в отчёте.')
    if (cells.some((c) => c.closed_permanently > 0)) {
      base.hints.push('В клетках, где много закрытых точек, смотрите раздел «Что изменилось».')
    }
  } else {
    base.note = 'В этой области слишком мало заведений, чтобы делить её на кварталы. Выделите район шире.'
  }

  return base
}
