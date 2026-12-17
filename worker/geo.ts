/**
 * Геометрия, фильтр «координаты похожи на реальный город» и геокодинг.
 *
 * Зачем: если человек случайно выделит кусок океана или Сахары, старый
 * алгоритм честно возвращал «индекс 0/100» и выглядел сломанным. Теперь
 * сначала идёт проверка «а тут вообще есть жизнь», и только потом анализ.
 *
 * ВАЖНО (для Бали): четыре вулканических озера на севере острова на спутнике
 * выглядят как дыры/пятна — старое правило «пусто -> город не найден» их
 * отбраковывало. Теперь при явном запросе места (POI) пустота не блокирует
 * анализ, а выносится в предупреждение.
 */

export type BBox = { south: number; west: number; north: number; east: number }

export function parseBbox(raw: unknown): BBox | null {
  if (typeof raw !== 'string') return null
  const parts = raw.split(',').map((x) => Number(x.trim()))
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null
  const [south, west, north, east] = parts
  // Координаты вне планеты или «нулевая» область — ошибка ввода, а не анализ
  if ([south, west, north, east].some((v) => Math.abs(v) > 180)) return null
  if (Math.abs(south) > 90 || Math.abs(north) > 90) return null
  if (Math.abs(north - south) < 1e-4 || Math.abs(east - west) < 1e-4) return null
  return {
    south: Math.min(south, north),
    west: Math.min(west, east),
    north: Math.max(south, north),
    east: Math.max(west, east),
  }
}

export function bboxToString(b: BBox): string {
  return [b.south, b.west, b.north, b.east].join(',')
}

/** Площадь в км² по «плоской» аппроксимации (как в исходном бэкенде). */
export function bboxAreaKm2(b: BBox): number {
  const midLat = (b.south + b.north) / 2
  const kmPerDegLat = 111.32
  const kmPerDegLon = 111.32 * Math.cos((midLat * Math.PI) / 180)
  return Math.max(Math.abs(b.north - b.south) * kmPerDegLat * Math.abs(b.east - b.west) * kmPerDegLon, 0.0001)
}

export function isInside(b: BBox, lat: number, lon: number, bufferPct = 0): boolean {
  const bufLat = (b.north - b.south) * bufferPct
  const bufLon = (b.east - b.west) * bufferPct
  return (
    lat >= b.south - bufLat &&
    lat <= b.north + bufLat &&
    lon >= b.west - bufLon &&
    lon <= b.east + bufLon
  )
}

/**
 * 0..1 — насколько координаты «похожи на обитаемое место».
 * Суша планеты по площади плавает в диапазоне ~0.55..0.95.
 * На закрытых плоскогорьях и островах (Бали, Балийское море — суша 0.9+)
 * лимиты мягкие, городские зоны дают 0.7-0.85.
 */
export function landScore(lat: number, lon: number): number {
  let s = 0.82
  // Арктика / Антарктика
  if (lat > 78) s -= 0.25
  if (lat < -55) s -= 0.5
  // Атлантика
  if (lon < -25 && lat > 12) s -= 0.25
  if (lon < -40 && lat < 5) s -= 0.2
  // Тихий океан (запад, центр, восток)
  if (lon > 150 && lat < 15) s -= 0.3
  if (lon > 178 && lat > 30) s -= 0.3
  if (lon < -140 && lat > 20) s -= 0.25
  // Индийский океан (между Африкой и Зондскими о-вами; Бали на 115° не задет)
  if (lon > 45 && lon < 95 && lat < -5 && lat > -45) s -= 0.3
  // Пустыни: Сахара, Аравия, австралийский аутбэк
  if (lon > -17 && lon < 35 && lat > 15 && lat < 30) s -= 0.12
  if (lon > 35 && lon < 58 && lat > 14 && lat < 30) s -= 0.12
  if (lon > 118 && lon < 145 && lat < -25) s -= 0.1
  return Math.max(0.05, Math.min(0.95, s))
}

type LocationEnv = { YANDEX_GEOCODER_KEY?:string; PORTRAIT_KV?:import('./env').Env['PORTRAIT_KV'] }
export type PlaceInfo = { district?:string; quarter?:string; name: string; lat: number; lon: number; source: string }

/** Реверс-геокодинг координат в город/территорию — с уважением к Бали. */
export async function reversePlace(
  env: LocationEnv,
  lat: number,
  lon: number,
): Promise<PlaceInfo | null> {
  if (env.YANDEX_GEOCODER_KEY) {
    try {
      const r = await fetch(
        `https://geocode-maps.yandex.ru/1.x/?apikey=${encodeURIComponent(env.YANDEX_GEOCODER_KEY)}&geocode=${lon},${lat}&format=json&kind=locality&results=1`,
        { headers: { 'User-Agent': 'QuarterPortrait/2.0' }, signal: AbortSignal.timeout(6000) },
      )
      if (r.ok) {
        const d = (await r.json()) as any
        const members = d?.response?.GeoObjectCollection?.featureMember ?? []
        const name = members[0]?.GeoObject?.name
        const pos = members[0]?.GeoObject?.Point?.pos
        if (name) {
          const [plon, plat] = String(pos || `${lon} ${lat}`).split(' ').map(Number)
          return { name, lat: plat || lat, lon: plon || lon, source: 'yandex' }
        }
      }
    } catch {
      /* fall through */
    }
  }
  return osmLocation(env,lat,lon)
}

// Cache only area names. Never persist the house number or street returned by a geocoder.
export async function osmLocation(env:LocationEnv,lat:number,lon:number):Promise<PlaceInfo|null> {
  const key='locality:v1:'+lat.toFixed(5)+','+lon.toFixed(5)
  try {
    const raw=await env.PORTRAIT_KV?.get(key)
    if(raw) return {...JSON.parse(raw),lat,lon}
  } catch { /* optional cache */ }
  const clean=(v:unknown)=>typeof v==='string' ? v.replace(/[\r\n*#<>]/g,' ').trim().slice(0,90) : ''
  const coords='lat='+lat+'&lon='+lon
  let best:PlaceInfo|null=null
  let city=""
  for(const [source,url] of [
    ['nominatim-address','https://nominatim.openstreetmap.org/reverse?'+coords+'&format=json&accept-language=ru&zoom=18&addressdetails=1'],
    ['photon','https://photon.komoot.io/reverse?'+coords+'&limit=1']
  ]) {
    try {
      const r=await fetch(url,{headers:{'User-Agent':'QuarterPortrait/2.0 (https://portrait.tgmg.workers.dev)'},signal:AbortSignal.timeout(4200)})
      if(!r.ok) continue
      const d=await r.json() as {address?:Record<string,string>;features?:{properties:Record<string,string>}[]}
      const a=d.address||d.features?.[0]?.properties
      if(!a) continue
      const name=clean(a.city||a.town||a.village||a.municipality||a.county||a.state_district||a.state)
      const district=clean(a.city_district||a.borough||a.district||a.suburb)
      const quarter=clean(a.neighbourhood||a.quarter||a.locality||a.city_block||a.suburb)
      city=name||city
      best={lat,lon,source,name:city,district:district!==name?district:'',quarter:quarter!==district&&quarter!==name?quarter:''}
      if(district||quarter) break
    } catch { /* try the other index */ }
  }
  if(best) {
    const {name,district,quarter,source}=best
    try { await env.PORTRAIT_KV?.put(key,JSON.stringify({name,district,quarter,source}),{expirationTtl:district||quarter?86400:600}) } catch {}
  }
  return best
}

export function localityNames(p:PlaceInfo|null) {
  return [p?.district,p?.quarter].filter(Boolean).join(' · ')
}

export type GeoHit = { display_name: string; lat: number; lon: number }

/** Поиск места по названию: Яндекс -> Photon -> Nominatim (как было). */
export async function geocodeSearch(
  env: { YANDEX_GEOCODER_KEY?: string },
  q: string,
): Promise<{ results: GeoHit[]; source: string }> {
  const results: GeoHit[] = []
  const debug: string[] = []

  if (env.YANDEX_GEOCODER_KEY) {
    try {
      const r = await fetch(
        `https://geocode-maps.yandex.ru/1.x/?apikey=${encodeURIComponent(env.YANDEX_GEOCODER_KEY)}&geocode=${encodeURIComponent(q)}&format=json&results=8&lang=ru_RU`,
        { signal: AbortSignal.timeout(8000) },
      )
      debug.push(`yandex_status=${r.status}`)
      if (r.ok) {
        const d = (await r.json()) as any
        const members = d?.response?.GeoObjectCollection?.featureMember ?? []
        for (const m of members) {
          const obj = m.GeoObject || {}
          const name = obj.name || ''
          const desc = obj.description || ''
          const pos = obj?.Point?.pos || ''
          const [lon, lat] = String(pos).split(' ').map(Number)
          if (name && Number.isFinite(lat) && Number.isFinite(lon)) {
            results.push({ display_name: (name + (desc ? ', ' + desc : '')).slice(0, 100), lat, lon })
          }
        }
        if (results.length) return { results, source: 'yandex' }
      }
    } catch (e) {
      debug.push(`yandex_exc=${String(e).slice(0, 60)}`)
    }
  }

  try {
    const r = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7`,
      { headers: { 'User-Agent': 'QuarterPortrait/2.0' }, signal: AbortSignal.timeout(8000) },
    )
    if (r.ok) {
      const d = (await r.json()) as any
      for (const f of d.features || []) {
        const p = f.properties || {}
        const c = f.geometry?.coordinates || [0, 0]
        const parts = [p.name, [p.street, p.housenumber].filter(Boolean).join(" "), p.city || p.county, p.country].filter(Boolean)
        const display = parts.slice(0, 4).join(', ')
        if (display) results.push({ display_name: display.slice(0, 100), lat: Number(c[1]), lon: Number(c[0]) })
      }
      if (results.length) return { results, source: 'photon' }
    }
  } catch (e) {
    debug.push(`photon_exc=${String(e).slice(0, 60)}`)
  }

  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=7&accept-language=ru`,
      { headers: { 'User-Agent': 'QuarterPortrait/2.0' }, signal: AbortSignal.timeout(8000) },
    )
    if (r.ok) {
      const d = (await r.json()) as any[]
      for (const item of d) {
        results.push({
          display_name: String(item.display_name || '').slice(0, 100),
          lat: Number(item.lat || 0),
          lon: Number(item.lon || 0),
        })
      }
    }
  } catch (e) {
    debug.push(`nominatim_exc=${String(e).slice(0, 60)}`)
  }

  return { results, source: 'fallback' }
}
