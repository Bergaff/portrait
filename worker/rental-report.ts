import {hoodmaps} from './hoodmaps'
import type {AreaShape} from './area'
import type { Env } from './env'
import { osmLocation, localityNames, type BBox } from './geo'
import {mapFeatures} from './osm'

// Mentions are not complaints. A positive or negated mention counts equally.
const topics = [
  ['Шум и музыка', /шум|громк|музык|noise|noisy|loud|music|hałas|głośn|lärm|bruit|ruido|gürültü|шулы/iu, 'На просмотре попросите минуту тишины и откройте окно в спальне. Если рядом есть бары, вернитесь к дому в пятницу после десяти, когда гости выходят на улицу.'],
  ['Парковка', /парков|стоянк|parking|parkplatz|aparcamiento|otopark|zaparkowa/iu, 'Если вы за рулём, попробуйте припарковаться у подъезда в то время, когда обычно возвращаетесь с работы. Спросите у хозяина, входит ли место во дворе в аренду и нужен ли пропуск.'],
  ['Транспорт', /трамва|автобус|метро|остановк|tram|metro|bus stop|subway|przystan|haltestelle|otobüs/iu, 'По дороге на просмотр засеките, сколько займёт путь от остановки до подъезда с учётом светофоров. Если часто возвращаетесь поздно, посмотрите, когда уходит последний рейс.'],
  ['Запахи', /запах|пахнет|воня|smell|odou?r|zapach|geruch|odeur|koku/iu, 'Загляните во двор со стороны спальни. Если под окнами вытяжка кафе, лучше открыть окно во время обеда, когда кухня работает в полную силу.'],
  ['Стройка и ремонт', /стройк|строительств|ремонт|construction|renovation|budow|baustelle|inşaat/iu, 'Если вы работаете из дома, зайдите в квартиру ещё и в будний день до обеда. Так будет проще понять, слышны ли работы за закрытыми окнами.'],
  ['Зелёные зоны', /сквер|зелени|зелёный|greenery|zieleni|\bpark\b|\bgarden\b/iu, 'Попробуйте дойти до зелёной зоны от подъезда. Вход в парк может оказаться на другой стороне квартала.'],
] as const

export function countTopics(reviews:unknown[]) {
  const texts = reviews.slice(0,3).map(r=>(r as {text?:unknown})?.text)
    .filter((t):t is string=>typeof t==='string' && !!t.trim())
  // Keep only the signal, never the text or the reviewer's identity.
  const parkingTrouble=texts.some(t=>/(?:^|[.!?]\s*)(?:trudno (?:tu )?zaparkować|brak miejsc parkingowych|ciężko (?:tu )?zaparkować|schwer einen parkplatz zu finden|hard to (?:find )?park(?:ing)?|no parking spaces|трудно (?:найти парковку|припарковаться)|негде (?:припарковаться|поставить машину)|нет мест на парковке)(?=[\s.,!]|$)/iu.test(t.trim()))
  return {count:texts.length,parkingTrouble, hits:topics.map(([,pattern])=>texts.filter(t=>pattern.test(t)).length)}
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
  return '## Что отмечают посетители рядом\n'+findings.map(t=>{
    if(t.label==='Парковка' && rows.some(r=>r.parkingTrouble===true))
      return '- **Парковка.** В отзывах о заведениях рядом есть жалобы на то, что трудно найти свободное место. Уточните, есть ли у жильцов свой въезд во двор и закреплено ли за квартирой место.'
    const repeated=t.sites>1?'Об этом пишут посетители разных заведений поблизости. ':t.count>1?'В отзывах об одном из соседних заведений эту тему поднимают не раз. ':''
    return '- **'+t.label+'.** '+repeated+t.tip
  }).join('\n')+'\n\n'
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
  const summer=day(23.44), winter=day(-23.44)
  const seasons=lat>=66.56
    ? 'В день летнего солнцестояния светло около '+summer+', а в день зимнего — '+winter+'. В равноденствие день длится около '+day(0)+', высота солнца в полдень — '+mid+'°.'
    : 'В самый длинный день года здесь светло около '+summer+', в самый короткий — '+winter+', а в дни равноденствия весной и осенью — '+day(0)+'. В полдень у летнего солнцестояния солнце поднимается на '+peak+'°, в равноденствие — на '+mid+'°, у зимнего солнцестояния — всего на '+low+'°.'
  const tip=lat>30?' Если напротив стоит другой дом, зимой он может закрывать свет даже в середине дня.':' Обратите внимание, затеняют ли окна соседние дома и деревья.'
  return '**Солнце.** Для утреннего света выбирайте восточные окна, для вечернего — западные. '+seasons+tip+'\n\n'
}

type Feature = {lat?:number;lon?:number;center?:{lat:number;lon:number};tags?:Record<string,string>}
export async function nearbyReport(env:Env,b:BBox,shape:AreaShape={kind:'bbox',bbox:b}) {
  const lat=(b.south+b.north)/2, lon=(b.west+b.east)/2
  const location=osmLocation(env,lat,lon)
  const [place,nearby,character]=await Promise.all([location,nearbyNames(env,lat,lon),
    location.then(p=>p?.name?hoodmaps(env,p.name,shape,lat,lon):'')])
  const locality=localityNames(place)
  const here=place?.district && place?.quarter
    ? 'Ближайший адрес относится к району '+place.district+'. На карте эта часть района обозначена как '+place.quarter+'.\n'
    : locality?'Ближайший к дому адрес находится в районе '+locality+'.\n':''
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
  const key='vicinity:v3:'+lat.toFixed(5)+','+lon.toFixed(5)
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
      const t=f.tags||{}, name=(t.name||t['name:en']||t['name:ru']||'').replace(/[\r\n*#]/g,' ').slice(0,90).trim()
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
