import {pointInRing} from './boundaries'
import type {Env} from './env'
import {overpassServers} from './osm'

export type Point = [number, number]
export type Geo = {lat:number;lon:number}
export type Element = Partial<Geo> & {
  type:string; tags?:Record<string,string>; geometry?:Geo[]
  members?:{type:string; role:string; geometry?:Geo[]}[]
}
export type Outline = {name:string; kind:string; rings:Point[][]; point?:Point}

const same=(a:Point,b:Point)=>a[0]===b[0] && a[1]===b[1]

// Administrative relations often consist of many open ways, in either direction.
// Only draw complete rings. Leaflet uses even-odd filling for holes and islands.
export function assemble(parts:Geo[][]):Point[][] {
  const edges=parts.map(g=>g.map(({lat,lon}):Point=>[lat,lon]))
  const rings:Point[][]=[]
  while(edges.length) {
    const ring=edges.pop()!
    if(ring.length<2) return []
    while(!same(ring[0],ring[ring.length-1])) {
      const end=ring[ring.length-1]
      const i=edges.findIndex(e=>same(end,e[0])||same(end,e[e.length-1]))
      if(i<0) return []
      const edge=edges.splice(i,1)[0]
      if(!same(end,edge[0])) edge.reverse()
      for(let j=1;j<edge.length;j++) ring.push(edge[j])
    }
    if(ring.length>=4) rings.push(ring)
  }
  return rings
}

function outline(el:Element):Outline|null {
  const t=el.tags||{}
  const name=(t.name||t['name:en']||t['name:ru']||'').trim().slice(0,100)
  if(!name) return null
  const complex=/^(жк[ «"]|жилой комплекс |жылы комплекс |residential complex |osiedle )/iu.test(name)
    || ['complex','housing_estate'].includes(t.residential)
  const kind=complex?'ЖК':t.boundary==='administrative'||['borough','district'].includes(t.place)
    ?'Районы':'Микрорайоны и кварталы'
  if(el.type==='node' && el.lat!=null && el.lon!=null) return {name,kind,rings:[],point:[el.lat,el.lon]}
  const parts=el.type==='way'?[el.geometry]:el.members?.filter(m=>m.type==='way' && ['outer','inner',''].includes(m.role)).map(m=>m.geometry)
  if(!parts?.length || parts.some(g=>!g?.length)) return null
  const rings=assemble(parts as Geo[][])
  return rings.length ? {name,kind,rings} : null
}

// Minimum distance to the filled geometry, including edges that cross the
// circle without a single vertex inside. Coordinates are local metres.
export function distance(item:Pick<Outline,'rings'|'point'>,lat:number,lon:number) {
  const k=6371000*Math.PI/180, x=k*Math.cos(lat*Math.PI/180)
  if(item.point) return Math.hypot((item.point[0]-lat)*k,(item.point[1]-lon)*x)
  let inside=false,best=Infinity
  for(const ring of item.rings) {
    if(pointInRing(lat,lon,ring)) inside=!inside
    for(let i=1;i<ring.length;i++) {
      const a=ring[i-1],b=ring[i]
      const ax=(a[1]-lon)*x,ay=(a[0]-lat)*k,dx=(b[1]-a[1])*x,dy=(b[0]-a[0])*k
      const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)))
      best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy))
    }
  }
  return inside?0:best
}

async function inventory(env:Env,lat:number,lon:number):Promise<Outline[]> {
  // One shared inventory covers all three radii in a small grid cell.
  const y=Math.round(lat*200)/200,x=Math.round(lon*200)/200
  const key='outlines:v2:'+y+','+x
  try {
    const cached=await env.PORTRAIT_KV.get(key)
    if(cached) return JSON.parse(cached)
  } catch { /* optional cache */ }
  function box(m:number) {
    const h=m/111000,w=h/Math.cos(y*Math.PI/180)
    return [y-h,x-w,y+h,x+w].map(n=>n.toFixed(5)).join(',')
  }
  const b=box(1900),wide=box(4500)
  const query=`[out:json][timeout:10];(
    rel["boundary"="administrative"]["admin_level"~"^(8|9|10)$"]["name"](${wide});
    way["boundary"="administrative"]["admin_level"~"^(8|9|10)$"]["name"](${wide});
    nwr["place"~"^(suburb|neighbourhood|quarter|borough|city_block|district)$"](${b});
    wr["landuse"="residential"]["name"](${b});
    nwr["residential"~"^(housing_estate|complex)$"]["name"](${b});
    wr["building"]["name"~"^(ЖК |Жилой комплекс |Жылы комплекс |Residential complex |Osiedle )",i](${b});
  );out body geom 120;`
  const servers=overpassServers(env.OVERPASS_URL)
  if(lat>=34 && lat<=72 && lon>=-25 && lon<=45) servers.splice(env.OVERPASS_URL?1:0,0,'https://ovp.dresel.systems/api/interpreter')
  for(const server of [...new Set(servers)].slice(0,3)) {
    try {
      const r=await fetch(server,{method:'POST',headers:{'User-Agent':'CityPortrait/1.0 (https://cityportrait.app)',Referer:'https://cityportrait.app/'},
        body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(11500)})
      if(!r.ok) continue
      const data=await r.json() as {elements?:Element[];remark?:string}
      if(data.remark || !Array.isArray(data.elements)) continue
      const items=data.elements.map(outline).filter((a):a is Outline=>!!a)
      if(!items.length && server.includes('ovp.dresel.systems')) continue
      try { await env.PORTRAIT_KV.put(key,JSON.stringify(items),{expirationTtl:items.length?604800:1800}) } catch {}
      return items
    } catch { /* incomplete data: try the next mirror */ }
  }
  return []
}

export async function nearbyAreas(env:Env,lat:number,lon:number) {
  const items=await inventory(env,lat,lon)
  return items.map(item=>({...item,meters:distance(item,lat,lon)}))
    .filter(item=>item.meters<=1200).sort((a,b)=>a.meters-b.meters)
}
