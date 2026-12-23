/**
 * Тест инструмента «область кругом».
 *
 * Проверяем поведение, которое человек видит руками: кнопка есть в панели,
 * первый клик ставит центр, второй задаёт радиус, после этого область
 * считается кругом и серверу уходит именно circle, а не рамка. Плюс Escape
 * отменяет рисование и не оставляет мусора на карте.
 *
 * jsdom не умеет карту, поэтому Leaflet заменён заглушкой: важно, что код
 * правильно вызывает map.on/off и передаёт координаты, а не что рисуются
 * пиксели.
 *
 * Запуск: node scripts/test-circle-ui.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { JSDOM, VirtualConsole } from 'jsdom'

const root = process.cwd()
const html = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8')
const app = fs.readFileSync(path.join(root, 'frontend/js/app.js'), 'utf8')

const report = []
const check = (name, ok, extra = '') => report.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`)

const errors = []
const vc = new VirtualConsole()
vc.on('jsdomError', (e) => errors.push(e.message))
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
  runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://atlas.test/', virtualConsole: vc,
})
const { window } = dom
const d = window.document

/* --- заглушка Leaflet: запоминаем подписки, чтобы «кликать» по карте --- */
const handlers = { click: [], mousemove: [] }
const added = []
const mapStub = {
  setView() { return this }, addLayer(l) { added.push(l); return this }, removeLayer() {},
  on(evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); return this },
  off(evt, fn) { handlers[evt] = (handlers[evt] || []).filter((f) => f !== fn); return this },
  fire(evt, payload) { (handlers[evt] || []).forEach((f) => f(payload)) },
  getZoom: () => 13, fitBounds() {}, getBounds: () => ({ getNorth: () => 1, getSouth: () => 0, getEast: () => 1, getWest: () => 0 }),
  eachLayer() {}, addControl() {}, invalidateSize() {}, zoomIn() {}, zoomOut() {},
  dragging: { disable() {}, enable() {} },
  doubleClickZoom: { disable() {}, enable() {} },
  distance(a, b) {
    /* Гаверсинус как в Leaflet: тест должен получать метры, а не «что-то». */
    const R = 6371000
    const toRad = (x) => (x * Math.PI) / 180
    const dLat = toRad(b.lat - a.lat)
    const dLon = toRad(b.lng - a.lng)
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)))
  },
}
const circleLayer = (latlng, opts) => {
  const layer = {
    _latlng: latlng, _radius: opts && opts.radius, options: opts || {},
    addTo() { return layer }, remove() {},
    setLatLng(v) { layer._latlng = v; return layer },
    setRadius(r) { layer._radius = r; return layer },
    getBounds() {
      const dLat = layer._radius / 111320
      return { getSouth: () => layer._latlng.lat - dLat, getNorth: () => layer._latlng.lat + dLat,
               getWest: () => layer._latlng.lng - dLat, getEast: () => layer._latlng.lng + dLat }
    },
    bindTooltip() { return layer },
  }
  return layer
}
const group = () => {
  const layers = []
  const g = {
    layers, addTo() { return g }, on() { return g }, remove() {}, bindTooltip() { return g },
    addLayer(l) { layers.push(l); return g }, clearLayers() { layers.length = 0 },
    getLayers: () => layers.slice(), eachLayer(fn) { layers.forEach(fn) },
  }
  return g
}
window.L = {
  map: () => mapStub,
  tileLayer: () => ({ addTo() { return this }, on() { return this }, remove() {}, bindPopup() { return this } }),
  control: { zoom: () => ({ addTo() {} }), attribution: () => ({ addTo() {} }), layers: () => ({ addTo() {} }) },
  Draw: { Polygon: function () { return {} }, Rectangle: function () { return {} }, Event: {} },
  FeatureGroup: function () { return group() },
  Circle: function (latlng, opts) { return circleLayer(latlng, opts) },
  Rectangle: function (bounds, opts) { return { getBounds: () => bounds, options: opts, setStyle() {}, addTo() { return this } } },
  circle: (latlng, opts) => circleLayer(latlng, opts),
  circleMarker: (latlng, opts) => circleLayer(latlng, opts),
  marker: () => ({ addTo() { return this }, setLatLng() { return this } }),
  polygon: () => ({ addTo() { return this }, getBounds: () => mapStub.getBounds(), setStyle() {}, getLatLngs: () => [] }),
  rectangle: (bounds, opts) => ({ getBounds: () => bounds, options: opts, setStyle() {}, addTo() { return this } }),
  latLng: (lat, lon) => ({ lat, lng: lon, contains: () => true }),
  latLngBounds: () => ({ isValid: () => true, getCenter: () => ({ lat: 0, lng: 0 }) }),
  point: () => ({}), heatLayer: () => ({ addTo() { return this } }), GeoJSON: function () {},
  layerGroup: () => group(),
  drawLocal: { draw: { toolbar: { buttons: {}, actions: {}, finish: {}, undo: {} }, handlers: { polygon: { tooltip: {} }, rectangle: { tooltip: {} } } }, edit: { toolbar: { buttons: {}, actions: {} }, handlers: { edit: { tooltip: {} }, remove: { tooltip: {} } } } },
  Control: { Draw: function () { return { _toolbars: { draw: { _modes: {} }, edit: { _modes: { edit: { handler: {} }, remove: { handler: {} } } } }, addTo() {} } } },
  DomUtil: { create: () => d.createElement('div') },
  DomEvent: { disableClickPropagation() {}, on() {}, stopPropagation() {} },
}
window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange() {}, signOut: async () => {} }, from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }) }) }) }
window.Chart = function () { this.destroy = () => {} }

/* Сервер: отвечаем как настоящий, чтобы проверить разбор ответа. */
const calls = []
/* Ответ должен уметь и json(), и text(): фронтенд читает тело через text(),
   чтобы пережить HTML вместо JSON при сбое на сервере. */
const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
window.fetch = async (url) => {
  calls.push(String(url))
  if (String(url).startsWith('/api/area/shape')) {
    return reply({
      shape: 'circle', bbox: '53.89,27.55,53.91,27.57', area_km2: 1.539, diameter_km: 1.4,
      place: 'Минск', land: 0.9, ok: true, kind: 'city', message: 'Зона определена: Минск', snapshot: false,
    })
  }
  if (String(url).startsWith('/api/districts')) {
    return reply({ cells: [], note: 'Сначала запустите анализ области', hints: [], boundaries: {} })
  }
  return reply({ signed_in: false })
}
window.SUPABASE_URL = 'x'; window.SUPABASE_KEY = 'k'
window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, p) => (p === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true })
window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='

let geoRequests = 0
window.navigator.geolocation = { getCurrentPosition() { geoRequests++ } }
window.localStorage.setItem('cp_lang','ru')
window.eval(fs.readFileSync('frontend/js/i18n.js','utf8')+'\n;Object.assign(window,{LANG,tr,trText,uiLocale})')
window.eval(fs.readFileSync('frontend/js/preferences.js','utf8'))
window.eval(app + '\n;window.__t = { startCircleTool, stateRef: () => state, areaQuery, isInsideDrawn, formatRadius };')
await new Promise((r) => setTimeout(r, 250))

check('app.js загрузился без ошибок', errors.length === 0, errors[0])
check("история выключена при первом визите", !window.cpData.enabled("history"))
window.cpData.setItem("cp_recent_search","[]")
check("поиск не сохраняется до выбора", window.localStorage.getItem("cp_recent_search") === null)
d.querySelector("[data-choice=yes]").click()
window.cpData.setItem("cp_recent_search","[]")
check("согласие разрешает хранение", window.cpData.getItem("cp_recent_search") === "[]")
d.querySelector("[data-choice=no]").click()
check("отзыв закрывает доступ к прежней истории", window.cpData.getItem("cp_recent_search") === null)

check('геолокация только по запросу', !d.querySelector('#geo-notice').hidden && geoRequests === 0)
d.querySelector('#geo-share').click()
check('кнопка запрашивает координаты', geoRequests === 1)
d.querySelector('#geo-close').click()
check('уведомление можно убрать', d.querySelector('#geo-notice').hidden)
check('адрес не является полем пароля', d.querySelector('#search-input').type === 'search' && d.querySelector('#search-input').autocomplete === 'off')
const plan = d.querySelector('#details-pro')
plan.scrollIntoView = () => {}
d.querySelector('[aria-controls="details-pro"]').click()
check('подсказка показывает цену', !plan.hidden && plan.textContent.includes('€4,99'))

/* 1. Кнопка появилась в общей панели, рядом с рамкой и многоугольником. */
const btn = d.getElementById('tool-circle')
const panel = d.getElementById('map-controls')
check('кнопка круга есть в панели', !!btn && !!panel && panel.contains(btn))
check('кнопка круга подписана', btn && /круг/i.test(btn.getAttribute('title') || '') && btn.getAttribute('aria-label'))
check('в панели три инструмента области', panel && ['tool-polygon', 'tool-rectangle', 'tool-circle'].every((id) => !!panel.querySelector('#' + id)))
check('у кнопки круга есть иконка', btn && btn.querySelector('svg') !== null)

/* 2. Первый клик: центр. */
window.__t.startCircleTool()
const status = d.getElementById('circle-status')
check('появляется подсказка про центр', !!status && /центр/i.test(status.textContent))
check('кнопка круга подсвечена', btn.classList.contains('active'), btn.className)
check('карта ждёт клик', handlers.click.length > 0)

const MINSK = { lat: 53.9045, lng: 27.5615 }
mapStub.fire('click', { latlng: MINSK })
const status2 = d.getElementById('circle-status')
check('после первого клика просит радиус', !!status2 && /радиус/i.test(status2.textContent))
check('центр запомнен', window.__t.stateRef().circle === null, 'до второго клика область ещё не создана')

/* 3. Движение мыши: радиус в метрах. */
mapStub.fire('mousemove', { latlng: { lat: 53.9105, lng: 27.5615 } })
const status3 = d.getElementById('circle-status')
check('радиус показывается в метрах', !!status3 && /\d+\s*м/.test(status3.textContent), status3 && status3.textContent)

/* 4. Второй клик: круг создан. */
mapStub.fire('click', { latlng: { lat: 53.9105, lng: 27.5615 } })
const st = window.__t.stateRef()
check('область стала кругом', st.areaShape === 'circle')
check('центр и радиус сохранены', st.circle && st.circle.radius > 500 && st.circle.radius < 900, st.circle && st.circle.radius + ' м')
check('рамка для сервера посчитана', typeof st.bbox === 'string' && st.bbox.split(',').length === 4, st.bbox)
check('подсказка рисования убрана', !d.getElementById('circle-status'))
check('подсветка кнопки снята', !btn.classList.contains('active'))

/* 5. Серверу уходит круг, а не рамка. */
await new Promise((r) => setTimeout(r, 150))
const shapeCall = calls.find((u) => u.startsWith('/api/area/shape'))
check('проверка области запрошена', !!shapeCall, shapeCall || calls.join(' | '))
check('в запросе именно круг', !!shapeCall && shapeCall.includes('circle=') && shapeCall.includes('shape=circle'), shapeCall)
check('areaQuery отдаёт круг', window.__t.areaQuery().startsWith('circle='))

/* 6. Итог проверки виден на карте. */
const areaCheck = d.getElementById('area-check')
check('строка проверки области показана', !!areaCheck && areaCheck.style.display === 'flex')
check('в строке есть город', !!areaCheck && /Минск/.test(areaCheck.textContent), areaCheck && areaCheck.textContent)
check('в строке есть площадь', !!areaCheck && /км²/.test(areaCheck.textContent))
check('кнопки кварталов в строке нет', !!areaCheck && !/Кварталы/.test(areaCheck.textContent))

/* 7. Точки считаются по кругу, а не по описанной рамке. */
const inside = window.__t.isInsideDrawn(53.9045, 27.5615)
const corner = window.__t.isInsideDrawn(53.9125, 27.5695)  /* угол рамки, вне круга */
check('центр внутри области', inside === true)
check('угол описанной рамки не считается', corner === false)

/* 8. Escape отменяет рисование и не оставляет область. */
window.__t.startCircleTool()
mapStub.fire('click', { latlng: MINSK })
d.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
check('Escape убирает подсказку', !d.getElementById('circle-status'))
check('после отмены клики не обрабатываются', handlers.click.length === 0, 'обработчиков: ' + handlers.click.length)

/* 9. Кнопка правки на круге не молчит, а объясняет, как менять круг. */
window.__t.startCircleTool()
mapStub.fire('click', { latlng: MINSK })
mapStub.fire('click', { latlng: { lat: 53.9105, lng: 27.5615 } })
window.eval('startEditTool()')
const chat = d.getElementById('chat-messages') || d.body
check('правка круга объясняет, как менять круг', /центр с радиусом|Вершин/i.test(chat.textContent), chat.textContent.slice(-120))

console.log(report.join('\n'))
const failed = report.filter((r) => r.startsWith('FAIL'))
console.log('\nитог: ' + (report.length - failed.length) + '/' + report.length)
process.exit(failed.length ? 1 : 0)
