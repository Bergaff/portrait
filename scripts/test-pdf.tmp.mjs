import fs from 'node:fs'
import { JSDOM, VirtualConsole } from 'jsdom'
const html = fs.readFileSync('/home/user/portrait/frontend/index.html','utf8')
const app = fs.readFileSync('/home/user/portrait/frontend/js/app.js','utf8')
const vc = new VirtualConsole(); const errs=[]; vc.on('jsdomError', e=>errs.push(e.message))
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g,''), { runScripts:'outside-only', pretendToBeVisual:true, url:'https://atlas.test/', virtualConsole: vc })
const { window } = dom, d = window.document
window.L = { map(){const m={setView(){return m},removeLayer(){},addLayer(){},on(){return m},getZoom:()=>13,fitBounds(){},getBounds:()=>({getNorth:()=>1,getSouth:()=>0,getEast:()=>1,getWest:()=>0}),eachLayer(){},dragging:{disable(){},enable(){}},doubleClickZoom:{disable(){},enable(){}},addControl(){},invalidateSize(){},zoomIn(){},zoomOut(){}};return m},
 tileLayer:()=>({addTo(){return this},on(){return this},remove(){},bindPopup(){return this}}), control:{zoom:()=>({addTo(){}}),attribution:()=>({addTo(){}}),layers:()=>({addTo(){}})},
 Draw:{Polygon:function(){return{}},Rectangle:function(){return{}},Event:{}},
 FeatureGroup:function(){return{addTo(){},clearLayers(){},addLayer(){},eachLayer(){},getLayers:()=>[]}},
 circleMarker:()=>({addTo(){}}), marker:()=>({addTo(){}}), polygon:()=>({addTo(){}}), rectangle:()=>({addTo(){}}),
 latLngBounds:()=>({isValid:()=>true}), point:()=>({}), heatLayer:()=>({addTo(){}}), GeoJSON:function(){},
 drawLocal:{draw:{toolbar:{buttons:{},actions:{},finish:{},undo:{}},handlers:{polygon:{tooltip:{}},rectangle:{tooltip:{}}}},edit:{toolbar:{buttons:{},actions:{}},handlers:{edit:{tooltip:{}},remove:{tooltip:{}}}}},
 Control:{Draw:function(){return{_toolbars:{draw:{_modes:{}},edit:{_modes:{edit:{handler:{}}}}},addTo(){}}}},
 layerGroup:()=>({addLayer(){},addTo(){}}), DomUtil:{create:()=>d.createElement('div')}, DomEvent:{disableClickPropagation(){},on(){},stopPropagation(){}} }
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){},signOut:async()=>{}},from:()=>({select:()=>({eq:()=>({single:async()=>({data:null})})})})})}
window.Chart=function(){ this.destroy=()=>{} }
// canvas 2d: jsdom не умеет, поэтому подменяем на «пустышку», которая рисует не всё,
// зато toDataURL отдаёт валидный маленький JPEG
let canvases=[]
const ctxStub = { fillStyle:'', strokeStyle:'', font:'', textAlign:'', textBaseline:'', lineWidth:1, globalAlpha:1,
  fillRect(){}, strokeRect(){}, clearRect(){}, fillText(){}, strokeText(){}, beginPath(){}, closePath(){}, moveTo(){}, lineTo(){}, stroke(){}, fill(){}, arc(){}, save(){}, restore(){}, translate(){}, rotate(){}, scale(){}, measureText:()=>({width:10}), createLinearGradient:()=>({addColorStop(){}}), setLineDash(){}, drawImage(){}, getImageData:()=>({data:new Uint8ClampedArray(4)}), putImageData(){}, roundRect(){} }
const origCreate = d.createElement.bind(d)
window.HTMLCanvasElement.prototype.getContext = function(){ return ctxStub }
window.HTMLCanvasElement.prototype.toDataURL = function(){ return 'data:image/jpeg;base64,' + Buffer.from([0xff,0xd8,0xff,0xdb,0,0]).toString('base64') }
window.fetch = async (u)=>({ ok:true, json:async()=>({signed_in:false}), text:async()=>'{}' })
window.SUPABASE_URL='x'; window.SUPABASE_KEY='k'
window.eval(app+'\n;window.__t = { pagesToPdf, buildReportPages, stateRef:()=>state, PDF_PAGE };')
await new Promise(r=>setTimeout(r,200))
const st = window.__t.stateRef()
st.reportCache = '# Отчёт\n\n## Сводка\n\nИндекс 74 из 100, мест 39, площадь 0.27 км².\n\n- Плотность 142 на км²\n- Плотность 142 на км²\n- Медицинских точек нет\n\n## Выводы\n\nРайон живой, но не хватает аптек и спортзала.\n'
st.scores = { overall:74, total_places:39, area_km2:0.27, avg_rating:4.2, poi_density:142 }
st.categories = { 'Еда':16 }
const pages = window.__t.buildReportPages()
console.log('страниц:', pages.length)
const bytes = window.__t.pagesToPdf(pages)
fs.writeFileSync('/tmp/out.pdf', Buffer.from(bytes))
console.log('размер:', bytes.length, 'байт')
