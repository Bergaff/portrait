import type { Env } from './env'
import type { BBox } from './geo'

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
  if (!rows.length) return ''
  const total = rows.reduce((a,r)=>a+r.count,0)
  const heading = '## О чём пишут посетители мест рядом\n'
  if (!total) return heading+'В выборке нет текстовых отзывов. Сделать выводы по ним нельзя.\n\n'
  const lines = topics.map(([label,,tip],i)=>({
    label,tip,count:rows.reduce((a,r)=>a+r.hits[i],0), sites:rows.filter(r=>r.hits[i]).length
  })).filter(t=>t.count).sort((a,b)=>b.count-a.count)
  return heading+'Google Maps · Отзывов с текстом — '+total+', мест — '+rows.filter(r=>r.count).length+
    '. До трёх отзывов на место.\n'+
    (lines.map(t=>t.label+' — '+t.count+' из '+total+' (мест — '+t.sites+'). '+t.tip).join('\n') ||
    'В этой выборке не удалось распознать темы для проверки.')+
    '\nТемы определены по ключевым словам. Упоминание не обязательно означает жалобу. Отзывы относятся к заведениям и не описывают условия в квартире.\n\n'
}

type Feature = {lat?:number;lon?:number;center?:{lat:number;lon:number};tags?:Record<string,string>}
export async function nearbyReport(env:Env,b:BBox) {
  const lat=(b.south+b.north)/2, lon=(b.west+b.east)/2
  const heading='## Районы и жилые комплексы рядом\n'
  const key='vicinity:v1:'+lat.toFixed(5)+','+lon.toFixed(5)
  try {
    const cached=await env.PORTRAIT_KV?.get(key)
    if(cached) return cached
  } catch { /* optional cache */ }
  const around='(around:2000,'+lat+','+lon+')'
  const query=`[out:json][timeout:8];(
    nwr["place"~"^(borough|suburb|quarter|neighbourhood|city_block|district)$"]["name"]${around};
    nwr["landuse"="residential"]["name"]${around};
    nwr["residential"~"^(apartments|housing_estate|complex)$"]["name"]${around};
    nwr["building"]["name"~"^(ЖК |Жилой комплекс |Residential complex |Osiedle )",i]${around};
    );out center tags 500;`
  try {
    const response=await fetch(env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter',{
      method:'POST',body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(10000)
    })
    if(!response.ok) throw Error()
    const result=await response.json() as {elements:Feature[];remark?:string}
    if(result.remark) throw Error()
    const groups=new Map<string,Map<string,number>>()
    for(const f of result.elements) {
      const t=f.tags||{}, name=(t['name:ru']||t.name||'').replace(/[\r\n*#]/g,' ').slice(0,90).trim()
      const p=f.center||f
      if(!name || typeof p.lat!=='number'||typeof p.lon!=='number') continue
      const meters=Math.round(111320*Math.hypot(p.lat-lat,(p.lon-lon)*Math.cos(lat*Math.PI/180)))
      if(meters>2000) continue
      const kind=/^(жк[ «"]|жилой комплекс |residential complex )/iu.test(name)||['housing_estate','complex'].includes(t.residential)
        ? 'ЖК' : ['suburb','borough','district'].includes(t.place) ? 'Районы'
        : t.place ? 'Микрорайоны и кварталы' : 'Жилые территории'
      const names=groups.get(kind)||new Map<string,number>()
      names.set(name,Math.min(meters,names.get(name)??Infinity))
      groups.set(kind,names)
    }
    const lines=Array.from(groups,([kind,names])=>kind+' — '+Array.from(names).sort((a,b)=>a[1]-b[1]).slice(0,4)
      .map(([name,d])=>name+' ('+d+' м)').join(', '))
    const text=heading+(lines.length?lines.join('\n')+'\nOpenStreetMap · До 2 км по прямой от центра выбора до меток или центров объектов. Границы и адресная принадлежность могут отличаться.'
      :'В радиусе 2 км на OpenStreetMap не найдено подходящих подписей. Покрытие может быть неполным.')+'\n\n'
    try { await env.PORTRAIT_KV?.put(key,text,{expirationTtl:86400}) } catch { /* optional */ }
    return text
  } catch { return heading+'Сведения OpenStreetMap временно недоступны.\n\n' }
}
