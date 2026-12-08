/**
 * Тест области-круга.
 *
 * Круг это не только рисование: сервер должен понимать `circle=lat,lon,r`,
 * считать площадь как πr², отбрасывать точки и клетки кварталов за пределами
 * радиуса. Если этого не проверить, круг на карте будет, а расчёт пойдёт по
 * описанной рамке, и в кварталы попадут места из соседнего района.
 *
 * Запуск: node scripts/test-circle.mjs
 */
import worker from '../worker/standalone.js'

const report = []
const check = (name, ok, extra = '') => report.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`)

/* Поддельный KV: те же методы, что у Cloudflare, без сети. */
function fakeKv() {
  const store = new Map()
  return {
    async get(key) { return store.has(key) ? store.get(key) : null },
    async put(key, value) { store.set(key, value) },
    async delete(key) { store.delete(key) },
    _store: store,
  }
}

const env = {
  PORTRAIT_KV: fakeKv(),
  APP_VERSION: '2.6.0-test',
  DEMO_ANALYSIS: 'true',
  APIFY_TOKEN: '',
  GOOGLE_PLACES_API_KEY: '',
}

/* Координаты Убуда: демо-данные ставятся только рядом с ним, поэтому
   проверки «точки внутри круга» делаем на них, а не на пустом городе. */
const MINSK = { lat: -8.5069, lon: 115.2625 }

async function get(path) {
  const res = await worker.fetch(new Request('https://atlas.test' + path), env, {})
  let body = null
  try { body = await res.json() } catch (e) { body = null }
  return { status: res.status, body }
}

/* --- разбор формы и площадь --- */
const r1 = await get(`/api/area/shape?circle=${MINSK.lat},${MINSK.lon},700&shape=circle`)
check('круг принят сервером', r1.status === 200, 'статус ' + r1.status)
check('ответ называет форму кругом', r1.body && r1.body.shape === 'circle')
check('диаметр в ответе', r1.body && r1.body.diameter_km === 1.4, String(r1.body && r1.body.diameter_km))
/* πr² при r = 700 м это 1.539 км²; рамка вокруг того же круга была бы 1.96 км². */
check('площадь круга это πr²', r1.body && Math.abs(r1.body.area_km2 - 1.539) < 0.01, String(r1.body && r1.body.area_km2))
check('рамка для круга шире круга по площади', r1.body && (() => {
  const [s, w, n, e] = r1.body.bbox.split(',').map(Number)
  const boxKm2 = (n - s) * 111.32 * (e - w) * 111.32 * Math.cos((MINSK.lat * Math.PI) / 180)
  return boxKm2 > r1.body.area_km2
})())

const r2 = await get(`/api/area/shape?bbox=-8.515,115.255,-8.500,115.270`)
check('рамка по-прежнему работает', r2.status === 200 && r2.body.shape === 'bbox')

const r3 = await get(`/api/area/shape?circle=${MINSK.lat},${MINSK.lon},9000&shape=circle`)
check('слишком большой круг не принимается', r3.status === 400, 'статус ' + r3.status)

const r4 = await get(`/api/area/shape?circle=${MINSK.lat},${MINSK.lon},5&shape=circle`)
check('слишком маленький круг не принимается', r4.status === 400)

const r5 = await get(`/api/area/shape?circle=abc`)
check('мусор в circle не принимается', r5.status === 400)

/* --- анализ: точки за пределами круга не должны попасть в метрики --- */
/* Демо-анализ даёт точки вокруг центра. Берём маленький радиус и проверяем,
   что количество мест меньше, чем без круга: часть отсекается. */
const whole = await get(`/api/districts?bbox=-8.5150,115.2550,-8.5000,115.2700`)
/* Сначала анализ круга: кварталы считаются по слепку, и без анализа их нет. */
await worker.fetch(new Request('https://atlas.test/api/analyze', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ circle: { lat: MINSK.lat, lon: MINSK.lon, radius: 400 }, shape: 'circle', categories: ['Еда'] }),
}), Object.assign({}, env, { PORTRAIT_KV: env.PORTRAIT_KV }), {})
const circle = await get(`/api/districts?circle=${MINSK.lat},${MINSK.lon},300&shape=circle`)
check('кварталы по кругу отвечают', circle.status === 200, 'статус ' + circle.status)
check('в отчёте помечена форма', circle.body && circle.body.shape === 'circle')
check('в отчёте площадь круга', circle.body && Math.abs(circle.body.area_km2 - 0.283) < 0.01, String(circle.body && circle.body.area_km2))
check('кварталы круга посчитались', (circle.body.cells || []).length > 0, 'клеток: ' + (circle.body.cells || []).length)
check('рамка без анализа честно пустая', (whole.body.cells || []).length === 0 && whole.body.note)
check('все клетки круга внутри радиуса', (circle.body.cells || []).every((c) => {
  const R = 6371000
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(c.center.lat - MINSK.lat)
  const dLon = toRad(c.center.lon - MINSK.lon)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(MINSK.lat)) * Math.cos(toRad(c.center.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) <= 300 + 1
}), (circle.body.cells || []).map((c) => c.label).join(', '))

/* --- анализ по кругу: тело запроса, а не только строка --- */
const analyze = await worker.fetch(new Request('https://atlas.test/api/analyze', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ circle: { lat: MINSK.lat, lon: MINSK.lon, radius: 800 }, shape: 'circle', categories: ['Еда'] }),
}), env, {})
const analyzed = await analyze.json().catch(() => null)
check('анализ понимает круг в теле', analyze.status === 200, 'статус ' + analyze.status)
check('анализ помечает круг', analyzed && analyzed.area && analyzed.area.shape === 'circle')
check('анализ отдаёт параметры круга', analyzed && analyzed.area && analyzed.area.circle && analyzed.area.circle.radius === 800)
/* Отсечение работает даже на свежем слепке: сообщение о разнице появляется
   не всегда (слепок мог быть собран по этому же кругу), а вот лишние точки
   из углов рамки не должны попадать в ответ. */
const boxOnly = (analyzed && analyzed.organizations || []).filter((o) => {
  const R = 6371000
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(o.lat - MINSK.lat)
  const dLon = toRad(o.lon - MINSK.lon)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(MINSK.lat)) * Math.cos(toRad(o.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) > 800 + 5
})
check('за пределами круга мест не осталось', boxOnly.length === 0, 'лишних: ' + boxOnly.length)
check('все места анализа внутри круга', analyzed && (analyzed.organizations || []).every((o) => {
  if (!o.lat || !o.lon) return true
  const R = 6371000
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(o.lat - MINSK.lat)
  const dLon = toRad(o.lon - MINSK.lon)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(MINSK.lat)) * Math.cos(toRad(o.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) <= 800 + 5
}), 'всего ' + ((analyzed && analyzed.organizations) || []).length)

/* --- рамка через тот же вход остаётся рабочей --- */
const analyzeBox = await worker.fetch(new Request('https://atlas.test/api/analyze', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ bbox: '-8.5120,115.2580,-8.5020,115.2680', categories: ['Еда'] }),
}), env, {})
const analyzedBox = await analyzeBox.json().catch(() => null)
check('анализ рамкой не сломан', analyzeBox.status === 200 && analyzedBox && analyzedBox.area && analyzedBox.area.shape === 'bbox')

console.log(report.join('\n'))
const failed = report.filter((r) => r.startsWith('FAIL'))
console.log('\nитог: ' + (report.length - failed.length) + '/' + report.length)
process.exit(failed.length ? 1 : 0)
