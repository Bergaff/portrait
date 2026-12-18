/**
 * Тесты границ районов из OpenStreetMap.
 * Сеть подменяется синтетическим ответом Overpass, поэтому тест проверяет
 * логику: подписи клеток именами, список районов, соседние кварталы,
 * кеш и поведение при недоступном Overpass.
 *
 * Запуск: npm run cf:bundle && node scripts/test-boundaries.mjs
 */

/* Проверка границ OSM без сети: подменяем fetch на синтетический ответ Overpass. */
import worker from '../worker/standalone.js'

const kv = new Map()
const env = {
  APP_VERSION: 'test',
  PORTRAIT_KV: {
    get: async (k) => (kv.has(k) ? kv.get(k) : null),
    put: async (k, v) => { kv.set(k, String(v)) },
    delete: async (k) => { kv.delete(k) },
  },
  DEMO_ANALYSIS: 'true',
}
const ctx = { waitUntil() {}, passThroughOnException() {} }

/* Два района и один квартал. Квадраты, чтобы проверка точки была очевидной. */
const square = (s, w, n, e) => [
  { lat: s, lon: w }, { lat: s, lon: e }, { lat: n, lon: e }, { lat: n, lon: w }, { lat: s, lon: w },
]
const overpass = {
  elements: [
    { type: 'relation', id: 1, tags: { boundary: 'administrative', admin_level: '8', name: 'Тверской' }, members: [{ type: 'way', role: 'outer', geometry: square(-8.52, 115.25, -8.50, 115.28) }] },
    { type: 'relation', id: 2, tags: { boundary: 'administrative', admin_level: '8', name: 'Арбат' }, members: [{ type: 'way', role: 'outer', geometry: square(-8.50, 115.25, -8.48, 115.28) }] },
    { type: 'way', id: 3, tags: { place: 'neighbourhood', name: 'Патриаршие' }, geometry: square(-8.512, 115.256, -8.504, 115.264) },
    { type: 'way', id: 4, tags: { place: 'neighbourhood', name: 'Соседний квартал' }, geometry: square(-8.500, 115.266, -8.492, 115.274) },
  ],
}
let calls = 0
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  if (String(url).includes('overpass')) {
    calls++
    return { ok: true, status: 200, json: async () => overpass, text: async () => JSON.stringify(overpass) }
  }
  return realFetch(url, init)
}

const call = (path, init) => worker.fetch(new Request('https://atlas.test' + path, init), env, ctx)
const report = []
const check = (n, ok, x = '') => report.push(`${ok ? 'ok  ' : 'FAIL'} ${n}${x ? ' :: ' + x : ''}`)

// сначала анализ области, чтобы появился снапшот
let r = await call('/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bbox: '-8.512,115.256,-8.500,115.268', categories: ['Еда', 'Спорт'] }) })
check('анализ области', r.status === 200, String(r.status))

r = await call('/api/districts?bbox=-8.512,115.256,-8.500,115.268')
const d = await r.json()
check('кварталы посчитались', r.status === 200 && d.cells.length > 0, String(d.cells?.length))
const named = d.cells.filter((c) => c.district || c.quarter)
check('клетки подписаны именами OSM', named.length > 0, named.slice(0, 2).map((c) => c.label).join(' | '))
check('район города определён', (d.summary.districts || []).length > 0, JSON.stringify(d.summary.districts))
check('квартал узнан', named.some((c) => c.quarter === 'Патриаршие'), named.map((c) => c.quarter).join(','))
check('источник границ указан', d.boundaries && d.boundaries.available === true && d.boundaries.source === 'osm-overpass', JSON.stringify(d.boundaries))
check('соседний квартал предложен', (d.summary.neighbors || []).some((n) => n.name === 'Соседний квартал'), JSON.stringify(d.summary.neighbors))

/* Второй запрос должен прийти из кеша: Overpass дёргаем один раз. */
const before = calls
r = await call('/api/districts?bbox=-8.512,115.256,-8.500,115.268')
const d2 = await r.json()
check('повтор идёт из кеша', calls === before && d2.boundaries.source === 'cache', d2.boundaries.source + ', обращений ' + calls)

/* Если Overpass недоступен, сетка всё равно считается. */
globalThis.fetch = async (url, init) => {
  if (String(url).includes('overpass')) throw new Error('network down')
  return realFetch(url, init)
}
r = await call('/api/districts?bbox=-8.60,115.10,-8.59,115.11')
const d3 = await r.json()
check('без OSM не падает', r.status === 200, String(r.status))
check('и объясняет почему', (d3.boundaries && d3.boundaries.available === false) || d3.note, JSON.stringify(d3.boundaries))

// A circle can touch a long edge without containing any polygon vertex.
const ring=square(-.02,-.02,.02,.02)
const features=[
  {type:'relation',tags:{name:'Район',boundary:'administrative'},members:[
    {type:'way',role:'outer',geometry:ring.slice(0,3)},
    {type:'way',role:'outer',geometry:ring.slice(2).reverse()},
    {type:'way',role:'inner',geometry:square(-.005,-.005,.005,.005)}
  ]},
  {type:'way',tags:{name:'ЖК Тест'},geometry:square(-.02,.003,.02,.004)},
  {type:'way',tags:{name:'Разрыв'},geometry:ring.slice(0,4)},
  {type:'node',tags:{name:'Без контура'},lat:.009,lon:0},
  {type:'node',tags:{name:'Угол за кругом'},lat:.01,lon:.01}
]
let outlines=0
globalThis.fetch=async()=>{outlines++;return Response.json({elements:features})}
const query='/api/areas?lat=0&lon=0'
const {items}=await (await call(query)).json()
check('внутренняя граница и разрезанный контур',Math.round(items.find(i=>i.name==='Район')?.meters)===556)
check('ЖК пересекает круг 400 м по ребру',items.some(i=>i.kind==='ЖК' && Math.round(i.meters)===334))
check('точка без вымышленного полигона',items.some(i=>i.name==='Без контура'&&!i.rings.length))
check('за кругом и незамкнутые контуры исключены',items.length===3)
await call('/api/areas?lat=0.0001&lon=0')
check('границы из общего кеша',outlines===1)
check('неверные координаты', (await call('/api/areas?lat=99&lon=0')).status===400)
globalThis.fetch = realFetch
console.log(report.join('\n'))
const failed = report.filter((x) => x.startsWith('FAIL'))
console.log('\nитог: ' + (report.length - failed.length) + '/' + report.length)
process.exit(failed.length ? 1 : 0)
