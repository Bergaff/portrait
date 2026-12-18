import type { Env } from './env'
import { type AreaShape, pointInShape, shapeBBox } from './area'
import type { NormalizedPlace } from './places'

// Only compare kinds the actor actually returned. A search for pharmacies
// does not verify every hospital, nor does a search for cafés cover all bars.
const kinds: [string, RegExp][] = [
  ['pharmacy', /аптек|pharmacy|drugstore|apteka/i],
  ['supermarket', /супермаркет|гипермаркет|продукт|supermarket|grocery/i],
  ['convenience', /convenience|магазин у дома/i],
  ['nightclub', /ночной клуб|night.?club/i],
  ['bar', /^(бар|pub|bar|паб)( |$)/i],
  ['restaurant', /ресторан|restaurant/i],
  ['cafe', /кафе|кофейн|caf[eé]|coffee/i],
  ['bakery', /пекарн|bakery/i],
  ['dentist', /стомат|dentist/i],
  ['clinic', /клиник|clinic/i],
  ['fitness_centre', /фитнес|спортзал|fitness|gym/i],
  ['beauty_salon', /салон красоты|парикмахер|beauty salon|hairdresser/i],
  ['kindergarten', /детский сад|kindergarten|preschool/i],
  ['school', /школ|school/i],
  ['cinema', /кинотеатр|cinema/i],
  ['museum', /музей|museum/i],
  ['car_repair', /автосерв|автомастер|car repair/i],
  ['bank', /банк$|^банк |^bank$/i],
  ['laundry', /прачечн|laundry/i],
  ['clothes', /одежд|clothing/i],
]
const aliases:Record<string,string> = {
  gym:'fitness_centre', fitness_center:'fitness_centre', beauty:'beauty_salon',
  hairdresser:'beauty_salon', pub:'bar',coffee_shop:'cafe',night_club:'nightclub',
  convenience_store:'convenience',clothing_store:'clothes',preschool:'kindergarten',
  movie_theater:'cinema',medical_clinic:'clinic'
}
export function venueKind(place:NormalizedPlace):string {
  const values=[place.category,...place.types]
  for(const value of values) {
    const tag=value.toLowerCase().trim()
    if(Object.hasOwn(aliases,tag)) return aliases[tag]
    const kind=kinds.find(([key,re])=>key===tag||re.test(tag))
    if(kind) return kind[0]
  }
  return ''
}

type Listing = Pick<NormalizedPlace,'id'|'name'|'lat'|'lon'> & {kind:string}
type Sample = {area:AreaShape;at:number;kinds:string[];listings:Listing[]}
const lifetime=86400
// Bound reads for large legacy selections. Use exact shapes after tile lookup.
function tiles(area:AreaShape) {
  const b=shapeBBox(area), keys:string[]=[]
  for(let y=Math.floor(b.south*20);y<=Math.floor(b.north*20);y++)
    for(let x=Math.floor(b.west*10);x<=Math.floor(b.east*10);x++){
      if(keys.length===12) return []
      keys.push('venues:v1:'+y+':'+x)
    }
  return keys
}
async function read(env:Env,key:string):Promise<Sample[]> {
  try {
    const rows=JSON.parse(await env.PORTRAIT_KV.get(key)||'[]') as Sample[]
    return rows.filter(s=>s.at>Date.now()-lifetime*1000)
  } catch {return []}
}

export async function saveSample(env:Env,area:AreaShape,places:NormalizedPlace[],at:number) {
  const covered=new Set<string>()
  const listings:Listing[]=[]
  for(const p of places){
    const kind=venueKind(p)
    if(!kind || !pointInShape(area,p.lat,p.lon)) continue
    covered.add(kind)
    if(p.status!=='CLOSED_PERMANENTLY') listings.push({id:p.id,name:p.name,lat:p.lat,lon:p.lon,kind})
  }
  if(!covered.size) return
  const sample:Sample={area,at,kinds:[...covered],listings}
  // Never publish the order, user, reviews, ratings or paid report.
  await Promise.all(tiles(area).map(async key=>{
    const rows=await read(env,key)
    if(rows.some(s=>s.at===at && JSON.stringify(s.area)===JSON.stringify(area))) return
    const next=[sample,...rows].sort((a,b)=>b.at-a.at).slice(0,8)
    await env.PORTRAIT_KV.put(key,JSON.stringify(next),{expirationTtl:lifetime})
  }))
}

export async function syncVenues(env:Env,area:AreaShape,places:NormalizedPlace[]) {
  const samples=(await Promise.all(tiles(area).map(key=>read(env,key)))).flat().sort((a,b)=>b.at-a.at)
  if(!samples.length) return {places,synced:false}
  const latest=(kind:string,lat:number,lon:number)=>samples.find(s=>s.kinds.includes(kind)&&pointInShape(s.area,lat,lon))
  const kept=places.filter(p=>{
    const tag=p.types[0]||''
    const kind=Object.hasOwn(aliases,tag)?aliases[tag]:tag
    return p.source!=='osm'||!latest(kind,p.lat,p.lon)
  })
  const seen=new Set<string>()
  for(const s of samples) for(const p of s.listings){
    if(seen.has(p.id)||!pointInShape(area,p.lat,p.lon)||latest(p.kind,p.lat,p.lon)!==s) continue
    seen.add(p.id)
    kept.push({id:p.id,name:p.name,lat:p.lat,lon:p.lon,category:p.kind,types:[p.kind],rating:0,
      reviews_count:0,open_now:null,status:'UNKNOWN',price_level:null,address:'',source:'google',fetched_at:s.at})
  }
  return {places:kept,synced:seen.size>0||kept.length!==places.length}
}
