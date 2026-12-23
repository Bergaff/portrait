import type {Env} from './env'
import {assemble,distance,type Geo,type Element} from './nearby-areas'
import {osmCategory,overpassServers} from './osm'

type Item=Element & {id?:number;center?:Geo;bounds?:{minlat:number;minlon:number;maxlat:number;maxlon:number}}
type Ring=[number,number][]
export type Venue={name:string;type:string;category:string;floor:string;hours:string;lat:number;lon:number;byAddress:boolean}
export type Building={address:string;name:string;levels:number|null;year:string;type:string;rings:Ring[]}
export type BuildingReport={building:Building|null;places:Venue[]}

const EDGE=4 // metres: entrances and shopfronts are often mapped on the wall itself
const NEAR=30 // the address point may be on the pavement next to the house
const STREET_FURNITURE=new Set(['bench','waste_basket','waste_disposal','recycling','parking','parking_entrance','parking_space',
  'motorcycle_parking','bicycle_parking','fountain','shelter','telephone','post_box','vending_machine','drinking_water','charging_station',
  'bicycle_rental','grit_bin','clock','hunting_stand','toilets','smoking_area','vacant','no','yes','outdoor_seating','picnic_table'])

const text=(v:unknown,max=90)=>typeof v==='string'?v.replace(/[\r\n*#<>]/g,' ').trim().slice(0,max):''
const plain=(v:string)=>v.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')

function ringsOf(el:Item):Ring[] {
  // A type=building relation keeps its shape in the outline member; the parts repeat it.
  const ways=el.members?.filter(m=>m.type==='way' && m.role!=='part'),outline=ways?.filter(m=>m.role==='outline')
  const parts=el.type==='way'?[el.geometry]:(outline?.length?outline:ways)?.map(m=>m.geometry)
  if(!parts?.length || parts.some(g=>!g?.length)) return []
  return assemble(parts as Geo[][])
}

function middle(el:Item,rings:Ring[]):Geo|null {
  if(Number.isFinite(el.lat) && Number.isFinite(el.lon)) return {lat:el.lat!,lon:el.lon!}
  const points=rings.flat()
  if(!points.length) return null
  const lats=points.map(p=>p[0]),lons=points.map(p=>p[1])
  return {lat:(Math.min(...lats)+Math.max(...lats))/2,lon:(Math.min(...lons)+Math.max(...lons))/2}
}

const venueType=(t:Record<string,string>)=>
  [t.shop,t.amenity,t.healthcare,t.office,t.craft,t.leisure,t.tourism,t.club].find(v=>v && !STREET_FURNITURE.has(v)) || ''

/** Pure part: which building stands at the point and which venues are inside it. */
export function inspectBuilding(elements:Item[],lat:number,lon:number,house=''):BuildingReport {
  const houses=elements.filter(e=>e.tags?.building && e.tags.building!=='no' && e.type!=='node').map(el=>{
    const rings=ringsOf(el)
    return {el,rings,meters:rings.length?distance({rings},lat,lon):Infinity}
  }).filter(h=>h.meters<60).sort((a,b)=>a.meters-b.meters)
  const wanted=plain(house)
  const found=houses.find(h=>h.meters===0)
    || (wanted && houses.find(h=>plain(h.el.tags?.['addr:housenumber']||'')===wanted))
    || (houses[0]?.meters<=NEAR?houses[0]:null)
  if(!found) return {building:null,places:[]}
  const tags=found.el.tags!
  const street=text(tags['addr:street']||tags['addr:place']),number=text(tags['addr:housenumber'],20)
  const places=new Map<string,Venue>()
  for(const el of elements) {
    const t=el.tags||{},type=venueType(t)
    if(!type) continue
    const name=text(t.name||t.brand||t.operator)
    const point=el===found.el?middle(el,found.rings):middle(el,el.type==='node'?[]:ringsOf(el))
    if(!point) continue
    const inside=el===found.el || distance({rings:found.rings},point.lat,point.lon)<=EDGE
    const byAddress=!!street && !!number && plain(t['addr:street']||t['addr:place']||'')===plain(street) &&
      plain(t['addr:housenumber']||'')===plain(number)
    if(!inside && !byAddress) continue
    const key=plain(name||type)
    if(places.has(key)) continue
    const level=text(t.level||t['addr:floor'],12)
    places.set(key,{name,type,category:osmCategory(type),floor:/^-?\d+([;,-]\s?-?\d+)*$/.test(level)?level:'',
      hours:text(t.opening_hours,120),lat:point.lat,lon:point.lon,byAddress:!inside})
  }
  const levels=Number(tags['building:levels'])
  return {
    building:{address:[street,number].filter(Boolean).join(' '),name:text(tags.name),
      levels:Number.isInteger(levels) && levels>0 && levels<200?levels:null,
      year:/^\d{4}$/.test(tags.start_date||'')?tags.start_date:'',type:text(tags.building,30),rings:found.rings},
    places:[...places.values()].sort((a,b)=>+!a.name-+!b.name || a.name.localeCompare(b.name)).slice(0,80)
  }
}

export const insideBuilding=(b:Building,lat:number,lon:number)=>distance({rings:b.rings},lat,lon)<=EDGE

/** null means the map service did not answer, which is not the same as an empty building. */
export async function buildingAt(env:Env,lat:number,lon:number,house=''):Promise<BuildingReport|null> {
  const key='building:v1:'+lat.toFixed(5)+','+lon.toFixed(5)+':'+plain(house).slice(0,12)
  try {
    const cached=await env.PORTRAIT_KV?.get(key)
    if(cached) return JSON.parse(cached)
  } catch { /* optional cache */ }
  const around=(m:number)=>'(around:'+m+','+lat+','+lon+')'
  const query='[out:json][timeout:8];(wr["building"]'+around(60)+';'+
    ['shop','amenity','healthcare','office','craft','leisure','tourism','club'].map(k=>'nw["'+k+'"]'+around(120)+';').join('')+
    ');out body geom 600;'
  const servers=overpassServers(env.OVERPASS_URL)
  if(lat>=34 && lat<=72 && lon>=-25 && lon<=45) servers.splice(env.OVERPASS_URL?1:0,0,'https://ovp.dresel.systems/api/interpreter')
  for(const server of [...new Set(servers)].slice(0,3)) {
    try {
      const r=await fetch(server,{method:'POST',headers:{'User-Agent':'CityPortrait/1.0 (https://cityportrait.app)',Referer:'https://cityportrait.app/'},
        body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(7000)})
      if(!r.ok) continue
      const data=await r.json() as {elements?:Item[];remark?:string}
      if(data.remark || !Array.isArray(data.elements)) continue
      if(!data.elements.length && server.includes('ovp.dresel.systems')) continue
      const report=inspectBuilding(data.elements,lat,lon,house)
      try { await env.PORTRAIT_KV?.put(key,JSON.stringify(report),{expirationTtl:report.building?86400:3600}) } catch { /* optional */ }
      return report
    } catch { /* try the next mirror */ }
  }
  return null
}
