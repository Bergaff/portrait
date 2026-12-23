/**
 * Бесплатный путь (без Google-ключа): Overpass API / OpenStreetMap.
 * Портирован из backend/routers/analyze.py + scraper.py с сохранением
 * категорий и формул. Работает как fallback и как «FREE»-режим.
 */

import type { NormalizedPlace } from './places'
import { type BBox, bboxAreaKm2 } from './geo'

const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  Еда: ['cafe', 'restaurant', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream'],
  Шопинг: ['clothes', 'shoes', 'jewelry', 'convenience', 'supermarket', 'books', 'gift', 'electronics', 'mobile_phone', 'florist', 'kiosk', 'mall', 'department_store'],
  Здоровье: ['pharmacy', 'clinic', 'dentist', 'doctors', 'hospital', 'veterinary', 'optician'],
  Красота: ['beauty', 'hairdresser', 'massage', 'nail_salon'],
  Финансы: ['bank', 'atm', 'bureau_de_change'],
  Спорт: ['gym', 'fitness_centre', 'sports_centre', 'swimming_pool', 'yoga'],
  Образование: ['school', 'kindergarten', 'university', 'library', 'language_school'],
  Досуг: ['cinema', 'theatre', 'museum', 'playground', 'nightclub', 'park', 'arts_centre'],
  Авто: ['car_repair', 'car_wash', 'fuel', 'parking'],
  Услуги: ['laundry', 'dry_cleaning', 'tailor', 'post_office'],
}

/* Street furniture and parking bays are map objects, not places people go to. They used to
   inflate the count, the density and, through the total, lower the food and shopping scores. */
const FURNITURE=new Set(['bench','waste_basket','waste_disposal','recycling','bicycle_parking','motorcycle_parking','parking_space','parking_entrance',
  'vending_machine','post_box','parcel_locker','telephone','toilets','drinking_water','fountain','clock','shelter','information','artwork','picnic_table',
  'picnic_site','outdoor_seating','lounger','smoking_area','loading_dock','grit_bin','letter_box','give_box','charging_station','bicycle_rental',
  'bicycle_repair_station','compressed_air','hunting_stand','bird_hide','firepit','bbq','water_point','watering_place','ticket_validator','garden',
  'slipway','bleachers','security_booth','yes','no','vacant','disused'])
export const isPlace=(types:string[]=[])=>!types[0] || !FURNITURE.has(types[0])

export function osmCategory(amenity: string): string {
  for (const [cat, list] of Object.entries(CATEGORY_KEYWORDS)) {
    if (list.includes(amenity)) return cat
  }
  return 'другое'
}

/** Overpass QL для bbox. */
function overpassQuery(b: BBox): string {
  const box = `${b.south},${b.west},${b.north},${b.east}`
  let q = '[out:json][timeout:12];('
  q += `node["highway"="bus_stop"](${box});node["railway"~"^(station|tram_stop|subway_entrance)$"](${box});`
  for (const k of ['amenity', 'shop', 'leisure', 'tourism', 'office']) {
    q += `node["${k}"](${box});`
    q += `way["${k}"](${box});`
  }
  q += ');out body center;'
  return q
}

export function overpassServers(endpoint?:string) {
  return [...new Set([endpoint?.trim() || OVERPASS_SERVERS[0], ...OVERPASS_SERVERS])]
}

// Area labels and polygons are optional. Stop on a valid empty result,
// but retry a timeout (including an HTTP 200 with a runtime remark).
export async function mapFeatures<T>(query:string,endpoint?:string,end=3,start=0):Promise<T[]|null> {
  for (const server of overpassServers(endpoint).slice(start,end)) {
    try {
      const r=await fetch(server,{
        method:'POST',headers:{'User-Agent':'QuarterPortrait/2.0 (https://cityportrait.app)'},
        body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(6000)
      })
      if(!r.ok) continue
      const d=await r.json() as {elements?:T[];remark?:string}
      if(!d.remark && Array.isArray(d.elements)) return d.elements
    } catch { /* try another mirror */ }
  }
  return null
}

export async function fetchOsmPlaces(bbox: BBox, limit = 1500, endpoint?: string): Promise<NormalizedPlace[]> {
  const q = overpassQuery(bbox)
  // A slow mirror must not hold subsequent attempts for 15 seconds each.
  // Start the next one after 3s or immediately after a failure, whichever comes first.
  const servers=overpassServers(endpoint)
  // Daily Geofabrik Europe extract. Never infer absence from an empty
  // regional result at the boundary or outside the extract.
  const europe='https://ovp.dresel.systems/api/interpreter'
  if (bbox.south>=34 && bbox.north<=72 && bbox.west>=-25 && bbox.east<=45 && !servers.includes(europe))
    servers.splice(1,0,europe)
  const controller=new AbortController()
  const lookup=async (server:string):Promise<NormalizedPlace[]> => {
    const r = await fetch(server, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'User-Agent': 'City Portrait/2.0 (https://cityportrait.app)',
        'Referer': 'https://cityportrait.app/',
      },
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal,
    })
    if (!r.ok) throw Error('Mirror unavailable')
    const d = (await r.json()) as { elements?: any[], remark?: string }
    if (d.remark || !Array.isArray(d.elements)) throw Error('Incomplete response')
    const elements = d.elements
    if (!elements.length && server===europe) throw Error('Outside regional coverage')
    if (!elements.length) return []
    const out: NormalizedPlace[] = []
    for (const el of elements) {
      const lat = el.lat ?? el.center?.lat
      const lon = el.lon ?? el.center?.lon
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      const tags = el.tags || {}
      const amenity = tags.amenity || tags.shop || tags.leisure || tags.tourism || tags.office || tags.railway || tags.highway || ''
      if (!isPlace([amenity])) continue
      out.push({
        id: `osm:${el.type}:${el.id}`,
        name: tags.name || tags['name:en'] || tags['name:ru'] || 'Без названия',
        lat,
        lon,
        category: osmCategory(amenity),
        types: [amenity].filter(Boolean),
        rating: 0,
        reviews_count: 0,
        status: 'UNKNOWN',
        open_now: null,
        price_level: null,
        address: [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' '),
        source: 'osm',
        fetched_at: Date.now(),
      })
      if (out.length >= limit) break
    }
    if (!out.length) throw Error('Missing coordinates')
    return out
  }
  let timer:ReturnType<typeof setTimeout>|undefined
  const deadline=setTimeout(()=>controller.abort(),19000)
  try {
    return await new Promise<NormalizedPlace[]>((resolve,reject)=>{
      let pending=0
      function next() {
        clearTimeout(timer)
        const server=controller.signal.aborted ? undefined : servers.shift()
        if (!server) {
          if (!pending) reject(Error("OpenStreetMap временно недоступен"))
          return
        }
        pending++
        lookup(server).then(resolve,()=>{ pending--; next() })
        if(servers.length) timer=setTimeout(next,3000)
      }
      next()
    })
  } finally {
    clearTimeout(deadline)
    clearTimeout(timer)
    controller.abort()
  }
}

/** Плотность/жизнь в зоне по данным OSM — заменяет проверку «пусто → океан». */
export function osmAreaSummary(places: NormalizedPlace[], bbox: BBox) {
  const area = bboxAreaKm2(bbox)
  return {
    area_km2: Math.round(area * 1000) / 1000,
    total_places: places.length,
    density: Math.round((places.length / area) * 10) / 10,
  }
}
