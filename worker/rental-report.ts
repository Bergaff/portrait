import {hoodmaps} from './hoodmaps'
import type {AreaShape} from './area'
import type { Env } from './env'
import { osmLocation, localityNames, type BBox } from './geo'
import {mapFeatures} from './osm'

// Mentions are not complaints. A positive or negated mention counts equally.
const topics = [
  ['Шум и музыка', /шум|громк|музык|noise|noisy|loud|music|hałas|głośn|lärm|bruit|ruido|gürültü|шулы/iu, 'Послушайте улицу вечером с открытым окном.'],
  ['Парковка', /парков|стоянк|parking|parkplatz|aparcamiento|otopark/iu, 'Проверьте свободные места и тарифы после 19 часов.'],
  ['Транспорт', /трамва|автобус|метро|остановк|tram|metro|bus stop|subway|przystan|haltestelle|otobüs/iu, 'Пройдите до остановки и уточните время последнего рейса.'],
  ['Запахи', /запах|пахнет|воня|smell|odou?r|zapach|geruch|odeur|koku/iu, 'Посмотрите, где расположены вытяжки и окна спальни.'],
  ['Стройка и ремонт', /стройк|строительств|ремонт|construction|renovation|budow|baustelle|inşaat/iu, 'Спросите о сроках и графике работ поблизости.'],
  ['Зелёные зоны', /сквер|зелени|зелёный|greenery|zieleni|\bpark\b|\bgarden\b/iu, 'Проверьте путь к ближайшему месту для прогулок.'],
] as const

export function countTopics(reviews:unknown[]) {
  const texts = reviews.slice(0,3).map(r=>(r as {text?:unknown})?.text)
    .filter((t):t is string=>typeof t==='string' && !!t.trim())
  return {count:texts.length, hits:topics.map(([,pattern])=>texts.filter(t=>pattern.test(t)).length)}
}
type Counts = ReturnType<typeof countTopics>
export function reviewReport(items: {reviewStats?:Counts}[]) {
  const rows = items.map(i=>i.reviewStats).filter((r):r is Counts=>!!r &&
    Number.isInteger(r.count) && r.count>=0 && r.count<=3 && Array.isArray(r.hits) &&
    r.hits.length===topics.length && r.hits.every(n=>Number.isInteger(n) && n>=0 && n<=r.count))
  const findings = topics.map(([label,,tip],i)=>({
    label,tip,sites:rows.filter(r=>r.hits[i]>0).length,count:rows.reduce((a,r)=>a+r.hits[i],0)
  })).filter(t=>t.count).sort((a,b)=>b.count-a.count).slice(0,3)
  if (!findings.length) return ''
  return '## Что отмечают посетители рядом\n'+findings.map(t=>
    '- **'+t.label+'.** '+(t.sites>1?'Эта тема встречается в отзывах о нескольких местах. ':t.count>1?'Тему несколько раз упомянули в отзывах об одном месте. ':'')+t.tip).join('\n')+'\n\n'
}

// Approximate local solar noon at solstices and equinoxes, independent of clock time.
export function sunParagraph(b:BBox) {
  const lat=Math.abs((b.south+b.north)/2)
  if(!Number.isFinite(lat) || lat>90) return ''
  const altitude=(declination:number)=>Math.round(90-Math.abs(lat-declination))
  const peak=altitude(23.44), mid=altitude(0), low=altitude(-23.44)
  // Standard sunrise/sunset at a solar centre elevation of −0.833°.
  function day(declination:number) {
    const rad=Math.PI/180, phi=lat*rad, delta=declination*rad
    const cosine=(Math.sin(-0.833*rad)-Math.sin(phi)*Math.sin(delta))/(Math.cos(phi)*Math.cos(delta))
    const minutes=Math.round(1440*Math.acos(Math.max(-1,Math.min(1,cosine)))/Math.PI)
    return Math.floor(minutes/60)+' ч'+(minutes%60?' '+minutes%60+' мин':'')
  }
  const duration=' От восхода до заката в день летнего солнцестояния проходит около '+day(23.44)+', зимой в самый короткий день — '+day(-23.44)+', в дни равноденствия — '+day(0)+'.'
  const seasons=lat>=66.56
    ? 'Вблизи летнего солнцестояния возможен полярный день, а зимой солнце может не подняться над горизонтом. В полдень в дни равноденствия его высота около '+mid+'°.'
    : 'В полдень вблизи летнего солнцестояния солнце поднимается примерно на '+peak+'° над горизонтом, весной и осенью в дни равноденствия — на '+mid+'°, вблизи зимнего солнцестояния — на '+low+'°.'
  const daylight=lat>=66.56?'В дни равноденствия утренний свет приходит с востока, вечерний — с запада.':'Утром прямой свет чаще попадает в восточные окна, вечером — в западные.'
  return '**Солнце.** '+daylight+' '+seasons+duration+' На просмотре проверьте, не закрывают ли свет соседние дома и деревья.\n\n'
}

type Feature = {lat?:number;lon?:number;center?:{lat:number;lon:number};tags?:Record<string,string>}
export async function nearbyReport(env:Env,b:BBox,shape:AreaShape={kind:'bbox',bbox:b}) {
  const lat=(b.south+b.north)/2, lon=(b.west+b.east)/2
  const location=osmLocation(env,lat,lon)
  const [place,nearby,character]=await Promise.all([location,nearbyNames(env,lat,lon),
    location.then(p=>p?.name?hoodmaps(env,p.name,shape,lat,lon):'')])
  const locality=localityNames(place)
  const here=locality ? 'У выбранного дома — '+locality+' (по ближайшему адресу).\n' : ''
  if(!here && !nearby) return character
  return '## Районы и жилые комплексы рядом\n'+here+nearby+'\n'+character
}

// Photon indexes OSM place labels as points. They identify nearby names,
// not polygon boundaries or the district containing every grid cell.
async function photonLabels(lat:number,lon:number):Promise<Feature[]> {
  const params=new URLSearchParams({lat:String(lat),lon:String(lon),radius:'2',limit:'30'})
  for(const tag of ['place:neighbourhood','place:quarter','place:suburb','place:city_block','place:borough','landuse:residential','residential:housing_estate','residential:complex']) {
    params.append('osm_tag',tag)
  }
  try {
    const r=await fetch('https://photon.komoot.io/reverse?'+params,{
      headers:{'User-Agent':'QuarterPortrait/2.0 (https://portrait.tgmg.workers.dev)'},signal:AbortSignal.timeout(4200)
    })
    if(!r.ok) return []
    const result=await r.json() as {features:{properties:Record<string,string>;geometry:{coordinates:number[]}}[]}
    return result.features.flatMap(f=>{
      const {osm_key,osm_value,name}=f.properties
      if(!name||!params.getAll('osm_tag').includes(osm_key+':'+osm_value)) return []
      const [lon,lat]=f.geometry.coordinates
      return [{lat,lon,tags:{name,[osm_key]:osm_value}}]
    })
  } catch {return []}
}

export async function nearbyNames(env:Env,lat:number,lon:number) {
  const key='vicinity:v2:'+lat.toFixed(5)+','+lon.toFixed(5)
  try {
    const cached=await env.PORTRAIT_KV?.get(key)
    if(cached) return cached
  } catch { /* optional cache */ }
  const around='(around:2000,'+lat+','+lon+')'
  const query=`[out:json][timeout:5];(
    nwr["place"~"^(borough|suburb|quarter|neighbourhood|city_block|district)$"]["name"]${around};
    rel["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"]${around};
    nwr["landuse"="residential"]["name"]${around};
    nwr["residential"~"^(apartments|housing_estate|complex)$"]["name"]${around};
    nwr["building"]["name"~"^(ЖК |Жилой комплекс |Residential complex |Osiedle )",i]${around};
    );out body center 500;`
  try {
    const primary=await mapFeatures<Feature>(query,env.OVERPASS_URL,1)
    const elements=primary?.length ? primary : await photonLabels(lat,lon)
    if(!elements.length && !primary) {
      const backup=await mapFeatures<Feature>(query,env.OVERPASS_URL,3,1)
      if(backup) elements.push(...backup)
    }
    const groups=new Map<string,Map<string,number>>()
    for(const f of elements) {
      const t=f.tags||{}, name=(t['name:ru']||t.name||'').replace(/[\r\n*#]/g,' ').slice(0,90).trim()
      const p=f.center||f
      if(!name || typeof p.lat!=='number'||typeof p.lon!=='number') continue
      const meters=Math.round(111320*Math.hypot(p.lat-lat,(p.lon-lon)*Math.cos(lat*Math.PI/180)))
      if(meters>2000) continue
      const kind=/^(жк[ «"]|жилой комплекс |residential complex )/iu.test(name)||['housing_estate','complex'].includes(t.residential)
        ? 'ЖК' : t.boundary==='administrative'||['suburb','borough','district'].includes(t.place) ? 'Районы'
        : t.place ? 'Микрорайоны и кварталы' : 'Жилые территории'
      const names=groups.get(kind)||new Map<string,number>()
      names.set(name,Math.min(meters,names.get(name)??Infinity))
      groups.set(kind,names)
    }
    const lines=Array.from(groups,([kind,names])=>kind+' — '+Array.from(names).sort((a,b)=>a[1]-b[1]).slice(0,4)
      .map(([name,d])=>name+' ('+d+' м)').join(', '))
    if (!lines.length) return ''
    const text=lines.join('\n')+'\nРасстояния до меток или центров объектов указаны по прямой в радиусе 2 км.\n'
    try { await env.PORTRAIT_KV?.put(key,text,{expirationTtl:86400}) } catch { /* optional */ }
    return text
  } catch { return '' }
}
