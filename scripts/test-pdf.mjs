/**
 * Тест сборки PDF-отчёта.
 *
 * Что проверяется по-настоящему, а не «на глаз»:
 *   - структура файла: у каждой страницы есть своё содержимое и своя картинка,
 *     /Kids перечисляет именно страницы, каталог указывает на дерево страниц;
 *   - xref: смещения объектов в таблице совпадают с их реальным положением;
 *   - каждая картинка это настоящий JPEG (маркеры SOI/EOI внутри потока);
 *   - страница рисует свою картинку: в потоке содержимого есть /Im0 Do,
 *     а ресурс Im0 ссылается на картинку именно этой страницы.
 *
 * Раньше браузер отдавал валидный по размеру, но пустой файл: страница
 * ссылалась сама на себя, картинка не рисовалась, и PDF-просмотрщик
 * показывал три белых листа. Этот тест ловит именно такую ошибку.
 *
 * Запуск: node scripts/test-pdf.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { JSDOM, VirtualConsole } from 'jsdom'

const root = process.cwd()
const html = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8')
const app = fs.readFileSync(path.join(root, 'frontend/js/app.js'), 'utf8')

const vc = new VirtualConsole()
const errors = []
vc.on('jsdomError', (e) => errors.push(e.message))
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
  runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://atlas.test/', virtualConsole: vc,
})
const { window } = dom
window.TextEncoder = TextEncoder
const d = window.document

const bounds = () => ({ getNorth: () => 1, getSouth: () => 0, getEast: () => 1, getWest: () => 0, isValid: () => true })
const layer = () => ({ addTo() { return this }, on() { return this }, remove() {}, bindTooltip() { return this }, bindPopup() { return this }, setLatLngs() {}, getBounds: bounds, clearLayers() {}, setStyle() {}, getLatLngs() { return [] }, eachLayer() {} })
window.L = {
  map() { const m = { setView() { return m }, removeLayer() {}, addLayer() {}, on() { return m }, getZoom: () => 13, fitBounds() {}, getBounds: bounds, eachLayer() {}, dragging: { disable() {}, enable() {} }, doubleClickZoom: { disable() {}, enable() {} }, addControl() {}, invalidateSize() {}, zoomIn() {}, zoomOut() {} }; return m },
  tileLayer: layer, control: { zoom: () => layer(), attribution: () => layer(), layers: () => layer() },
  Draw: { Polygon: function () { return {} }, Rectangle: function () { return {} }, Event: {} },
  FeatureGroup: function () { return layer() },
  circleMarker: layer, marker: layer, polygon: layer, rectangle: layer,
  latLngBounds: bounds, point: () => ({}), heatLayer: layer, GeoJSON: function () {},
  drawLocal: { draw: { toolbar: { buttons: {}, actions: {}, finish: {}, undo: {} }, handlers: { polygon: { tooltip: {} }, rectangle: { tooltip: {} } } }, edit: { toolbar: { buttons: {}, actions: {} }, handlers: { edit: { tooltip: {} }, remove: { tooltip: {} } } } },
  Control: { Draw: function () { return { _toolbars: { draw: { _modes: {} }, edit: { _modes: { edit: { handler: {} } } } }, addTo() {} } } },
  layerGroup: () => layer(), DomUtil: { create: () => d.createElement('div') }, DomEvent: { disableClickPropagation() {}, on() {}, stopPropagation() {} },
}
window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange() {}, signOut: async () => {} }, from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }) }) }) }
window.Chart = function () { this.destroy = () => {} }
window.fetch = async () => ({ ok: true, json: async () => ({ signed_in: false }), text: async () => '{}' })
window.SUPABASE_URL = 'x'; window.SUPABASE_KEY = 'k'

/* jsdom не рисует canvas, поэтому подменяем контекст на пустышку, а toDataURL
   отдаёт настоящий маленький JPEG: важно проверить упаковку, а не картинку. */
const context2d = new Proxy({}, {
  get: (t, prop) => {
    if (prop === 'measureText') return () => ({ width: 10 })
    if (prop === 'createLinearGradient') return () => ({ addColorStop() {} })
    if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) })
    if (typeof prop === 'string' && /^(fillStyle|strokeStyle|font|textAlign|textBaseline|lineWidth|globalAlpha|lineJoin|lineCap)$/.test(prop)) return ''
    return () => {}
  },
  set: () => true,
})
window.HTMLCanvasElement.prototype.getContext = () => context2d
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0), Buffer.from([0xff, 0xd9])])
window.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,' + JPEG.toString('base64')

window.localStorage.setItem('cp_lang','ru')
window.eval(fs.readFileSync('frontend/js/i18n.js','utf8')+'\n;Object.assign(window,{LANG,tr,trText,uiLocale})')
window.eval(fs.readFileSync('frontend/js/preferences.js','utf8'))
window.eval(app + '\n;window.__t = { pagesToPdf, buildReportPages, inspectPage, stateRef: () => state };')
await new Promise((r) => setTimeout(r, 200))

const state = window.__t.stateRef()
state.reportCache = [
  '# Отчёт по району', '',
  'Карта города — https://hoodmaps.com/prague-neighborhood-map',
  '## Сводка', 'Индекс 74 из 100, мест 39, площадь 0.27 км².', '',
  '- плотность 142 на км²', '- нет аптек', '- нет спортзала', '',
  '## Выводы', 'Район живой, но не хватает аптек и спорта. Люди приезжают за едой.',
].join('\n')
state.scores = { overall: 74, total_places: 39, area_km2: 0.27, avg_rating: 4.2, poi_density: 142 }
state.categories = { 'Еда': 16 }

const report = []
const check = (name, ok, extra = '') => report.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`)

check('app.js загрузился без ошибок', errors.length === 0, errors[0])

check('нет отдельной страницы без графиков',window.__t.buildReportPages().length===1)
state.pieChart = state.barChart = state.radarChart = new window.Chart()
for(const theme of ['white','dark','classic']){
 const pdf=window.__t.pagesToPdf(window.__t.buildReportPages(theme))
 check('ссылка на город в PDF · '+theme,Buffer.from(pdf).toString().includes('/URI (https://hoodmaps.com/prague-neighborhood-map)'))
}
const pages = window.__t.buildReportPages()
check('страницы отчёта собраны', pages.length >= 2, 'страниц: ' + pages.length)
const bytes = window.__t.pagesToPdf(pages)
const text = Buffer.from(bytes).toString('latin1')
check('файл начинается как PDF', text.startsWith('%PDF-1.4'))
check('файл оканчивается EOF', text.trimEnd().endsWith('%%EOF'))

/* Разбор объектов и проверка ссылок. */
const objects = new Map()
for (const m of text.matchAll(/(\d+) 0 obj\n([\s\S]*?)endobj\n/g)) {
  objects.set(Number(m[1]), m[2])
}
const catalogId = Number((text.match(/\/Root (\d+) 0 R/) || [])[1])
let treeId = 0
for (const [id, body] of objects) if (/\/Type \/Pages\b/.test(body)) treeId = id
const tree = objects.get(treeId) || ''
const kids = (tree.match(/\/Kids \[([^\]]*)\]/) || [])[1]?.match(/\d+(?= 0 R)/g)?.map(Number) || []

check('каталог указывает на дерево страниц', /\/Type \/Catalog/.test(objects.get(catalogId) || '') && /\/Pages \d+ 0 R/.test(objects.get(catalogId) || ''))
check('дерево страниц знает все страницы', kids.length === pages.length, `${kids.length} из ${pages.length}`)
check('в /Kids именно страницы', kids.every((id) => /\/Type \/Page\b/.test(objects.get(id) || '')), kids.join(', '))

let contentsOk = true
let imagesOk = true
let drawOk = true
const details = []
kids.forEach((pid) => {
  const page = objects.get(pid) || ''
  const contentRef = Number((page.match(/\/Contents (\d+) 0 R/) || [])[1])
  const imageRef = Number((page.match(/\/Im0 (\d+) 0 R/) || [])[1])
  const content = objects.get(contentRef) || ''
  const image = objects.get(imageRef) || ''
  if (!content || contentRef === pid) { contentsOk = false; details.push('стр. ' + pid + ' без содержимого') }
  if (!/\/Subtype \/Image/.test(image)) { imagesOk = false; details.push('стр. ' + pid + ' без картинки') }
  if (!/\/Im0 Do/.test(content)) { drawOk = false; details.push('стр. ' + pid + ' не рисует картинку') }
  if (!page.includes(`/Parent ${treeId} 0 R`)) { details.push('стр. ' + pid + ' не в дереве') }
})
check('у каждой страницы своё содержимое', contentsOk, details.join('; '))
check('у каждой страницы своя картинка', imagesOk, details.join('; '))
check('страница рисует картинку', drawOk, details.join('; '))

/* Картинки: внутри потоков настоящие JPEG, длина совпадает с /Length. */
let jpegOk = true
const imgDetails = []
objects.forEach((body, id) => {
  if (!/\/Subtype \/Image/.test(body)) return
  const len = Number((body.match(/\/Length (\d+)/) || [])[1])
  const start = body.indexOf('stream\n') + 7
  const end = body.lastIndexOf('\nendstream')
  const data = Buffer.from(body.slice(start, end), 'latin1')
  const isJpeg = data[0] === 0xff && data[1] === 0xd8 && data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9
  if (!isJpeg || data.length !== len) { jpegOk = false; imgDetails.push(`obj ${id}: ${data.length}/${len}`) }
})
check('картинки это JPEG с верной длиной', jpegOk, imgDetails.join('; '))

/* xref: смещения должны указывать на «N 0 obj». */
const xrefPos = Number((text.match(/startxref\n(\d+)/) || [])[1])
const xrefBlock = text.slice(xrefPos)
const entries = [...xrefBlock.matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]))
let xrefOk = entries.length === objects.size && entries.length > 0
const xrefDetails = []
entries.forEach((pos, i) => {
  const at = Buffer.from(bytes).slice(pos, pos + 12).toString('latin1')
  if (!new RegExp(`^${i + 1} 0 obj`).test(at)) { xrefOk = false; xrefDetails.push(`obj ${i + 1} @${pos}: "${at.slice(0, 10)}"`) }
})
check('таблица xref указывает на объекты', xrefOk, xrefDetails.slice(0, 3).join('; '))

/* Сохраняем файл для ручной проверки в PDF-просмотрщике. */
const outDir = path.join(root, '.tmp')
fs.mkdirSync(outDir, { recursive: true })
const outFile = path.join(outDir, 'report-test.pdf')
fs.writeFileSync(outFile, Buffer.from(bytes))
/* Проверка пустоты: на «пустом» холсте (только фон) страница должна
   считаться мёртвой, на «нарисованном» живой. Это защита от повторения
   истории с белыми листами. */
function fakeCanvas(colors) {
  const data = new Uint8ClampedArray(400 * 4)
  for (let i = 0; i < 400; i++) {
    const c = colors(i)
    data[i * 4] = c; data[i * 4 + 1] = c; data[i * 4 + 2] = c; data[i * 4 + 3] = 255
  }
  return { width: 20, height: 20, getContext: () => ({ getImageData: () => ({ data }) }) }
}
const blankVerdict = window.__t.inspectPage(fakeCanvas(() => 246))
const inkVerdict = window.__t.inspectPage(fakeCanvas(() => 20))
check('пустой лист распознаётся', blankVerdict.checked && blankVerdict.ok === false)
check('страница с текстом считается живой', inkVerdict.checked && inkVerdict.ok === true)

check('файл записан для просмотра', fs.statSync(outFile).size > 1000, outFile + ' ' + fs.statSync(outFile).size + ' байт')

console.log(report.join('\n'))
const failed = report.filter((r) => r.startsWith('FAIL'))
console.log('\nитог: ' + (report.length - failed.length) + '/' + report.length)
process.exit(failed.length ? 1 : 0)
