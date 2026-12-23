import { distanceMeters } from './area'
import { categoryOf } from './analysis'
import type { NormalizedPlace } from './places'

/* Three report sections built from map facts only: no AI call, no invented claims.
   A section or line without facts is left out. Every line is a phrase in frontend/js/i18n.js. */

const KINDS = {
  stop: ['bus_stop', 'tram_stop', 'subway_entrance', 'station'],
  food: ['supermarket', 'convenience', 'grocery', 'grocery_store'],
  pharmacy: ['pharmacy'],
  coffee: ['cafe', 'bakery'],
  eat: ['restaurant', 'cafe', 'fast_food'],
  dinner: ['restaurant'],
  bar: ['bar', 'pub', 'nightclub'],
  park: ['park'],
  play: ['playground'],
  school: ['school', 'kindergarten'],
  gym: ['gym', 'fitness_centre', 'sports_centre', 'swimming_pool'],
  clinic: ['clinic', 'doctors', 'hospital'],
} as const
type Kind = keyof typeof KINDS
type Spot = { name: string; m: number; score: number }
/** Courses are not schools a child goes to every day. */
const COURSE = /driving|language|dance|music|yoga|art school|cook|автошкол|язык|танц|музык|йог|fahrschule|sprachschule|tanz|musik|jazdy|językow|tańca/i

export type Facts = {
  spots: Record<Kind, Spot[]>
  /** The wider map answered, so "not marked on the map" is a fact and not a failed request. */
  mapKnown: boolean
  radius: number
  inHouse: number
  /** Text of the review section; its topics appear there only when visitors mention them. */
  reviews: string
}

const clean = (name: string) => name === 'Без названия' ? '' : name.replace(/[\r\n*#|·]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)

export function collectFacts(places: NormalizedPlace[], lat: number, lon: number, rest: Omit<Facts, 'spots'>): Facts {
  const spots = Object.fromEntries(Object.entries(KINDS).map(([kind, tags]) => {
    const found = places.filter(p => p.status !== 'CLOSED_PERMANENTLY' && p.status !== 'CLOSED_TEMPORARILY' &&
      p.types.some(t => (tags as readonly string[]).includes(t.toLowerCase().replace(/\s+/g, '_'))) &&
      !(kind === 'school' && COURSE.test(p.category + ' ' + p.name)))
      .map(p => ({ name: clean(p.name), m: Math.round(distanceMeters(lat, lon, p.lat, p.lon)),
        // Few reviews say little: pull the rating towards the usual 4.2.
        score: p.rating ? (p.rating * p.reviews_count + 84) / (p.reviews_count + 20) : 0 }))
      .sort((a, b) => a.m - b.m)
    return [kind, found]
  })) as Facts['spots']
  return { spots, ...rest }
}

const near = (f: Facts, kind: Kind, within: number) => f.spots[kind][0]?.m <= within
const within = (f: Facts, kind: Kind, m: number) => f.spots[kind].filter(s => s.m <= m).length
const mentioned = (f: Facts, topic: string) => f.reviews.includes('**' + topic + '.**')
const list = (title: string, lines: string[]) => lines.length ? '**' + title + '**\n' + lines.map(l => '- ' + l).join('\n') + '\n\n' : ''

/** Advantages and risks, the most telling first. */
function findings(f: Facts) {
  const s = f.spots
  const pros: string[] = [], cons: string[] = []

  if (near(f, 'food', 400)) pros.push(`Продукты рядом: до ближайшего магазина ${s.food[0].m} м.`)
  if (near(f, 'stop', 400)) pros.push(`Остановка рядом: до неё ${s.stop[0].m} м.`)
  if (near(f, 'park', 500)) pros.push(`Есть где гулять: до ближайшего парка ${s.park[0].m} м.`)
  if (near(f, 'pharmacy', 400)) pros.push(`Аптека рядом: до неё ${s.pharmacy[0].m} м.`)
  if (within(f, 'eat', 500) >= 10) pros.push(`Большой выбор кафе и ресторанов: ${within(f, 'eat', 500)} в пределах 500 м.`)
  if (near(f, 'school', 600)) pros.push(`Школа или детский сад недалеко: до ближайшего ${s.school[0].m} м.`)

  if (near(f, 'bar', 200)) cons.push(`Возможен шум вечером: ближайший бар или клуб в ${s.bar[0].m} м.`)
  else if (within(f, 'bar', 500) >= 5) cons.push(`Возможен шум вечером: баров и клубов в пределах 500 м — ${within(f, 'bar', 500)}.`)
  else if (mentioned(f, 'Шум и музыка')) cons.push('Посетители мест рядом упоминают шум или музыку.')
  if (mentioned(f, 'Стройка и ремонт')) cons.push('Посетители мест рядом упоминают стройку или ремонт.')
  if (f.reviews.includes('трудно найти свободное место')) cons.push('Посетители мест рядом жалуются на парковку.')
  for (const [kind, limit, far, none] of [
    ['food', 500, 'Далеко за продуктами', 'Продуктовые магазины'],
    ['stop', 600, 'Далеко до остановки', 'Остановки'],
    ['pharmacy', 700, 'Далеко до аптеки', 'Аптеки'],
  ] as const) {
    if (s[kind][0]?.m > limit) cons.push(`${far}: ближайший вариант в ${s[kind][0].m} м.`)
    else if (!s[kind].length && f.mapKnown) cons.push(`${none} в радиусе ${f.radius} м на карте не отмечены.`)
  }
  if (f.inHouse) cons.push(`В самом доме работают заведения: ${f.inHouse}. Возможны шум, запахи и доставка.`)
  if (mentioned(f, 'Запахи')) cons.push('Посетители мест рядом упоминают запахи.')
  return { pros: pros.slice(0, 3), cons: cons.slice(0, 3) }
}

/** After the free overview: one real finding in full and how many more the paid report has. */
export function teaser(f: Facts) {
  const { pros, cons } = findings(f)
  const all = [...cons, ...pros]
  return all.length ? { open: all[0], risk: cons.length > 0, more: all.length - 1 } : null
}

/** Up to three advantages, three risks and the people the place suits. */
export function briefSection(f: Facts): string {
  const { pros, cons } = findings(f), fits: string[] = []
  if (near(f, 'stop', 400) && near(f, 'food', 500)) fits.push('Тем, кто живёт без машины: остановка и продукты рядом.')
  if (near(f, 'school', 800) && (near(f, 'park', 600) || near(f, 'play', 600))) fits.push('Семье с детьми: рядом учёба и место для прогулок.')
  if (within(f, 'eat', 500) >= 10) fits.push('Тем, кто часто ест вне дома.')
  if (near(f, 'park', 400) && fits.length < 3) fits.push('Владельцам собак и тем, кто любит гулять.')

  const body = list('Плюсы', pros) + list('На что обратить внимание', cons) + list('Кому подойдёт', fits)
  return body ? '## Коротко о месте\n' + body : ''
}

/** What an ordinary day needs, with the nearest real place for each step. */
export function daySection(f: Facts): string {
  const used = new Set<string>()
  // The nearest named place; an unnamed one is still useful for a stop or a park.
  const pick = (kind: Kind, best = false): Spot | undefined => {
    const free = f.spots[kind].filter(s => !s.name || !used.has(s.name))
    const close = free.filter(s => s.m <= 500 && s.score > 0)
    const spot = best && close.length ? close.reduce((a, b) => b.score > a.score ? b : a) : free[0]
    if (spot?.name) used.add(spot.name)
    return spot
  }
  const line = (label: string, kind: Kind, best = false) => {
    const spot = pick(kind, best)
    return spot ? [label + ': ' + (spot.name ? spot.name + ' · ' : '') + spot.m + ' м'] : []
  }
  const morning = [...line('Кофе и выпечка', 'coffee'), ...line('Остановка', 'stop'), ...line('Школа или сад', 'school')]
  const day = [...line('Продукты', 'food'), ...line('Аптека', 'pharmacy'), ...line('Врач', 'clinic')]
  const evening = [...line('Ужин', 'dinner', true), ...line('Прогулка', 'park'), ...line('Спорт', 'gym')]
  if (morning.length + day.length + evening.length < 3) return ''
  const basics = (['stop', 'food', 'pharmacy'] as const).map(k => f.spots[k][0]?.m)
  const reach = basics.every(m => m !== undefined) ? `Остановка, продукты и аптека — всё в пределах ${Math.max(...basics as number[])} м от дома. ` : ''
  return '## Обычный день пешком\n' + reach + 'Расстояния по прямой, реальный путь длиннее.\n\n' +
    list('Утро', morning) + list('День', day) + list('Вечер', evening)
}

/** A list to go through at the viewing: this address first, then what every home needs. */
export function viewingChecklist(f: Facts): string {
  const { bar, stop } = f.spots, lines: string[] = []
  if (near(f, 'bar', 300)) lines.push(`Вернитесь к дому в пятницу после 22:00: бар или клуб в ${bar[0].m} м.`)
  else lines.push('Вернитесь к дому вечером, когда соседи уже дома.')
  if (f.inHouse) lines.push('Спросите, до какого часа работают заведения в доме, где у них вытяжка и куда приезжает доставка.')
  if (stop[0] && stop[0].m >= 30) lines.push('Пройдите от остановки до подъезда с часами в руках.')
  lines.push(
    'Закройте окна в спальне и минуту послушайте.',
    'Определите по компасу, куда выходят окна.',
    'Включите воду на кухне и в ванной: проверьте напор и как быстро идёт горячая.',
    'Осмотрите углы, откосы и потолок в ванной: нет ли плесени и следов протечек.',
    'Проверьте мобильную связь в каждой комнате.',
    'Попросите счета за отопление и коммунальные услуги за зимний месяц.',
    'Уточните, где можно парковаться и сколько это стоит.',
    'Сфотографируйте счётчики и дефекты до подписания договора.')
  return '## Чек-лист для просмотра\n' + lines.map(l => '- ' + l).join('\n') + '\n\n'
}

/** The report lists the best-supported ratings by category; the raw order was the order of scraping. */
export function ratedPlaces(places: NormalizedPlace[], lat: number, lon: number): string {
  const groups = new Map<string, NormalizedPlace[]>()
  for (const p of places) {
    if (!p.rating || p.status === 'CLOSED_PERMANENTLY') continue
    const c = categoryOf(p)
    groups.set(c, [...(groups.get(c) || []), p])
  }
  // A few reviews say little: pull such ratings towards the usual 4.2.
  const trust = (p: NormalizedPlace) => (p.rating * p.reviews_count + 4.2 * 20) / (p.reviews_count + 20)
  return [...groups].sort((a, b) => b[1].length - a[1].length).map(([name, list]) => '**' + name + '**\n' +
    list.sort((a, b) => trust(b) - trust(a)).slice(0, 6).map(p => '- ' + p.name + ' — ' + (p.category || 'другое') +
      ' · ★ ' + p.rating + (p.reviews_count ? ' · ' + p.reviews_count + ' отз.' : '') +
      ' · ' + Math.round(distanceMeters(lat, lon, p.lat, p.lon)) + ' м' +
      (p.status === 'CLOSED_TEMPORARILY' ? ' · временно закрыто' : '')).join('\n')).join('\n\n')
}
