import type {Env} from './env'
import {distanceMeters,pointInShape,type AreaShape} from './area'

// The city endpoint contains subjective area labels, not boundaries or verified demographics.
// Each description says what the mood usually means for a resident and what to check.
const labels=new Map(Object.entries({
  hipsters:'Творческий район. Здесь обычно много кофеен, небольших студий и магазинов, а по вечерам на улицах людно. Уточните, не выходят ли окна на бары и летние веранды.',
  uni:'Студенческий район. Обычно это недорогие кафе, оживлённые вечера и частая смена соседей. В учебный год здесь шумнее, летом заметно тише. Уточните, сколько квартир в подъезде сдаётся.',
  suits:'Деловой район. В будни днём много офисных сотрудников, утром и вечером загружены дороги, а в выходные становится тихо. Проверьте, какие магазины работают в субботу и воскресенье.',
  tourists:'Туристический район. Людно круглый год, особенно в сезон, а цены в кафе обычно выше. Спросите, есть ли в доме квартиры посуточно.',
  normies:'Спокойный жилой район. Обычно здесь повседневные магазины, школы и меньше ночной жизни. Проверьте, как добираться домой поздно вечером.',
  rich:'Район считается дорогим. Обычно это ухоженные дома и более высокие цены на жильё и услуги. Сравните стоимость с соседними кварталами и уточните платежи за обслуживание дома.'
}))
const aliases=new Map(Object.entries({
  прага:'prague',praha:'prague',варшава:'warsaw',warszawa:'warsaw',краков:'krakow',
  берлин:'berlin',дрезден:'dresden',вена:'vienna',wien:'vienna',париж:'paris',лондон:'london',
  барселона:'barcelona',мадрид:'madrid',лиссабон:'lisbon',lisboa:'lisbon',рим:'rome',roma:'rome',
  амстердам:'amsterdam',будапешт:'budapest',брно:'brno',рига:'riga',таллин:'tallinn',
  вильнюс:'vilnius',минск:'minsk',киев:'kyiv',москва:'moscow',тбилиси:'tbilisi',
  стамбул:'istanbul',мюнхен:'munich',munchen:'munich',гамбург:'hamburg',познань:'poznan',
  вроцлав:'wroclaw',гданьск:'gdansk',брюссель:'brussels',prag:'prague',warschau:'warsaw',krakau:'krakow',lissabon:'lisbon',rom:'rome',
  kopenhagen:'copenhagen',danzig:'gdansk',posen:'poznan',breslau:'wroclaw',brussel:'brussels',brunn:'brno',mailand:'milan',копенгаген:'copenhagen'
}))
const slugify=(name:string)=>name.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ł/g,'l').replace(/\s+/g,'-')
type Area={name:string;category:string;at:number[]}
export async function hoodmaps(env:Env,city:string,shape:AreaShape,lat:number,lon:number) {
  const key=slugify(city)
  const slug=aliases.get(key)??key
  if(!/^[a-z][a-z0-9-]{1,60}$/.test(slug)) return ''
  const cache='hoodmaps:v1:'+slug
  try {
    const raw=await env.PORTRAIT_KV?.get(cache).catch(()=>null)
    let areas:Area[]
    if(raw) areas=JSON.parse(raw)
    else {
      const res=await fetch('https://hoodmaps.com/api/'+slug,{redirect:'manual',signal:AbortSignal.timeout(1800)})
      if(!res.ok && res.status!==404) return ''
      const data=res.ok?await res.json() as {areas?:Area[]}:{}
      areas=Array.isArray(data.areas)?data.areas.slice(0,200).filter(a=>a && labels.has(a.category)
        && typeof a.name==='string' && Array.isArray(a.at) && a.at.length===2 && a.at.every(Number.isFinite)
        && Math.abs(a.at[0])<=90 && Math.abs(a.at[1])<=180)
        .map(({name,category,at})=>({name:name.replace(/[^\p{L}\p{M}\p{N} .,/'’-]/gu,'').trim().slice(0,75),category,at})):[]
      await env.PORTRAIT_KV?.put(cache,JSON.stringify(areas),{expirationTtl:areas.length?86400:3600}).catch(()=>{})
    }
    const lines=areas.filter(a=>a.name && pointInShape(shape,a.at[0],a.at[1]))
      .map(a=>({...a,m:Math.round(distanceMeters(lat,lon,a.at[0],a.at[1]))}))
      .sort((a,b)=>a.m-b.m).slice(0,3)
    if(!lines.length) return ''
    // Areas of the same kind share one description.
    const groups=new Map<string,string[]>()
    for(const a of lines) groups.set(a.category,[...(groups.get(a.category)||[]),'**'+a.name+'** · '+a.m+' м от дома'])
    const text=[...groups].map(([kind,names])=>names.join('\n')+'\n'+labels.get(kind)).join('\n')
    return '## Характер района\n'+text+'\nЭто общее впечатление о районе, а не данные о жителях дома.\n\n'
  } catch { return '' }
}
