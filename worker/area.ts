/**
 * Форма выделенной области: прямоугольник по границам (bbox) или круг из
 * центра и радиуса.
 *
 * Зачем отдельный файл: до круга везде хватало bbox, и «содержит ли точка
 * область» было одним сравнением границ. Круг ломает это простое допущение,
 * и если оставить его только во фронтенде, сервер посчитает клетки кварталов
 * по углам рамки, а человек увидит закрашенный круг. Поэтому форма области
 * описана здесь один раз, а её используют и анализ, и кварталы.
 */

import { parseBbox, type BBox } from './geo'

export type AreaShape = { kind: 'bbox'; bbox: BBox } | { kind: 'circle'; lat: number; lon: number; radius: number }

/** Радиус круга ограничиваем: иначе получается «весь город» одним запросом. */
export const MAX_CIRCLE_RADIUS_M = 4400

/**
 * Область из параметров запроса. Понимает оба вида:
 *   ?bbox=south,west,north,east
 *   ?circle=lat,lon,radius&shape=circle
 * Неизвестная форма это null, чтобы вызывающий ответил 400, а не считал
 * что-нибудь по пустой области.
 */
export function parseArea(params: {
  bbox?: string | null
  circle?: string | null
  shape?: string | null
}): AreaShape | null {
  const wantCircle = params.shape === 'circle' || (!!params.circle && !params.bbox)
  if (wantCircle) {
    const parts = String(params.circle || '')
      .split(',')
      .map((x) => Number(x.trim()))
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null
    const [lat, lon, radius] = parts
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
    if (radius < 30 || radius > MAX_CIRCLE_RADIUS_M) return null
    return { kind: 'circle', lat, lon, radius }
  }

  const bbox = parseBbox(params.bbox)
  if (!bbox) return null
  return { kind: 'bbox', bbox }
}

export function shapeBBox(shape: AreaShape): BBox {
  if (shape.kind === 'bbox') return shape.bbox
  const { lat, lon, radius } = shape
  /* Градус широты всегда ~111.32 км, долгота сжимается к полюсам.
     Для широты Минска разница в 25%, без поправки круг на карте и область
     расчёта не совпали бы. */
  const dLat = radius / 111320
  const dLon = radius / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))
  return { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon }
}

export function shapeString(shape: AreaShape): string {
  if (shape.kind === 'bbox') {
    const b = shape.bbox
    return [b.south, b.west, b.north, b.east].join(',')
  }
  return [shape.lat, shape.lon, shape.radius].join(',')
}

/** Название формы для интерфейса и логов: «рамка» или «круг». */
export function shapeKindLabel(shape: AreaShape): string {
  return shape.kind === 'circle' ? 'circle' : 'bbox'
}

/**
 * Расстояние между двумя точками в метрах. Формула гаверсинуса: на масштабе
 * города хватило бы и плоской, но так честнее и не дороже.
 */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * Лежит ли точка внутри области. Для круга проверяем радиус, для рамки
 * границы. Именно эта функция решает, попадёт ли место в расчёт кварталов.
 */
export function pointInShape(shape: AreaShape, lat: number, lon: number): boolean {
  if (shape.kind === 'bbox') {
    const b = shape.bbox
    return lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east
  }
  return distanceMeters(shape.lat, shape.lon, lat, lon) <= shape.radius
}

/** Площадь области в км². Круг это πr², рамка считается в geo.bboxAreaKm2. */
export function shapeAreaKm2(shape: AreaShape, bboxArea: (b: BBox) => number): number {
  if (shape.kind === 'circle') {
    const m2 = Math.PI * shape.radius * shape.radius
    return m2 / 1_000_000
  }
  return bboxArea(shape.bbox)
}
