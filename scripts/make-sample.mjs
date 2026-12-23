// Builds frontend/sample.json with the code of a real report, so the example shows exactly
// what is sold. The address and every business are invented: npm run sample
import fs from 'node:fs'
import { buildSync } from 'esbuild'

const { outputFiles } = buildSync({ stdin: { resolveDir: 'worker', loader: 'ts', contents: `
  export * from './insights'
  export { calculateScores, countCategories, categoryOf } from './analysis'
  export { reviewReport, sunParagraph } from './rental-report'` }, bundle: true, format: 'esm', write: false })
const w = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

const LAT = 52.2, LON = 21, R = 800
let seed = 7
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
const at = (m, angle = random() * 6.283) => ({ lat: LAT + m * Math.cos(angle) / 111195, lon: LON + m * Math.sin(angle) / 111195 / Math.cos(LAT * Math.PI / 180) })
const spot = (type, m, name = 'Без названия', category = '', rating = 0, reviews = 0, hits) => ({
  id: name + m, name, category, types: [type], rating, reviews_count: reviews, status: 'OPERATIONAL', ...at(m),
  reviewStats: hits && { count: 3, parkingTrouble: false, hits } })
const named = [
  spot('bakery', 6, 'Bakery Kornfeld', 'Пекарня', 4.7, 312, [1, 0, 0, 0, 0, 0]),
  spot('dentist', 8, 'Dental Studio Alba', 'Стоматология', 4.8, 96, [0, 0, 1, 0, 0, 0]),
  spot('cafe', 64, 'Café Lindenblatt', 'Кафе', 4.8, 641, [1, 0, 0, 0, 0, 1]),
  spot('supermarket', 92, 'Nordmarkt', 'Супермаркет', 4.2, 870, [0, 1, 0, 0, 1, 0]),
  spot('pharmacy', 135, 'Pharmacy Salvia', 'Аптека', 4.6, 118, [0, 0, 1, 0, 0, 0]),
  spot('bus_stop', 148, 'Linden Square'),
  spot('bar', 176, 'Bar Kompass', 'Бар', 4.5, 508, [2, 0, 0, 0, 0, 0]),
  spot('restaurant', 210, 'Bistro Olivia', 'Ресторан', 4.7, 932, [1, 1, 0, 0, 0, 0]),
  spot('park', 320, 'Mill Park', 'Парк', 4.8, 1240, [0, 0, 0, 0, 0, 2]),
  spot('restaurant', 340, 'Trattoria Piccolina', 'Ресторан', 4.6, 415, [0, 0, 0, 0, 1, 0]),
  spot('kindergarten', 410, 'Kindergarten Sunflower'),
  spot('fitness_centre', 455, 'Gym Atlas', 'Спортзал', 4.4, 263, [0, 1, 0, 0, 0, 0]),
  spot('clinic', 480, 'Clinic Meridian', 'Клиника', 4.3, 187, [0, 0, 1, 0, 0, 0]),
  spot('school', 520, 'Riverside School'),
  spot('cinema', 610, 'Cinema Orion', 'Кинотеатр', 4.6, 720, [0, 0, 1, 0, 0, 0]),
  spot('supermarket', 640, 'Market Hall 8', 'Супермаркет', 4.5, 1530, [0, 0, 0, 0, 0, 0]),
]
const rest = Object.entries({ cafe: 19, restaurant: 22, fast_food: 7, bar: 4, convenience: 9, clothes: 14, books: 3, florist: 4, hairdresser: 13, beauty: 6,
  pharmacy: 4, dentist: 5, doctors: 4, bus_stop: 9, tram_stop: 3, playground: 6, park: 1, school: 1, library: 1, fitness_centre: 2, bank: 5, post_office: 1 })
  .flatMap(([type, n]) => Array.from({ length: n }, () => spot(type, 230 + Math.sqrt(random()) * 560)))
const places = [...named, ...rest]
const bbox = { south: LAT - R / 111195, north: LAT + R / 111195, west: LON - .01175, east: LON + .01175 }
const scores = w.calculateScores(places, bbox, false, Math.PI * .64), categories = w.countCategories(places)
const rated = named.filter(p => p.rating), reviews = w.reviewReport(rated)
const groups = new Map()
for (const p of rated) groups.set(w.categoryOf(p), [...(groups.get(w.categoryOf(p)) || []), p.rating])
const facts = w.collectFacts(places, LAT, LON, { mapKnown: true, inHouse: 2, reviews, radius: R })
const ratings = [...groups].sort((a, b) => b[1].length - a[1].length)
  .map(([c, v]) => '- ' + c + ' — ★ ' + (v.reduce((a, b) => a + b) / v.length).toFixed(1).replace('.', ',') + ' из 5').join('\n')
const report = (w.briefSection(facts) + '## Заведения в самом доме\n- Bakery Kornfeld\n- Dental Studio Alba\n\n' +
  '## Что есть вокруг дома\nНа карте отмечено ' + places.length + ' объектов. Плотность — ' + scores.poi_density + ' на км².\n\n' + reviews +
  '## Средние оценки по категориям\n' + ratings + '\n\n' + w.sunParagraph(bbox).replace('**Солнце.** ', '## Солнце\n') + w.daySection(facts) +
  '## Что проверить перед арендой\n{{AI}}\n\n' + w.viewingChecklist(facts) + '## Лучшие места рядом по отзывам\n' + w.ratedPlaces(rated, LAT, LON)).trim()

// This part of a real report is written by AI in the language of the interface.
const ai = {
  ru: '**Окна и бар.** До бара по прямой 176 м. Посмотрите квартиру в пятницу вечером, откройте окно в спальне и послушайте улицу. Если окна выходят во двор, сравните шум с обеих сторон дома.\n\n**Пекарня внизу.** Она работает в самом доме. Спросите у соседей, во сколько приезжает доставка и слышна ли по утрам вентиляция. Для квартиры на втором этаже это важнее всего.',
  en: '**Windows and the bar.** The bar is 176 m away in a straight line. See the flat on a Friday evening, open the bedroom window and listen to the street. If some windows face the courtyard, compare the noise on both sides.\n\n**The bakery downstairs.** It is in the building itself. Ask the neighbours when deliveries arrive and whether the ventilation can be heard in the morning. This matters most for a first-floor flat.',
  de: '**Fenster und Bar.** Die Bar liegt 176 m Luftlinie entfernt. Besichtigen Sie die Wohnung an einem Freitagabend, öffnen Sie das Schlafzimmerfenster und hören Sie auf die Straße. Gehen Fenster zum Hof, vergleichen Sie den Lärm auf beiden Seiten.\n\n**Die Bäckerei im Haus.** Fragen Sie die Nachbarn, wann geliefert wird und ob man morgens die Lüftung hört. Für eine Wohnung im ersten Stock ist das am wichtigsten.',
}
fs.writeFileSync('frontend/sample.json', JSON.stringify({ name: 'Linden Street 12', radius: R, scores, categories, report, ai }, null, 1) + '\n')
console.log(report)
