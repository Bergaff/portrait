/**
 * Аналитика квартала: категории, метрики, «что изменилось» и «чего не хватает».
 *
 * Формулы сохранены из исходного проекта (calculateApifyScores /
 * calculate_scores), чтобы числа и ощущение интерфейса не поменялись.
 * Добавлены только новые блоки: статусы (открыто/закрыто) и алерты.
 */

import type { NormalizedPlace } from './places'
import type { SnapshotDiff } from './snapshots'
import { type BBox, bboxAreaKm2 } from './geo'

export const UI_CATEGORIES = [
  'Еда',
  'Здоровье',
  'Шопинг',
  'Красота',
  'Спорт',
  'Образование',
  'Досуг',
  'Авто',
  'Финансы',
  'Услуги',
  'Госучреждения',
] as const

export type UiCategory = (typeof UI_CATEGORIES)[number]

/**
 * Маппинг типов Google / OSM-тегов в категории интерфейса.
 * Один и тот же справочник — чтобы маркеры и метрики совпадали.
 */
export const TYPE_TO_CATEGORY: Record<string, UiCategory> = {
  convenience: 'Шопинг', clothes:'Шопинг', clinic:'Здоровье', fitness_centre:'Спорт',
  beauty:'Красота', hairdresser:'Красота', kindergarten:'Образование', cinema:'Досуг',
  nightclub:'Досуг', pub:'Еда', fast_food:'Еда',
  ice_cream:'Еда', food_court:'Еда', grocery_store:'Шопинг', shopping_mall:'Шопинг',
  shoes:'Шопинг', jewelry:'Шопинг', books:'Шопинг', gift:'Шопинг', electronics:'Шопинг', mobile_phone:'Шопинг',
  florist:'Шопинг', kiosk:'Шопинг', mall:'Шопинг', department_store:'Шопинг',
  doctors:'Здоровье', optician:'Здоровье', veterinary:'Здоровье', sports_centre:'Спорт', yoga:'Спорт',
  theatre:'Досуг', playground:'Досуг', arts_centre:'Досуг', fuel:'Авто', dry_cleaning:'Услуги', tailor:'Услуги',
  // Еда
  cafe: 'Еда',
  coffee_shop: 'Еда',
  restaurant: 'Еда',
  bakery: 'Еда',
  bar: 'Еда',
  fast_food_restaurant: 'Еда',
  ice_cream_shop: 'Еда',
  meal_takeaway: 'Еда',
  // Здоровье
  pharmacy: 'Здоровье',
  doctor: 'Здоровье',
  dentist: 'Здоровье',
  hospital: 'Здоровье',
  veterinary_care: 'Здоровье',
  medical_clinic: 'Здоровье',
  // Шопинг
  supermarket: 'Шопинг',
  convenience_store: 'Шопинг',
  clothing_store: 'Шопинг',
  gift_shop: 'Шопинг',
  jewelry_store: 'Шопинг',
  book_store: 'Шопинг',
  shoe_store: 'Шопинг',
  electronics_store: 'Шопинг',
  // Красота
  beauty_salon: 'Красота',
  hair_salon: 'Красота',
  massage: 'Красота',
  spa: 'Красота',
  nail_salon: 'Красота',
  // Спорт
  gym: 'Спорт',
  fitness_center: 'Спорт',
  yoga_studio: 'Спорт',
  sports_complex: 'Спорт',
  swimming_pool: 'Спорт',
  // Образование
  school: 'Образование',
  preschool: 'Образование',
  university: 'Образование',
  library: 'Образование',
  language_school: 'Образование',
  // Досуг
  tourist_attraction: 'Досуг',
  museum: 'Досуг',
  movie_theater: 'Досуг',
  night_club: 'Досуг',
  park: 'Досуг',
  art_gallery: 'Досуг',
  // Авто
  car_repair: 'Авто',
  car_wash: 'Авто',
  gas_station: 'Авто',
  parking: 'Авто',
  // Финансы
  bank: 'Финансы',
  atm: 'Финансы',
  // Услуги
  laundry: 'Услуги',
  post_office: 'Услуги',
  travel_agency: 'Услуги',
  coworking_space: 'Услуги',
  // Госучреждения
  city_hall: 'Госучреждения',
  police: 'Госучреждения',
  local_government_office: 'Госучреждения',
}

export function categoryOf(place: { types?: string[]; category?: string }): UiCategory | 'Другое' {
  for (const t of place.types || []) {
    // Google returns "Tourist attraction", OSM "tourist_attraction".
    const tag = t.toLowerCase().replace(/\s+/g,'_')
    const c = Object.hasOwn(TYPE_TO_CATEGORY,tag) ? TYPE_TO_CATEGORY[tag] : undefined
    if (c) return c
  }
  if (/магазин|супермаркет|шопинг|\bstore\b/i.test(place.category||'')) return 'Шопинг'
  // Any other card belongs to the category it was searched for, whatever its language.
  const found = place.types?.find((t) => t.startsWith('found:'))?.slice(6)
  if (found && (UI_CATEGORIES as readonly string[]).includes(found)) return found as UiCategory
  return 'Другое'
}

export type Scores = {
  overall: number
  density: number
  food: number
  health: number
  beauty: number
  sport: number
  education: number
  shopping: number
  entertainment: number
  diversity: number
  area_km2: number
  total_places: number
  avg_rating: number
  poi_density: number
  open_now: number
  working?: number
  closed_permanently: number
  closed_temporarily: number
  unknown_status: number
}

export function countCategories(places: NormalizedPlace[]): Record<string, number> {
  const result: Record<string, number> = {}
  for (const p of places) {
    const c = categoryOf(p)
    if (c === 'Другое') continue
    result[c] = (result[c] || 0) + 1
  }
  return Object.fromEntries(Object.entries(result).sort((a, b) => b[1] - a[1]))
}

/**
 * Индекс квартала. Веса из JS/Python-версии, но еда и магазины считаются на км²,
 * как остальные категории: доля от всех объектов занижала их в плотном центре.
 * плотность 15, еда 15-20, здоровье 15, шопинг 15, спорт/образование/досуг
 * по 10, разнообразие 15 + бонус за средний рейтинг.
 * Считаем только по «живым» точкам: закрытые навсегда не должны раздувать
 * плотность района.
 */
export function calculateScores(places: NormalizedPlace[], bbox: BBox, withRatingBonus = true, areaKm2 = bboxAreaKm2(bbox)): Scores {
  const area = Math.max(areaKm2, 0.01)
  const alive = places.filter((p) => p.status !== 'CLOSED_PERMANENTLY')
  const total = Math.max(alive.length, 1)
  const cats = countCategories(alive)
  const ratings = alive.filter((p) => p.rating > 0).map((p) => p.rating)
  const avgRating = ratings.length
    ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
    : 0

  const food = Math.min(100, Math.round(((cats['Еда'] || 0) / area / 30) * 100))
  const health = Math.min(100, Math.round(((cats['Здоровье'] || 0) / area / 5) * 100))
  const sport = Math.min(100, Math.round(((cats['Спорт'] || 0) / area / 3) * 100))
  const beauty = Math.min(100, Math.round(((cats['Красота'] || 0) / area / 5) * 100))
  const edu = Math.min(100, Math.round(((cats['Образование'] || 0) / area / 2) * 100))
  const shop = Math.min(100, Math.round(((cats['Шопинг'] || 0) / area / 20) * 100))
  const fun = Math.min(100, Math.round(((cats['Досуг'] || 0) / area / 3) * 100))
  const density = Math.min(100, Math.round((total / area / 150) * 100))
  const diversity = Math.min(100, Math.round((Object.keys(cats).length / 10) * 100))
  const ratingBonus = withRatingBonus && avgRating > 3 ? Math.round((avgRating - 3) * 5) : 0

  const overall = Math.min(
    100,
    Math.round(
      density * 0.15 + food * 0.15 + health * 0.15 + sport * 0.1 + edu * 0.1 + shop * 0.15 + diversity * 0.15 + ratingBonus,
    ),
  )

  return {
    overall,
    density,
    food,
    health,
    beauty,
    sport,
    education: edu,
    shopping: shop,
    entertainment: fun,
    diversity,
    area_km2: Math.round(area * 1000) / 1000,
    total_places: places.length,
    avg_rating: avgRating,
    poi_density: Math.round((places.length / area) * 10) / 10,
    open_now: alive.filter((p) => p.open_now === true).length,
    closed_permanently: places.filter((p) => p.status === 'CLOSED_PERMANENTLY').length,
    closed_temporarily: places.filter((p) => p.status === 'CLOSED_TEMPORARILY').length,
    unknown_status: places.filter((p) => p.status === 'UNKNOWN').length,
  }
}

export type Alert = {
  kind: 'closed_now' | 'closed_forever' | 'hidden_gem' | 'tourist_trap' | 'no_data' | 'new'
  title: string
  detail: string
  names: string[]
}

export function buildAlerts(places: NormalizedPlace[], diff: SnapshotDiff): Alert[] {
  const alerts: Alert[] = []
  const closedForever = places.filter((p) => p.status === 'CLOSED_PERMANENTLY')
  const closedTemp = places.filter((p) => p.status === 'CLOSED_TEMPORARILY')
  const closedNow = places.filter((p) => p.status === 'OPERATIONAL' && p.open_now === false)

  if (closedForever.length) {
    alerts.push({
      kind: 'closed_forever',
      title: 'Закрыто навсегда',
      detail: 'Не тратьте дорогу: эти точки помечены закрытыми в картах.',
      names: closedForever.slice(0, 6).map((p) => p.name),
    })
  }
  if (closedTemp.length) {
    alerts.push({
      kind: 'closed_now',
      title: 'Временно не работают',
      detail: 'Может быть ремонт или сезонность — лучше уточнить перед визитом.',
      names: closedTemp.slice(0, 6).map((p) => p.name),
    })
  }
  if (closedNow.length >= 3) {
    alerts.push({
      kind: 'closed_now',
      title: `Сейчас закрыто: ${closedNow.length}`,
      detail: 'Часы работы проверены на момент анализа.',
      names: closedNow.slice(0, 6).map((p) => p.name),
    })
  }

  const gems = places
    .filter((p) => p.status === 'OPERATIONAL' && p.rating >= 4.6 && p.reviews_count >= 15 && p.reviews_count <= 500)
    .sort((a, b) => b.rating - a.rating || b.reviews_count - a.reviews_count)
    .slice(0, 4)
  if (gems.length) {
    alerts.push({
      kind: 'hidden_gem',
      title: 'Высокий рейтинг без толпы',
      detail: 'Отличные оценки при небольшом числе отзывов — часто это локальные места.',
      names: gems.map((p) => `${p.name} ★${p.rating}`),
    })
  }

  const traps = places
    .filter((p) => p.reviews_count >= 400 && p.rating > 0 && p.rating < 3.9)
    .sort((a, b) => b.reviews_count - a.reviews_count)
    .slice(0, 3)
  if (traps.length) {
    alerts.push({
      kind: 'tourist_trap',
      title: 'Много отзывов, низкий рейтинг',
      detail: 'Толпа есть, а качество хромает — чаще всего это туристические точки.',
      names: traps.map((p) => `${p.name} ★${p.rating}`),
    })
  }

  if (diff.available && (diff.opened > 0 || diff.closed > 0 || diff.vanished > 0)) {
    const names = diff.items
      .filter((i) => i.type !== 'vanished')
      .slice(0, 6)
      .map((i) => `${i.type === 'closed' ? '✕' : '＋'} ${i.name}`)
    alerts.push({ kind: 'new', title: 'Изменения с прошлого слепка', detail: diff.headline, names })
  }

  return alerts
}

export type Gap = { category: string; count: number; verdict: string }

/** «Чего не хватает» — то, что чаще всего нужно жителю квартала. */
export function findGaps(cats: Record<string, number>, scores: Scores): Gap[] {
  const gaps: Gap[] = []
  const essential: { cat: UiCategory; ok: number; hint: string }[] = [
    { cat: 'Здоровье', ok: 8, hint: 'аптека/клиника в пешей доступности' },
    { cat: 'Образование', ok: 3, hint: 'школы и садики для семей с детьми' },
    { cat: 'Спорт', ok: 3, hint: 'спортзалы, йога, бассейны' },
    { cat: 'Услуги', ok: 4, hint: 'бытовые сервисы: прачечная, почта, химчистка' },
    { cat: 'Финансы', ok: 3, hint: 'банкоматы и отделения банков' },
    { cat: 'Досуг', ok: 3, hint: 'места, куда сходить вечером' },
    { cat: 'Еда', ok: 10, hint: 'кафе и рестораны' },
  ]
  for (const e of essential) {
    const count = cats[e.cat] || 0
    if (count < e.ok) {
      gaps.push({
        category: e.cat,
        count,
        verdict: count === 0 ? `в выборке не найдено — ${e.hint}` : `мало (${count}) — ${e.hint}`,
      })
    }
  }
  // Перекос: если еды в 3 раза больше, чем всего остального вместе — район «еда-центричный»
  const food = cats['Еда'] || 0
  const others = Object.entries(cats).filter(([k]) => k !== 'Еда').reduce((a, [, v]) => a + v, 0)
  if (food > 0 && others > 0 && food / others > 0.9) {
    gaps.push({
      category: 'Баланс',
      count: food,
      verdict: 'сильный перекос в еду — для жителей не хватает сервисов не-еда',
    })
  }
  if (scores.density < 8) {
    gaps.push({ category: 'Плотность', count: scores.density, verdict: 'низкая плотность POI — район больше «проездной», чем «жилой»' })
  }
  return gaps
}

export type Brief = {
  headline: string
  bullets: string[]
  watchouts: string[]
  recommendation: string
}

export function buildBrief(
  city: string,
  scores: Scores,
  cats: Record<string, number>,
  diff: SnapshotDiff,
): Brief {
  const top = Object.entries(cats).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(', ')
  const level =
    scores.overall >= 70 ? 'сильный' : scores.overall >= 45 ? 'средний' : scores.overall >= 25 ? 'слабый' : 'очень слабый'
  const bullets: string[] = []
  bullets.push(`Индекс ${scores.overall}/100 — ${level} городской профиль (${scores.total_places} мест на ${Number(scores.area_km2.toFixed(2))} км²).`)
  if (top) bullets.push(`Ядро инфраструктуры: ${top}.`)
  if (scores.avg_rating) bullets.push(`Средний рейтинг ★${scores.avg_rating} по картам.`)
  if (diff.available) bullets.push(diff.headline)

  const watchouts: string[] = []
  if (scores.closed_permanently) watchouts.push(`${scores.closed_permanently} точек закрыто навсегда — уже не в счёт.`)
  if (scores.closed_temporarily) watchouts.push(`${scores.closed_temporarily} временно не работают.`)
  if (scores.density < 15) watchouts.push('На карте отмечено мало мест. Проверьте пеший путь до магазина и остановки.')

  const gaps = findGaps(cats, scores)
  const recommendation = gaps.length
    ? `Мало мест в выборке: ${gaps.slice(0, 3).map((g) => g.category.toLowerCase()).join(', ')}.`
    : 'Проверьте пеший маршрут от дома до нужных мест.'

  const diffLine = diff.available ? ` ${diff.headline}` : ''
  return {
    headline: `${city || 'Район'}: индекс ${scores.overall}/100.${diffLine}`,
    bullets,
    watchouts,
    recommendation,
  }
}

/** Markdown без AI — если внешняя модель недоступна, отчёт всё равно есть. */
export function reportFallbackMarkdown(
  city: string,
  scores: Scores,
  cats: Record<string, number>,
  places: NormalizedPlace[],
  diff: SnapshotDiff,
): string {
  const brief = buildBrief(city, scores, cats, diff)
  const topRated = places
    .filter((p) => p.status === 'OPERATIONAL' && p.rating > 0)
    .sort((a, b) => b.rating - a.rating || b.reviews_count - a.reviews_count)
    .slice(0, 6)
  const closed = places.filter((p) => p.status === 'CLOSED_PERMANENTLY' || p.status === 'CLOSED_TEMPORARILY').slice(0, 6)
  const gaps = findGaps(cats, scores)

  let md = `## ${city || 'Район'}\n${brief.bullets[0]}\n`
  if (Object.keys(cats).length) md += '\n## Что есть рядом\n'
  for (const [k,v] of Object.entries(cats).slice(0,8)) md += `- ${k} — ${v}\n`
  if (topRated.length) md += '\n## Места с рейтингом\n'
  for (const p of topRated) md += `- **${p.name}** ★${p.rating} (${p.reviews_count} отзывов)\n`
  if (closed.length) md += '\n## Закрытые места\n'
  for (const p of closed) md += `- ${p.name} — ${p.status === 'CLOSED_PERMANENTLY' ? 'закрыто навсегда' : 'временно закрыто'}\n`
  if (brief.watchouts.length) md += '\n## На что обратить внимание\n'
  for (const w of brief.watchouts) md += `- ${w}\n`
  if (gaps.length) md += '\n## Чего может не хватать рядом\n'
  for (const g of gaps) md += `- ${g.category}: ${g.verdict}\n`
  if (diff.available && diff.headline) md += `\n## Что изменилось\n${diff.headline}\n`
  return md
}
