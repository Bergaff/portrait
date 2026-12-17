/**
 * Проверка «тут вообще что-то есть?» с поддержкой Бали.
 *
 * Урок, который проект получил на Бали: четыре вулканических озера на севере
 * острова на спутниковых подложках выглядят как тёмные провалы. Старая
 * проверка «пусто → это не город» отбраковывала нормальные зоны. Поэтому:
 *   - океан (по детерминированному landScore) — ошибка;
 *   - пусто от Places, но геокодер знает название — предупреждение, не отказ;
 *   - пусто и геокодер молчит — предупреждение «похоже на океан/пустыню».
 */

import type { Env } from './env'
import { type BBox, landScore, reversePlace } from './geo'

export type GeoVerdict = {
  ok: boolean
  kind: 'city' | 'sparse' | 'ocean' | 'unknown'
  confidence: number
  place_name: string
  lat: number
  lon: number
  land: number
  message: string
}

/**
 * Проверка точки выделения: вода это или город. Нужна до того, как человек
 * начнёт анализ: дешевле сказать «это река» сразу, чем тратить запуск.
 *
 * center или bbox: центр круга и угол рамки приходят в одном формате.
 * poiCount null значит «ещё не считали заведения», это проверка только места.
 */
export async function verifyArea(
  env: Env,
  bbox: BBox,
  poiCount: number | null,
  opts: { place?:import('./geo').PlaceInfo|null; circle?: { lat: number; lon: number; radius: number } } = {},
): Promise<GeoVerdict> {
  const lat = opts.circle ? opts.circle.lat : (bbox.south + bbox.north) / 2
  const lon = opts.circle ? opts.circle.lon : (bbox.west + bbox.east) / 2
  const land = landScore(lat, lon)
  const place = "place" in opts ? opts.place : await reversePlace(env, lat, lon)
  const name = place?.name || ''

  /* Границы рамки шире самого города: человек мог выделить пригород или
     море. Отдельно предупреждаем про воду, отдельно про пустоту. */
  if (opts.circle && opts.circle.radius > 6000) {
    return {
      ok: false,
      kind: 'sparse',
      confidence: 0.6,
      place_name: name,
      lat,
      lon,
      land,
      message: `Круг слишком большой: ${(opts.circle.radius / 1000).toFixed(1)} км радиуса. Уменьшите до 4 км, иначе данные будут выборочными.`,
    }
  }

  if (land < 0.4) {
    return {
      ok: false,
      kind: 'ocean',
      confidence: 0.9,
      place_name: name,
      lat,
      lon,
      land,
      message: 'Похоже, область — открытая вода или пустыня. Выделите жилой квартал.',
    }
  }
  if (poiCount === null) {
    return {
      ok: true,
      kind: name ? 'city' : 'unknown',
      confidence: name ? 0.7 : 0.5,
      place_name: name,
      lat,
      lon,
      land,
      message: name ? `Зона определена: ${name}` : 'Название места не определилось',
    }
  }
  if (poiCount > 0) {
    return {
      ok: true,
      kind: 'city',
      confidence: Math.min(0.98, 0.5 + land / 2),
      place_name: name,
      lat,
      lon,
      land,
      message: name ? `Зона определена: ${name} · ${poiCount} мест` : `${poiCount} мест в зоне`,
    }
  }
  return {
    ok: true,
    kind: name ? 'sparse' : 'unknown',
    confidence: name ? 0.45 : 0.3,
    place_name: name,
    lat,
    lon,
    land,
    message: name
      ? `${name}: заведений по выбранным категориям не нашлось. Попробуйте расширить область или сменить категории.`
      : 'Заведений не нашлось, и место не опознано. Проверьте, что это не вода/пустыня.',
  }
}
