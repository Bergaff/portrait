// worker/ai.ts
async function askAI(env, prompt, opts = {}) {
  const maxTokens = opts.maxTokens ?? 1200;
  const temperature = opts.temperature ?? 0.5;
  if (env.AI) {
    const model = env.AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
    try {
      const res = await env.AI.run(model, {
        messages: [{ role: "user", content: prompt }],
        max_tokens: maxTokens,
        temperature
      });
      const text = typeof res === "string" ? res : res?.response || "";
      if (text.trim()) return { text: text.trim(), model, ok: true };
    } catch (e) {
      console.warn("Workers AI failed:", String(e));
    }
  }
  if (env.OPENROUTER_API_KEY) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          "HTTP-Referer": "https://portrait.workers.dev",
          "X-Title": "Atlas Quarter Portrait"
        },
        body: JSON.stringify({
          model: env.AI_FALLBACK_MODEL || "meta-llama/llama-3.3-70b-instruct",
          messages: [{ role: "user", content: prompt }],
          max_tokens: maxTokens,
          temperature
        }),
        signal: AbortSignal.timeout(45e3)
      });
      if (r.ok) {
        const d = await r.json();
        const text = d?.choices?.[0]?.message?.content;
        if (text) return { text: String(text).trim(), model: d.model || "openrouter", ok: true };
      }
    } catch (e) {
      console.warn("OpenRouter failed:", String(e));
    }
  }
  return { text: "", model: "none", ok: false };
}
var AI_SYSTEM_RULES = "\u041F\u0420\u0410\u0412\u0418\u041B\u0410: \u043E\u0442\u0432\u0435\u0447\u0430\u0439 \u0422\u041E\u041B\u042C\u041A\u041E \u043F\u0440\u043E \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u0443\u044E \u0441\u0440\u0435\u0434\u0443, \u0440\u0430\u0439\u043E\u043D\u044B, \u0431\u0438\u0437\u043D\u0435\u0441, \u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\u0438\u043A\u0443. \u041D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C, \u0436\u0438\u0432\u043E \u0438 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u043E, \u0431\u0435\u0437 \u0432\u043E\u0434\u044B. \u0415\u0441\u043B\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043C\u0430\u043B\u043E \u2014 \u0447\u0435\u0441\u0442\u043D\u043E \u0441\u043A\u0430\u0436\u0438 \u043E\u0431 \u044D\u0442\u043E\u043C. \u041D\u0435 \u0432\u044B\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439: \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043D\u044B\u0435.";

// worker/geo.ts
function parseBbox(raw) {
  if (typeof raw !== "string") return null;
  const parts = raw.split(",").map((x) => Number(x.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [south, west, north, east] = parts;
  if ([south, west, north, east].some((v) => Math.abs(v) > 180)) return null;
  if (Math.abs(south) > 90 || Math.abs(north) > 90) return null;
  if (Math.abs(north - south) < 1e-4 || Math.abs(east - west) < 1e-4) return null;
  return {
    south: Math.min(south, north),
    west: Math.min(west, east),
    north: Math.max(south, north),
    east: Math.max(west, east)
  };
}
function bboxToString(b) {
  return [b.south, b.west, b.north, b.east].join(",");
}
function bboxAreaKm2(b) {
  const midLat = (b.south + b.north) / 2;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * Math.cos(midLat * Math.PI / 180);
  return Math.max(Math.abs(b.north - b.south) * kmPerDegLat * Math.abs(b.east - b.west) * kmPerDegLon, 1e-4);
}
function landScore(lat, lon) {
  let s = 0.82;
  if (lat > 78) s -= 0.25;
  if (lat < -55) s -= 0.5;
  if (lon < -25 && lat > 12) s -= 0.25;
  if (lon < -40 && lat < 5) s -= 0.2;
  if (lon > 150 && lat < 15) s -= 0.3;
  if (lon > 178 && lat > 30) s -= 0.3;
  if (lon < -140 && lat > 20) s -= 0.25;
  if (lon > 45 && lon < 95 && lat < -5 && lat > -45) s -= 0.3;
  if (lon > -17 && lon < 35 && lat > 15 && lat < 30) s -= 0.12;
  if (lon > 35 && lon < 58 && lat > 14 && lat < 30) s -= 0.12;
  if (lon > 118 && lon < 145 && lat < -25) s -= 0.1;
  return Math.max(0.05, Math.min(0.95, s));
}
async function reversePlace(env, lat, lon) {
  if (env.YANDEX_GEOCODER_KEY) {
    try {
      const r = await fetch(
        `https://geocode-maps.yandex.ru/1.x/?apikey=${encodeURIComponent(env.YANDEX_GEOCODER_KEY)}&geocode=${lon},${lat}&format=json&kind=locality&results=1`,
        { headers: { "User-Agent": "QuarterPortrait/2.0" }, signal: AbortSignal.timeout(6e3) }
      );
      if (r.ok) {
        const d = await r.json();
        const members = d?.response?.GeoObjectCollection?.featureMember ?? [];
        const name = members[0]?.GeoObject?.name;
        const pos = members[0]?.GeoObject?.Point?.pos;
        if (name) {
          const [plon, plat] = String(pos || `${lon} ${lat}`).split(" ").map(Number);
          return { name, lat: plat || lat, lon: plon || lon, source: "yandex" };
        }
      }
    } catch {
    }
  }
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&accept-language=ru&zoom=14`,
      { headers: { "User-Agent": "QuarterPortrait/2.0 (cloudflare workers)" }, signal: AbortSignal.timeout(7e3) }
    );
    if (r.ok) {
      const d = await r.json();
      const a = d.address || {};
      const name = a.city || a.town || a.village || a.municipality || a.county || a.state_district || a.state || "";
      if (name) return { name, lat, lon, source: "nominatim-address" };
      const full = String(d.display_name || "");
      if (full) return { name: full.split(",")[0], lat, lon, source: "nominatim" };
    }
  } catch {
  }
  return null;
}
async function geocodeSearch(env, q) {
  const results = [];
  const debug = [];
  if (env.YANDEX_GEOCODER_KEY) {
    try {
      const r = await fetch(
        `https://geocode-maps.yandex.ru/1.x/?apikey=${encodeURIComponent(env.YANDEX_GEOCODER_KEY)}&geocode=${encodeURIComponent(q)}&format=json&results=8&lang=ru_RU`,
        { signal: AbortSignal.timeout(8e3) }
      );
      debug.push(`yandex_status=${r.status}`);
      if (r.ok) {
        const d = await r.json();
        const members = d?.response?.GeoObjectCollection?.featureMember ?? [];
        for (const m of members) {
          const obj = m.GeoObject || {};
          const name = obj.name || "";
          const desc = obj.description || "";
          const pos = obj?.Point?.pos || "";
          const [lon, lat] = String(pos).split(" ").map(Number);
          if (name && Number.isFinite(lat) && Number.isFinite(lon)) {
            results.push({ display_name: (name + (desc ? ", " + desc : "")).slice(0, 100), lat, lon });
          }
        }
        if (results.length) return { results, source: "yandex" };
      }
    } catch (e) {
      debug.push(`yandex_exc=${String(e).slice(0, 60)}`);
    }
  }
  try {
    const r = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7&lang=ru`,
      { headers: { "User-Agent": "QuarterPortrait/2.0" }, signal: AbortSignal.timeout(8e3) }
    );
    if (r.ok) {
      const d = await r.json();
      for (const f of d.features || []) {
        const p = f.properties || {};
        const c = f.geometry?.coordinates || [0, 0];
        const parts = [p.name, p.street, p.city || p.county, p.country].filter(Boolean);
        const display = parts.slice(0, 4).join(", ");
        if (display) results.push({ display_name: display.slice(0, 100), lat: Number(c[1]), lon: Number(c[0]) });
      }
      if (results.length) return { results, source: "photon" };
    }
  } catch (e) {
    debug.push(`photon_exc=${String(e).slice(0, 60)}`);
  }
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=7&accept-language=ru`,
      { headers: { "User-Agent": "QuarterPortrait/2.0" }, signal: AbortSignal.timeout(8e3) }
    );
    if (r.ok) {
      const d = await r.json();
      for (const item of d) {
        results.push({
          display_name: String(item.display_name || "").slice(0, 100),
          lat: Number(item.lat || 0),
          lon: Number(item.lon || 0)
        });
      }
    }
  } catch (e) {
    debug.push(`nominatim_exc=${String(e).slice(0, 60)}`);
  }
  return { results, source: "fallback" };
}

// worker/analysis.ts
var TYPE_TO_CATEGORY = {
  // Еда
  cafe: "\u0415\u0434\u0430",
  coffee_shop: "\u0415\u0434\u0430",
  restaurant: "\u0415\u0434\u0430",
  bakery: "\u0415\u0434\u0430",
  bar: "\u0415\u0434\u0430",
  fast_food_restaurant: "\u0415\u0434\u0430",
  ice_cream_shop: "\u0415\u0434\u0430",
  meal_takeaway: "\u0415\u0434\u0430",
  // Здоровье
  pharmacy: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  doctor: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  dentist: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  hospital: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  veterinary_care: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  medical_clinic: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  // Шопинг
  supermarket: "\u0428\u043E\u043F\u0438\u043D\u0433",
  convenience_store: "\u0428\u043E\u043F\u0438\u043D\u0433",
  clothing_store: "\u0428\u043E\u043F\u0438\u043D\u0433",
  gift_shop: "\u0428\u043E\u043F\u0438\u043D\u0433",
  jewelry_store: "\u0428\u043E\u043F\u0438\u043D\u0433",
  book_store: "\u0428\u043E\u043F\u0438\u043D\u0433",
  shoe_store: "\u0428\u043E\u043F\u0438\u043D\u0433",
  electronics_store: "\u0428\u043E\u043F\u0438\u043D\u0433",
  // Красота
  beauty_salon: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  hair_salon: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  massage: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  spa: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  nail_salon: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  // Спорт
  gym: "\u0421\u043F\u043E\u0440\u0442",
  fitness_center: "\u0421\u043F\u043E\u0440\u0442",
  yoga_studio: "\u0421\u043F\u043E\u0440\u0442",
  sports_complex: "\u0421\u043F\u043E\u0440\u0442",
  swimming_pool: "\u0421\u043F\u043E\u0440\u0442",
  // Образование
  school: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435",
  preschool: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435",
  university: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435",
  library: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435",
  language_school: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435",
  // Досуг
  tourist_attraction: "\u0414\u043E\u0441\u0443\u0433",
  museum: "\u0414\u043E\u0441\u0443\u0433",
  movie_theater: "\u0414\u043E\u0441\u0443\u0433",
  night_club: "\u0414\u043E\u0441\u0443\u0433",
  park: "\u0414\u043E\u0441\u0443\u0433",
  art_gallery: "\u0414\u043E\u0441\u0443\u0433",
  // Авто
  car_repair: "\u0410\u0432\u0442\u043E",
  car_wash: "\u0410\u0432\u0442\u043E",
  gas_station: "\u0410\u0432\u0442\u043E",
  parking: "\u0410\u0432\u0442\u043E",
  // Финансы
  bank: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
  atm: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
  // Услуги
  laundry: "\u0423\u0441\u043B\u0443\u0433\u0438",
  post_office: "\u0423\u0441\u043B\u0443\u0433\u0438",
  travel_agency: "\u0423\u0441\u043B\u0443\u0433\u0438",
  coworking_space: "\u0423\u0441\u043B\u0443\u0433\u0438",
  // Госучреждения
  city_hall: "\u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F",
  police: "\u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F",
  local_government_office: "\u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F"
};
function categoryOf(place) {
  for (const t of place.types || []) {
    const c = TYPE_TO_CATEGORY[t];
    if (c) return c;
  }
  return "\u0414\u0440\u0443\u0433\u043E\u0435";
}
function countCategories(places) {
  const result = {};
  for (const p of places) {
    const c = categoryOf(p);
    if (c === "\u0414\u0440\u0443\u0433\u043E\u0435") continue;
    result[c] = (result[c] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(result).sort((a, b) => b[1] - a[1]));
}
function calculateScores(places, bbox, withRatingBonus = true) {
  const area = Math.max(bboxAreaKm2(bbox), 0.01);
  const alive = places.filter((p) => p.status !== "CLOSED_PERMANENTLY");
  const total = Math.max(alive.length, 1);
  const cats = countCategories(alive);
  const ratings = alive.filter((p) => p.rating > 0).map((p) => p.rating);
  const avgRating = ratings.length ? Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length * 10) / 10 : 0;
  const food = Math.min(100, Math.round((cats["\u0415\u0434\u0430"] || 0) / total * 280));
  const health = Math.min(100, Math.round((cats["\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435"] || 0) / area / 5 * 100));
  const sport = Math.min(100, Math.round((cats["\u0421\u043F\u043E\u0440\u0442"] || 0) / area / 3 * 100));
  const edu = Math.min(100, Math.round((cats["\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435"] || 0) / area / 2 * 100));
  const shop = Math.min(100, Math.round((cats["\u0428\u043E\u043F\u0438\u043D\u0433"] || 0) / total * 220));
  const fun = Math.min(100, Math.round((cats["\u0414\u043E\u0441\u0443\u0433"] || 0) / area / 3 * 100));
  const density = Math.min(100, Math.round(total / area / 150 * 100));
  const diversity = Math.min(100, Math.round(Object.keys(cats).length / 10 * 100));
  const ratingBonus = withRatingBonus && avgRating > 3 ? Math.round((avgRating - 3) * 5) : 0;
  const overall = Math.min(
    100,
    Math.round(
      density * 0.15 + food * 0.15 + health * 0.15 + sport * 0.1 + edu * 0.1 + shop * 0.15 + diversity * 0.15 + ratingBonus
    )
  );
  return {
    overall,
    density,
    food,
    health,
    sport,
    education: edu,
    shopping: shop,
    entertainment: fun,
    diversity,
    area_km2: Math.round(area * 1e3) / 1e3,
    total_places: places.length,
    avg_rating: avgRating,
    poi_density: Math.round(places.length / area * 10) / 10,
    open_now: alive.filter((p) => p.open_now === true).length,
    closed_permanently: places.filter((p) => p.status === "CLOSED_PERMANENTLY").length,
    closed_temporarily: places.filter((p) => p.status === "CLOSED_TEMPORARILY").length,
    unknown_status: places.filter((p) => p.status === "UNKNOWN").length
  };
}
function buildAlerts(places, diff) {
  const alerts = [];
  const closedForever = places.filter((p) => p.status === "CLOSED_PERMANENTLY");
  const closedTemp = places.filter((p) => p.status === "CLOSED_TEMPORARILY");
  const closedNow = places.filter((p) => p.status === "OPERATIONAL" && p.open_now === false);
  if (closedForever.length) {
    alerts.push({
      kind: "closed_forever",
      title: "\u0417\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430",
      detail: "\u041D\u0435 \u0442\u0440\u0430\u0442\u044C\u0442\u0435 \u0434\u043E\u0440\u043E\u0433\u0443: \u044D\u0442\u0438 \u0442\u043E\u0447\u043A\u0438 \u043F\u043E\u043C\u0435\u0447\u0435\u043D\u044B \u0437\u0430\u043A\u0440\u044B\u0442\u044B\u043C\u0438 \u0432 \u043A\u0430\u0440\u0442\u0430\u0445.",
      names: closedForever.slice(0, 6).map((p) => p.name)
    });
  }
  if (closedTemp.length) {
    alerts.push({
      kind: "closed_now",
      title: "\u0412\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435 \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442",
      detail: "\u041C\u043E\u0436\u0435\u0442 \u0431\u044B\u0442\u044C \u0440\u0435\u043C\u043E\u043D\u0442 \u0438\u043B\u0438 \u0441\u0435\u0437\u043E\u043D\u043D\u043E\u0441\u0442\u044C \u2014 \u043B\u0443\u0447\u0448\u0435 \u0443\u0442\u043E\u0447\u043D\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0434 \u0432\u0438\u0437\u0438\u0442\u043E\u043C.",
      names: closedTemp.slice(0, 6).map((p) => p.name)
    });
  }
  if (closedNow.length >= 3) {
    alerts.push({
      kind: "closed_now",
      title: `\u0421\u0435\u0439\u0447\u0430\u0441 \u0437\u0430\u043A\u0440\u044B\u0442\u043E: ${closedNow.length}`,
      detail: "\u0427\u0430\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u044B \u043D\u0430 \u043C\u043E\u043C\u0435\u043D\u0442 \u0430\u043D\u0430\u043B\u0438\u0437\u0430.",
      names: closedNow.slice(0, 6).map((p) => p.name)
    });
  }
  const gems = places.filter((p) => p.status === "OPERATIONAL" && p.rating >= 4.6 && p.reviews_count >= 15 && p.reviews_count <= 500).sort((a, b) => b.rating - a.rating || b.reviews_count - a.reviews_count).slice(0, 4);
  if (gems.length) {
    alerts.push({
      kind: "hidden_gem",
      title: "\u0412\u044B\u0441\u043E\u043A\u0438\u0439 \u0440\u0435\u0439\u0442\u0438\u043D\u0433 \u0431\u0435\u0437 \u0442\u043E\u043B\u043F\u044B",
      detail: "\u041E\u0442\u043B\u0438\u0447\u043D\u044B\u0435 \u043E\u0446\u0435\u043D\u043A\u0438 \u043F\u0440\u0438 \u043D\u0435\u0431\u043E\u043B\u044C\u0448\u043E\u043C \u0447\u0438\u0441\u043B\u0435 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u2014 \u0447\u0430\u0441\u0442\u043E \u044D\u0442\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0435 \u043C\u0435\u0441\u0442\u0430.",
      names: gems.map((p) => `${p.name} \u2605${p.rating}`)
    });
  }
  const traps = places.filter((p) => p.reviews_count >= 400 && p.rating > 0 && p.rating < 3.9).sort((a, b) => b.reviews_count - a.reviews_count).slice(0, 3);
  if (traps.length) {
    alerts.push({
      kind: "tourist_trap",
      title: "\u041C\u043D\u043E\u0433\u043E \u043E\u0442\u0437\u044B\u0432\u043E\u0432, \u043D\u0438\u0437\u043A\u0438\u0439 \u0440\u0435\u0439\u0442\u0438\u043D\u0433",
      detail: "\u0422\u043E\u043B\u043F\u0430 \u0435\u0441\u0442\u044C, \u0430 \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u043E \u0445\u0440\u043E\u043C\u0430\u0435\u0442 \u2014 \u0447\u0430\u0449\u0435 \u0432\u0441\u0435\u0433\u043E \u044D\u0442\u043E \u0442\u0443\u0440\u0438\u0441\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u0442\u043E\u0447\u043A\u0438.",
      names: traps.map((p) => `${p.name} \u2605${p.rating}`)
    });
  }
  if (diff.available && (diff.opened > 0 || diff.closed > 0 || diff.vanished > 0)) {
    const names = diff.items.filter((i) => i.type !== "vanished").slice(0, 6).map((i) => `${i.type === "closed" ? "\u2715" : "\uFF0B"} ${i.name}`);
    alerts.push({ kind: "new", title: "\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0441 \u043F\u0440\u043E\u0448\u043B\u043E\u0433\u043E \u0441\u043B\u0435\u043F\u043A\u0430", detail: diff.headline, names });
  }
  return alerts;
}
function findGaps(cats, scores) {
  const gaps = [];
  const essential = [
    { cat: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435", ok: 8, hint: "\u0430\u043F\u0442\u0435\u043A\u0430/\u043A\u043B\u0438\u043D\u0438\u043A\u0430 \u0432 \u043F\u0435\u0448\u0435\u0439 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E\u0441\u0442\u0438" },
    { cat: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435", ok: 3, hint: "\u0448\u043A\u043E\u043B\u044B \u0438 \u0441\u0430\u0434\u0438\u043A\u0438 \u0434\u043B\u044F \u0441\u0435\u043C\u0435\u0439 \u0441 \u0434\u0435\u0442\u044C\u043C\u0438" },
    { cat: "\u0421\u043F\u043E\u0440\u0442", ok: 3, hint: "\u0441\u043F\u043E\u0440\u0442\u0437\u0430\u043B\u044B, \u0439\u043E\u0433\u0430, \u0431\u0430\u0441\u0441\u0435\u0439\u043D\u044B" },
    { cat: "\u0423\u0441\u043B\u0443\u0433\u0438", ok: 4, hint: "\u0431\u044B\u0442\u043E\u0432\u044B\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u044B: \u043F\u0440\u0430\u0447\u0435\u0447\u043D\u0430\u044F, \u043F\u043E\u0447\u0442\u0430, \u0445\u0438\u043C\u0447\u0438\u0441\u0442\u043A\u0430" },
    { cat: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B", ok: 3, hint: "\u0431\u0430\u043D\u043A\u043E\u043C\u0430\u0442\u044B \u0438 \u043E\u0442\u0434\u0435\u043B\u0435\u043D\u0438\u044F \u0431\u0430\u043D\u043A\u043E\u0432" },
    { cat: "\u0414\u043E\u0441\u0443\u0433", ok: 3, hint: "\u043C\u0435\u0441\u0442\u0430, \u043A\u0443\u0434\u0430 \u0441\u0445\u043E\u0434\u0438\u0442\u044C \u0432\u0435\u0447\u0435\u0440\u043E\u043C" },
    { cat: "\u0415\u0434\u0430", ok: 10, hint: "\u043A\u0430\u0444\u0435 \u0438 \u0440\u0435\u0441\u0442\u043E\u0440\u0430\u043D\u044B" }
  ];
  for (const e of essential) {
    const count = cats[e.cat] || 0;
    if (count < e.ok) {
      gaps.push({
        category: e.cat,
        count,
        verdict: count === 0 ? `\u043D\u0435\u0442 \u043D\u0438 \u043E\u0434\u043D\u043E\u0433\u043E \u043E\u0431\u044A\u0435\u043A\u0442\u0430 \u2014 ${e.hint}` : `\u043C\u0430\u043B\u043E (${count}) \u2014 ${e.hint}`
      });
    }
  }
  const food = cats["\u0415\u0434\u0430"] || 0;
  const others = Object.entries(cats).filter(([k]) => k !== "\u0415\u0434\u0430").reduce((a, [, v]) => a + v, 0);
  if (food > 0 && others > 0 && food / others > 0.9) {
    gaps.push({
      category: "\u0411\u0430\u043B\u0430\u043D\u0441",
      count: food,
      verdict: "\u0441\u0438\u043B\u044C\u043D\u044B\u0439 \u043F\u0435\u0440\u0435\u043A\u043E\u0441 \u0432 \u0435\u0434\u0443 \u2014 \u0434\u043B\u044F \u0436\u0438\u0442\u0435\u043B\u0435\u0439 \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442 \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u0432 \u043D\u0435-\u0435\u0434\u0430"
    });
  }
  if (scores.density < 8) {
    gaps.push({ category: "\u041F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C", count: scores.density, verdict: "\u043D\u0438\u0437\u043A\u0430\u044F \u043F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C POI \u2014 \u0440\u0430\u0439\u043E\u043D \u0431\u043E\u043B\u044C\u0448\u0435 \xAB\u043F\u0440\u043E\u0435\u0437\u0434\u043D\u043E\u0439\xBB, \u0447\u0435\u043C \xAB\u0436\u0438\u043B\u043E\u0439\xBB" });
  }
  return gaps;
}
function buildBrief(city, scores, cats, diff) {
  const top = Object.entries(cats).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(", ");
  const level = scores.overall >= 70 ? "\u0441\u0438\u043B\u044C\u043D\u044B\u0439" : scores.overall >= 45 ? "\u0441\u0440\u0435\u0434\u043D\u0438\u0439" : scores.overall >= 25 ? "\u0441\u043B\u0430\u0431\u044B\u0439" : "\u043E\u0447\u0435\u043D\u044C \u0441\u043B\u0430\u0431\u044B\u0439";
  const bullets = [];
  bullets.push(`\u0418\u043D\u0434\u0435\u043A\u0441 ${scores.overall}/100 \u2014 ${level} \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u043F\u0440\u043E\u0444\u0438\u043B\u044C (${scores.total_places} \u043C\u0435\u0441\u0442 \u043D\u0430 ${scores.area_km2} \u043A\u043C\xB2).`);
  if (top) bullets.push(`\u042F\u0434\u0440\u043E \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u044B: ${top}.`);
  if (scores.avg_rating) bullets.push(`\u0421\u0440\u0435\u0434\u043D\u0438\u0439 \u0440\u0435\u0439\u0442\u0438\u043D\u0433 \u2605${scores.avg_rating} \u043F\u043E \u043A\u0430\u0440\u0442\u0430\u043C.`);
  if (diff.available) bullets.push(diff.headline);
  const watchouts = [];
  if (scores.closed_permanently) watchouts.push(`${scores.closed_permanently} \u0442\u043E\u0447\u0435\u043A \u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430 \u2014 \u0443\u0436\u0435 \u043D\u0435 \u0432 \u0441\u0447\u0451\u0442.`);
  if (scores.closed_temporarily) watchouts.push(`${scores.closed_temporarily} \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435 \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442.`);
  if (scores.density < 15) watchouts.push("\u041D\u0438\u0437\u043A\u0430\u044F \u043F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C: \u043F\u0435\u0448\u043A\u043E\u043C \u043C\u0430\u043B\u043E \u0447\u0442\u043E \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E, \u043D\u0443\u0436\u0435\u043D \u0442\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442.");
  if (!city || city === "area") watchouts.push("\u0422\u043E\u0447\u043D\u043E\u0435 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043C\u0435\u0441\u0442\u0430 \u043D\u0435 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u043B\u043E\u0441\u044C \u2014 \u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0433\u0440\u0430\u043D\u0438\u0446\u044B \u0437\u043E\u043D\u044B.");
  const gaps = findGaps(cats, scores);
  const recommendation = gaps.length ? `\u041D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442: ${gaps.slice(0, 3).map((g) => g.category.toLowerCase()).join(", ")}.` : "\u041D\u0430\u0431\u043E\u0440 \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u0432 \u0441\u0431\u0430\u043B\u0430\u043D\u0441\u0438\u0440\u043E\u0432\u0430\u043D \u2014 \u043D\u0438\u0448\u0430 \u0438\u0449\u0435\u0442\u0441\u044F \u0432 \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u0435, \u0430 \u043D\u0435 \u0432 \u043A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u0435.";
  const diffLine = diff.available ? ` ${diff.headline}` : "";
  return {
    headline: `${city || "\u0420\u0430\u0439\u043E\u043D"}: \u0438\u043D\u0434\u0435\u043A\u0441 ${scores.overall}/100.${diffLine}`,
    bullets,
    watchouts,
    recommendation
  };
}
function reportFallbackMarkdown(city, scores, cats, places, diff) {
  const brief = buildBrief(city, scores, cats, diff);
  const topRated = places.filter((p) => p.status === "OPERATIONAL" && p.rating > 0).sort((a, b) => b.rating - a.rating || b.reviews_count - a.reviews_count).slice(0, 6);
  const closed = places.filter((p) => p.status !== "OPERATIONAL" && p.status !== "UNKNOWN").slice(0, 6);
  const gaps = findGaps(cats, scores);
  let md = `## \u0425\u0430\u0440\u0430\u043A\u0442\u0435\u0440 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430
${brief.headline} ${brief.bullets.join(" ")}

`;
  md += `## \u0427\u0442\u043E \u0432\u043D\u0443\u0442\u0440\u0438
`;
  for (const [k, v] of Object.entries(cats).slice(0, 8)) md += `- ${k}: ${v}
`;
  md += `
## \u041A\u0443\u0434\u0430 \u0441\u0442\u043E\u0438\u0442 \u0441\u0445\u043E\u0434\u0438\u0442\u044C
`;
  if (topRated.length) for (const p of topRated) md += `- **${p.name}** \u2605${p.rating || "\u2014"} (${p.reviews_count} \u043E\u0442\u0437\u044B\u0432\u043E\u0432)
`;
  else md += "- \u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043C\u0435\u0441\u0442 \u0441 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u043C \u0432 \u044D\u0442\u043E\u0439 \u0437\u043E\u043D\u0435\n";
  md += `
## \u041A\u0443\u0434\u0430 \u043B\u0443\u0447\u0448\u0435 \u043D\u0435 \u0445\u043E\u0434\u0438\u0442\u044C
`;
  if (closed.length) for (const p of closed) md += `- ${p.name} \u2014 ${p.status === "CLOSED_PERMANENTLY" ? "\u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430" : "\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u043E"}
`;
  else md += "- \u042F\u0432\u043D\u044B\u0445 \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u043D\u044B\u0445 \u0442\u043E\u0447\u0435\u043A \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E\n";
  md += `
## \u041F\u043B\u044E\u0441\u044B
`;
  for (const b of brief.bullets.slice(0, 2)) md += `- ${b}
`;
  md += `
## \u041C\u0438\u043D\u0443\u0441\u044B
`;
  for (const w of brief.watchouts.length ? brief.watchouts : ["\u0421\u0443\u0449\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0445 \u043C\u0438\u043D\u0443\u0441\u043E\u0432 \u043D\u0435 \u0432\u044B\u044F\u0432\u043B\u0435\u043D\u043E"]) md += `- ${w}
`;
  md += `
## \u0418\u0434\u0435\u0438 \u0434\u043B\u044F \u0431\u0438\u0437\u043D\u0435\u0441\u0430
`;
  for (const g of gaps.length ? gaps : [{ category: "\u041A\u0430\u0447\u0435\u0441\u0442\u0432\u043E", verdict: "\u0441\u0442\u0430\u0432\u043A\u0430 \u043D\u0430 \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u043E \u0438 \u0441\u043F\u0435\u0446\u0438\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u044E, \u0430 \u043D\u0435 \u043D\u0430 \u043D\u043E\u0432\u0443\u044E \u0442\u043E\u0447\u043A\u0443" }])
    md += `- ${g.category}: ${g.verdict}
`;
  md += `
## \u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C
${brief.bullets.find((b) => b.includes("\u0441\u043B\u0435\u043F")) || "\u041F\u0435\u0440\u0432\u044B\u0439 \u0441\u043B\u0435\u043F\u043E\u043A \u0437\u043E\u043D\u044B \u2014 \u0434\u0430\u043B\u044C\u0448\u0435 \u043F\u043E\u043A\u0430\u0436\u0435\u043C \u0434\u0438\u043D\u0430\u043C\u0438\u043A\u0443"}
`;
  return md;
}

// worker/geo-verify.ts
async function verifyArea(env, bbox, poiCount) {
  const lat = (bbox.south + bbox.north) / 2;
  const lon = (bbox.west + bbox.east) / 2;
  const land = landScore(lat, lon);
  const place = await reversePlace(env, lat, lon);
  const name = place?.name || "";
  if (land < 0.4) {
    return {
      ok: false,
      kind: "ocean",
      confidence: 0.9,
      place_name: name,
      lat,
      lon,
      land,
      message: "\u041F\u043E\u0445\u043E\u0436\u0435, \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u2014 \u043E\u0442\u043A\u0440\u044B\u0442\u0430\u044F \u0432\u043E\u0434\u0430 \u0438\u043B\u0438 \u043F\u0443\u0441\u0442\u044B\u043D\u044F. \u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0436\u0438\u043B\u043E\u0439 \u043A\u0432\u0430\u0440\u0442\u0430\u043B."
    };
  }
  if (poiCount === null) {
    return {
      ok: true,
      kind: name ? "city" : "unknown",
      confidence: name ? 0.7 : 0.5,
      place_name: name,
      lat,
      lon,
      land,
      message: name ? `\u0417\u043E\u043D\u0430 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u0430: ${name}` : "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043C\u0435\u0441\u0442\u0430 \u043D\u0435 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u043B\u043E\u0441\u044C"
    };
  }
  if (poiCount > 0) {
    return {
      ok: true,
      kind: "city",
      confidence: Math.min(0.98, 0.5 + land / 2),
      place_name: name,
      lat,
      lon,
      land,
      message: name ? `\u0417\u043E\u043D\u0430 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u0430: ${name} \xB7 ${poiCount} \u043C\u0435\u0441\u0442` : `${poiCount} \u043C\u0435\u0441\u0442 \u0432 \u0437\u043E\u043D\u0435`
    };
  }
  return {
    ok: true,
    kind: name ? "sparse" : "unknown",
    confidence: name ? 0.45 : 0.3,
    place_name: name,
    lat,
    lon,
    land,
    message: name ? `${name}: \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u044B\u043C \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F\u043C \u043D\u0435 \u043D\u0430\u0448\u043B\u043E\u0441\u044C. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0440\u0430\u0441\u0448\u0438\u0440\u0438\u0442\u044C \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u0438\u043B\u0438 \u0441\u043C\u0435\u043D\u0438\u0442\u044C \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438.` : "\u0417\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043D\u0435 \u043D\u0430\u0448\u043B\u043E\u0441\u044C, \u0438 \u043C\u0435\u0441\u0442\u043E \u043D\u0435 \u043E\u043F\u043E\u0437\u043D\u0430\u043D\u043E. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435, \u0447\u0442\u043E \u044D\u0442\u043E \u043D\u0435 \u0432\u043E\u0434\u0430/\u043F\u0443\u0441\u0442\u044B\u043D\u044F."
  };
}

// worker/osm.ts
var OVERPASS_SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
];
var CATEGORY_KEYWORDS = {
  \u0415\u0434\u0430: ["cafe", "restaurant", "fast_food", "bar", "pub", "food_court", "ice_cream"],
  \u0428\u043E\u043F\u0438\u043D\u0433: ["clothes", "shoes", "jewelry", "convenience", "supermarket", "books", "gift", "electronics", "mobile_phone", "florist", "kiosk", "mall", "department_store"],
  \u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435: ["pharmacy", "clinic", "dentist", "doctors", "hospital", "veterinary", "optician"],
  \u041A\u0440\u0430\u0441\u043E\u0442\u0430: ["beauty", "hairdresser", "massage", "nail_salon"],
  \u0424\u0438\u043D\u0430\u043D\u0441\u044B: ["bank", "atm", "bureau_de_change"],
  \u0421\u043F\u043E\u0440\u0442: ["gym", "fitness_centre", "sports_centre", "swimming_pool", "yoga"],
  \u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435: ["school", "kindergarten", "university", "library", "language_school"],
  \u0414\u043E\u0441\u0443\u0433: ["cinema", "theatre", "museum", "playground", "nightclub", "park", "arts_centre"],
  \u0410\u0432\u0442\u043E: ["car_repair", "car_wash", "fuel", "parking"],
  \u0423\u0441\u043B\u0443\u0433\u0438: ["laundry", "dry_cleaning", "tailor", "post_office"]
};
function osmCategory(amenity) {
  for (const [cat, list] of Object.entries(CATEGORY_KEYWORDS)) {
    if (list.includes(amenity)) return cat;
  }
  return "\u0434\u0440\u0443\u0433\u043E\u0435";
}
function overpassQuery(b) {
  const box = `${b.south},${b.west},${b.north},${b.east}`;
  let q = "[out:json][timeout:30];(";
  for (const k of ["amenity", "shop", "leisure", "tourism", "office"]) {
    q += `node["${k}"](${box});`;
    q += `way["${k}"](${box});`;
  }
  q += ");out center tags;";
  return q;
}
async function fetchOsmPlaces(bbox, limit = 1500) {
  const q = overpassQuery(bbox);
  for (const server of OVERPASS_SERVERS) {
    try {
      const r = await fetch(server, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "User-Agent": "QuarterPortrait/2.0 (cloudflare workers)"
        },
        body: `data=${encodeURIComponent(q)}`,
        signal: AbortSignal.timeout(35e3)
      });
      if (!r.ok) continue;
      const d = await r.json();
      const elements = d.elements || [];
      if (!elements.length) continue;
      const out = [];
      for (const el of elements) {
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const tags = el.tags || {};
        const amenity = tags.amenity || tags.shop || tags.leisure || tags.tourism || tags.office || "";
        out.push({
          id: `osm:${el.type}:${el.id}`,
          name: tags["name:ru"] || tags.name || "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F",
          lat,
          lon,
          category: osmCategory(amenity),
          types: [amenity].filter(Boolean),
          rating: 0,
          reviews_count: 0,
          status: "UNKNOWN",
          open_now: null,
          price_level: null,
          address: [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" "),
          source: "osm",
          fetched_at: Date.now()
        });
        if (out.length >= limit) break;
      }
      if (out.length) return out;
    } catch {
      continue;
    }
  }
  return [];
}

// worker/places.ts
var FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.location",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.types",
  "places.rating",
  "places.userRatingCount",
  "places.businessStatus",
  "places.regularOpeningHours.openNow",
  "places.priceLevel",
  "places.shortFormattedAddress"
].join(",");
var CATEGORY_TYPES = {
  \u0415\u0434\u0430: ["cafe", "restaurant", "bakery", "bar", "fast_food_restaurant", "coffee_shop", "ice_cream_shop"],
  \u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435: ["pharmacy", "doctor", "dentist", "hospital", "veterinary_care"],
  \u0428\u043E\u043F\u0438\u043D\u0433: ["supermarket", "clothing_store", "convenience_store", "gift_shop", "jewelry_store", "book_store", "shoe_store"],
  \u041A\u0440\u0430\u0441\u043E\u0442\u0430: ["beauty_salon", "hair_salon", "massage", "spa", "nail_salon"],
  \u0421\u043F\u043E\u0440\u0442: ["gym", "fitness_center", "yoga_studio", "sports_complex", "swimming_pool"],
  \u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435: ["school", "preschool", "university", "library", "language_school"],
  \u0414\u043E\u0441\u0443\u0433: ["tourist_attraction", "museum", "movie_theater", "night_club", "park", "art_gallery"],
  \u0410\u0432\u0442\u043E: ["car_repair", "car_wash", "gas_station", "parking"],
  \u0424\u0438\u043D\u0430\u043D\u0441\u044B: ["bank", "atm"],
  \u0423\u0441\u043B\u0443\u0433\u0438: ["laundry", "post_office", "travel_agency", "coworking_space"],
  \u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F: ["city_hall", "police", "local_government_office"]
};
function placesConfigured(env) {
  return Boolean(env.GOOGLE_MAPS_API_KEY);
}
async function searchNearby(env, lat, lon, radius, includedTypes, maxResultCount = 20) {
  const key = env.GOOGLE_MAPS_API_KEY;
  if (!key) return [];
  const body = {
    locationRestriction: { circle: { center: { latitude: lat, longitude: lon }, radius } },
    maxResultCount: Math.min(Math.max(maxResultCount, 1), 20),
    rankPreference: "POPULARITY",
    languageCode: "ru"
  };
  if (includedTypes.length) body.includedTypes = includedTypes;
  const r = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": FIELD_MASK
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12e3)
  });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new Error(`Places ${r.status}: ${text.slice(0, 200)}`);
  }
  const data = await r.json();
  return (data.places || []).map((p) => {
    const plat = p.location?.latitude;
    const plon = p.location?.longitude;
    if (!p.id || !Number.isFinite(plat) || !Number.isFinite(plon)) return null;
    const status = p.businessStatus || "UNKNOWN";
    return {
      id: p.id,
      name: p.displayName?.text || "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F",
      lat: plat,
      lon: plon,
      category: p.primaryTypeDisplayName?.text || p.primaryType || "\u0434\u0440\u0443\u0433\u043E\u0435",
      types: p.types || [],
      rating: Number(p.rating || 0),
      reviews_count: Number(p.userRatingCount || 0),
      status,
      open_now: typeof p.regularOpeningHours?.openNow === "boolean" ? p.regularOpeningHours.openNow : null,
      price_level: p.priceLevel || null,
      address: p.shortFormattedAddress || "",
      source: "google",
      fetched_at: Date.now()
    };
  }).filter((x) => x !== null);
}
async function collectPlaces(env, bbox, categories, opts = {}) {
  const radius = Math.min(Math.max(opts.radius ?? 1e3, 200), 5e3);
  const maxRequests = Math.min(Math.max(opts.maxRequests ?? 9, 1), 20);
  const areaKm2 = bboxAreaKm2(bbox);
  const spanLat = bbox.north - bbox.south;
  const spanLon = bbox.east - bbox.west;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = 111.32 * Math.cos((bbox.south + bbox.north) / 2 * Math.PI / 180);
  const stepKm = radius / 1e3 * 1.6;
  const cellsLat = Math.max(1, Math.ceil(spanLat * kmPerDegLat / stepKm));
  const cellsLon = Math.max(1, Math.ceil(spanLon * kmPerDegLon / stepKm));
  const centers = [];
  for (let i = 0; i < cellsLat; i++) {
    for (let j = 0; j < cellsLon; j++) {
      centers.push({
        lat: bbox.south + (i + 0.5) * spanLat / cellsLat,
        lon: bbox.west + (j + 0.5) * spanLon / cellsLon
      });
    }
  }
  let used = centers;
  let truncated = false;
  if (centers.length > maxRequests) {
    truncated = true;
    used = [];
    for (let k = 0; k < maxRequests; k++) {
      used.push(centers[Math.round(k * (centers.length - 1) / (maxRequests - 1))]);
    }
  }
  const includedTypes = [...new Set(categories.flatMap((c) => CATEGORY_TYPES[c] || []))].slice(0, 40);
  const seen = /* @__PURE__ */ new Map();
  let requests = 0;
  let lastError = null;
  for (let i = 0; i < used.length; i += 3) {
    const chunk = used.slice(i, i + 3);
    const results = await Promise.allSettled(
      chunk.map((c) => searchNearby(env, c.lat, c.lon, radius, includedTypes, 20))
    );
    for (const res of results) {
      requests++;
      if (res.status === "fulfilled") {
        for (const p of res.value) if (!seen.has(p.id)) seen.set(p.id, p);
      } else {
        lastError = res.reason;
      }
    }
  }
  const places = [...seen.values()];
  const note = truncated ? `\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0431\u043E\u043B\u044C\u0448\u0430\u044F (${areaKm2.toFixed(1)} \u043A\u043C\xB2) \u2014 \u043E\u043F\u0440\u043E\u0448\u0435\u043D\u043E ${used.length} \u0438\u0437 ${centers.length} \u0441\u0435\u043A\u0442\u043E\u0440\u043E\u0432, \u0434\u0430\u043D\u043D\u044B\u0435 \u0432\u044B\u0431\u043E\u0440\u043E\u0447\u043D\u044B\u0435.` : `\u041E\u0431\u043B\u0430\u0441\u0442\u044C ${areaKm2.toFixed(1)} \u043A\u043C\xB2, \u0440\u0430\u0434\u0438\u0443\u0441 \u043F\u043E\u0438\u0441\u043A\u0430 ${radius} \u043C, \u0441\u0435\u043A\u0442\u043E\u0440\u043E\u0432: ${used.length}.`;
  if (places.length === 0 && lastError) {
    throw new Error(String(lastError?.message || lastError));
  }
  return { places, requests, truncated, radius, coverage_note: note };
}

// worker/snapshots.ts
var GEO_PRECISION = 3;
function snapshotKey(bbox, _city = "") {
  const lat = ((bbox.south + bbox.north) / 2).toFixed(GEO_PRECISION);
  const lon = ((bbox.west + bbox.east) / 2).toFixed(GEO_PRECISION);
  return `${lat}_${lon}`;
}
function kvKey(key) {
  return `snapshot:${key}`;
}
async function readSnapshot(env, key) {
  try {
    const raw = await env.PORTRAIT_KV.get(kvKey(key));
    if (!raw) return null;
    const snap = JSON.parse(raw);
    if (!snap || snap.version !== 2) return null;
    return snap;
  } catch {
    return null;
  }
}
function toSnapshotPlace(p, storeNames) {
  const item = {
    id: p.id,
    category: p.category,
    types: p.types,
    open_now: p.open_now,
    lat: p.lat,
    lon: p.lon,
    rating: p.rating,
    reviews: p.reviews_count,
    status: p.status
  };
  if (storeNames) item.name = p.name;
  return item;
}
async function writeSnapshot(env, snap) {
  const ttlDays = Math.max(1, Number(env.SNAPSHOT_TTL_DAYS || "30"));
  const ttl = ttlDays * 86400;
  try {
    await env.PORTRAIT_KV.put(kvKey(snap.key), JSON.stringify(snap), { expirationTtl: ttl });
    await env.PORTRAIT_KV.put(
      `watch:${snap.key}`,
      JSON.stringify({
        key: snap.key,
        bbox: snap.bbox,
        city: snap.city,
        last_seen: snap.as_of,
        place_count: snap.place_count
      }),
      { expirationTtl: 180 * 86400 }
    );
  } catch (e) {
    console.warn("snapshot write failed", String(e));
  }
}
function diffSnapshots(prev, places) {
  if (!prev) {
    return {
      available: false,
      baseline_as_of: null,
      baseline_age_days: null,
      opened: 0,
      closed: 0,
      new_places: 0,
      vanished: 0,
      reopened: 0,
      total_before: 0,
      total_after: places.length,
      items: [],
      headline: "\u041F\u0435\u0440\u0432\u044B\u0439 \u0441\u043B\u0435\u043F\u043E\u043A \u0440\u0430\u0439\u043E\u043D\u0430 \u2014 \u0441\u0440\u0430\u0432\u043D\u0438\u0442\u044C \u043F\u043E\u043A\u0430 \u043D\u0435 \u0441 \u0447\u0435\u043C."
    };
  }
  const before = new Map(prev.places.map((p) => [p.id, p]));
  const after = new Map(places.map((p) => [p.id, p]));
  const items = [];
  let opened = 0;
  let closed = 0;
  let newPlaces = 0;
  let reopened = 0;
  let vanished = 0;
  for (const p of places) {
    const old = before.get(p.id);
    if (!old) {
      newPlaces++;
      items.push({ type: "new", name: p.name, category: p.category, rating: p.rating });
      continue;
    }
    const wasClosed = old.status === "CLOSED_PERMANENTLY" || old.status === "CLOSED_TEMPORARILY";
    const isClosed = p.status === "CLOSED_PERMANENTLY" || p.status === "CLOSED_TEMPORARILY";
    if (!wasClosed && isClosed) {
      closed++;
      items.push({ type: "closed", name: p.name, category: p.category, rating: p.rating });
    } else if (wasClosed && !isClosed) {
      reopened++;
      items.push({ type: "reopened", name: p.name, category: p.category, rating: p.rating });
    }
  }
  for (const old of prev.places) {
    if (!after.has(old.id)) {
      vanished++;
      items.push({ type: "vanished", name: old.name || "\u043C\u0435\u0441\u0442\u043E \u0437\u0430\u043A\u0440\u044B\u043B\u043E\u0441\u044C/\u0443\u0434\u0430\u043B\u0435\u043D\u043E", category: old.category });
    }
  }
  opened = newPlaces + reopened;
  const ageDays = Math.max(0, Math.round((Date.now() - prev.as_of) / 864e5));
  const parts = [];
  if (opened) parts.push(`+${opened} \u043E\u0442\u043A\u0440\u044B\u043B\u043E\u0441\u044C`);
  if (closed) parts.push(`\u2212${closed} \u0437\u0430\u043A\u0440\u044B\u043B\u043E\u0441\u044C`);
  if (vanished) parts.push(`${vanished} \u043F\u0440\u043E\u043F\u0430\u043B\u043E \u0438\u0437 \u043A\u0430\u0440\u0442`);
  return {
    available: true,
    baseline_as_of: new Date(prev.as_of).toISOString(),
    baseline_age_days: ageDays,
    opened,
    closed,
    new_places: newPlaces,
    vanished,
    reopened,
    total_before: prev.places.length,
    total_after: places.length,
    items: items.slice(0, 12),
    headline: parts.length ? `\u0421 \u043F\u0440\u043E\u0448\u043B\u043E\u0433\u043E \u0441\u043B\u0435\u043F\u043A\u0430 (${ageDays} \u0434\u043D \u043D\u0430\u0437\u0430\u0434): ${parts.join(", ")}.` : `\u0421 \u043F\u0440\u043E\u0448\u043B\u043E\u0433\u043E \u0441\u043B\u0435\u043F\u043A\u0430 (${ageDays} \u0434\u043D \u043D\u0430\u0437\u0430\u0434) \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u043D\u0435 \u043C\u0435\u043D\u044F\u043B\u0438\u0441\u044C.`
  };
}
async function listWatched(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.PORTRAIT_KV.list({ prefix: "watch:", limit: 200, cursor });
    for (const k of page.keys) {
      const raw = await env.PORTRAIT_KV.get(k.name);
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw));
      } catch {
      }
    }
    cursor = page.list_complete ? void 0 : page.cursor;
  } while (cursor);
  return out;
}

// worker/http.ts
var JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
function corsHeaders(env, origin) {
  const allowed = (env.ALLOWED_ORIGINS || "*").trim();
  let allowOrigin = "*";
  if (allowed !== "*") {
    const list = allowed.split(",").map((s) => s.trim()).filter(Boolean);
    allowOrigin = origin && list.includes(origin) ? origin : list[0] || "*";
  }
  return {
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "access-control-max-age": "86400",
    vary: "origin"
  };
}
function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { ...JSON_HEADERS, ...init.headers }
  });
}
function fail(status, message) {
  return json({ detail: message, error: message }, { status });
}
function ageLabel(minutes) {
  if (minutes < 1) return "\u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0442\u043E";
  if (minutes < 60) return `${Math.round(minutes)} \u043C\u0438\u043D \u043D\u0430\u0437\u0430\u0434`;
  const h = minutes / 60;
  if (h < 24) return `${Math.round(h)} \u0447 \u043D\u0430\u0437\u0430\u0434`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} \u0434\u043D \u043D\u0430\u0437\u0430\u0434`;
  const w = Math.floor(d / 7);
  if (d < 60) return `${w} \u043D\u0435\u0434 \u043D\u0430\u0437\u0430\u0434`;
  return `${Math.floor(d / 30)} \u043C\u0435\u0441 \u043D\u0430\u0437\u0430\u0434`;
}
function buildFreshness(args) {
  const now = Date.now();
  const ageMin = Math.max(0, Math.round((now - args.asOf) / 6e4));
  const stale = args.cached && ageMin > args.ttlMin;
  const parts = [];
  if (args.cached) parts.push(stale ? `\u0441\u043D\u0430\u043F\u0448\u043E\u0442 \u043E\u0442 ${ageLabel(ageMin)}` : `\u043A\u0435\u0448 ${ageLabel(ageMin)}`);
  else parts.push("\u0436\u0438\u0432\u043E\u0439 \u0437\u0430\u043F\u0440\u043E\u0441");
  if (args.changes) parts.push(`${args.changes} \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439`);
  return {
    as_of: new Date(args.asOf).toISOString(),
    age_min: ageMin,
    age_label: ageLabel(ageMin),
    source: args.source,
    cached: args.cached,
    stale,
    ttl_min: args.ttlMin,
    changes_since_last: args.changes ?? 0,
    note: parts.join(" \xB7 ")
  };
}

// worker/auth.ts
var encoder = new TextEncoder();
function b64url(data) {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  let str = "";
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(input) {
  const pad = input.length % 4 ? "=".repeat(4 - input.length % 4) : "";
  const raw = atob(input.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify"
  ]);
}
function signingSecret(env) {
  return env.SUPABASE_SERVICE_KEY ? `portrait:${env.SUPABASE_SERVICE_KEY}` : "portrait:dev-insecure-secret";
}
async function signToken(env, claims) {
  const now = Math.floor(Date.now() / 1e3);
  const body = {
    sub: claims.sub,
    email: claims.email,
    plan: claims.plan,
    iat: now,
    exp: now + (claims.ttlSec ?? 60 * 60 * 12)
  };
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify(body));
  const key = await hmacKey(signingSecret(env));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(sig)}`;
}
async function verifyToken(env, token) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const key = await hmacKey(signingSecret(env));
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      b64urlDecode(parts[2]),
      encoder.encode(`${parts[0]}.${parts[1]}`)
    );
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
    if (claims.exp * 1e3 < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}
function vipEmails(env) {
  return new Set(
    (env.VIP_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  );
}
async function subscriptionPlan(env, sub) {
  if (!sub) return "free";
  try {
    const raw = await env.PORTRAIT_KV.get(`sub:${sub}`);
    if (!raw) return "free";
    const data = JSON.parse(raw);
    if (data.until && data.until < Date.now()) return "free";
    return data.plan || "free";
  } catch {
    return "free";
  }
}
async function resolvePlan(env, sub, email) {
  if (email && vipEmails(env).has(email.toLowerCase())) return "vip";
  const purchased = await subscriptionPlan(env, sub);
  if (purchased !== "free") return purchased;
  return "free";
}
async function planStatus(env, req) {
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const claims = await verifyToken(env, auth.slice(7));
    if (claims) {
      return {
        user_id: claims.sub,
        email: claims.email,
        plan: claims.plan,
        is_pro: claims.plan === "pro" || claims.plan === "vip" || claims.plan === "trial",
        is_vip: claims.plan === "vip",
        auth: "token"
      };
    }
  }
  return { user_id: "", email: "", plan: "free", is_pro: false, is_vip: false, auth: "none" };
}
async function supabaseUser(env, accessToken) {
  if (!accessToken || !env.SUPABASE_SERVICE_KEY) return null;
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6e3)
    });
    if (!r.ok) return null;
    const d = await r.json();
    if (!d.id) return null;
    return { id: d.id, email: d.email || "" };
  } catch {
    return null;
  }
}
async function handleStatus(env, req) {
  let body = {};
  if (req.method === "POST") {
    body = await req.json().catch(() => ({}));
  }
  const local = await planStatus(env, req);
  if (local.auth === "token") {
    return json({
      user_id: local.user_id,
      is_vip: local.is_vip,
      is_pro: local.is_pro,
      plan: local.plan,
      source: "portrait-token"
    });
  }
  const supa = await supabaseUser(env, body.access_token || "");
  const email = (body.email || supa?.email || "").trim();
  const sub = supa?.id || "";
  const plan = await resolvePlan(env, sub, email);
  return json({
    user_id: sub,
    is_vip: plan === "vip",
    is_pro: plan === "vip" || plan === "pro" || plan === "trial",
    plan,
    source: supa ? "supabase" : "email"
  });
}
async function handleSession(env, req) {
  const body = await req.json().catch(() => ({}));
  const user = await supabaseUser(env, body.access_token || "");
  if (!user) return fail(401, "invalid supabase session");
  const plan = await resolvePlan(env, user.id, user.email);
  const token = await signToken(env, { sub: user.id, email: user.email, plan });
  return json({ token, plan, user_id: user.id, email: user.email, expires_in: 43200 });
}
async function handleTrial(env, req) {
  const status = await planStatus(env, req);
  if (!status.user_id) return fail(401, "login required");
  if (status.is_pro) return json({ ok: true, plan: status.plan, message: "PRO \u0443\u0436\u0435 \u0430\u043A\u0442\u0438\u0432\u0435\u043D" });
  const flag = `trial:${status.user_id}`;
  const used = await env.PORTRAIT_KV.get(flag);
  if (used) return fail(409, "trial already used");
  const until = Date.now() + 7 * 864e5;
  await env.PORTRAIT_KV.put(flag, JSON.stringify({ started: Date.now(), until }), {
    expirationTtl: 30 * 86400
  });
  await env.PORTRAIT_KV.put(
    `sub:${status.user_id}`,
    JSON.stringify({ plan: "trial", until }),
    { expirationTtl: 30 * 86400 }
  );
  const token = await signToken(env, { sub: status.user_id, email: status.email, plan: "trial" });
  return json({ ok: true, plan: "trial", token, until });
}

// worker/demo.ts
var UBUD = { lat: -8.5069, lon: 115.2625 };
var FIXTURE = [
  { name: "Warung Babi Guling Ibu Oka", type: "restaurant", category: "\u0420\u0435\u0441\u0442\u043E\u0440\u0430\u043D", rating: 4.3, reviews: 1840, status: "OPERATIONAL", open: true },
  { name: "Locavore NXT", type: "restaurant", category: "\u0420\u0435\u0441\u0442\u043E\u0440\u0430\u043D", rating: 4.8, reviews: 620, status: "OPERATIONAL", open: true },
  { name: "Ubud Coffee Roastery", type: "coffee_shop", category: "\u041A\u043E\u0444\u0435\u0439\u043D\u044F", rating: 4.6, reviews: 210, status: "OPERATIONAL", open: true },
  { name: "Seniman Coffee Studio", type: "coffee_shop", category: "\u041A\u043E\u0444\u0435\u0439\u043D\u044F", rating: 4.5, reviews: 980, status: "OPERATIONAL", open: true },
  { name: "Clear Caf\xE9", type: "cafe", category: "\u041A\u0430\u0444\u0435", rating: 4.4, reviews: 2400, status: "OPERATIONAL", open: true },
  { name: "Bali Buda", type: "health_food_store", category: "\u041C\u0430\u0433\u0430\u0437\u0438\u043D", rating: 4.5, reviews: 720, status: "OPERATIONAL", open: true },
  { name: "Monkey Forest Cafe", type: "cafe", category: "\u041A\u0430\u0444\u0435", rating: 3.6, reviews: 4100, status: "OPERATIONAL", open: false },
  { name: "Warung Bu Mangku", type: "restaurant", category: "\u0420\u0435\u0441\u0442\u043E\u0440\u0430\u043D", rating: 4.9, reviews: 140, status: "OPERATIONAL", open: true },
  { name: "Sunrise Yoga Shala", type: "yoga_studio", category: "\u0419\u043E\u0433\u0430", rating: 4.8, reviews: 96, status: "OPERATIONAL", open: true },
  { name: "Radiantly Alive Yoga", type: "yoga_studio", category: "\u0419\u043E\u0433\u0430", rating: 4.7, reviews: 540, status: "OPERATIONAL", open: true },
  { name: "Taksu Spa", type: "spa", category: "\u0421\u043F\u0430", rating: 4.6, reviews: 310, status: "CLOSED_TEMPORARILY", open: false },
  { name: "Karsa Spa", type: "spa", category: "\u0421\u043F\u0430", rating: 4.9, reviews: 270, status: "OPERATIONAL", open: true },
  { name: "Sacred Rice Spa", type: "spa", category: "\u0421\u043F\u0430", rating: 4.2, reviews: 88, status: "CLOSED_PERMANENTLY", open: false },
  { name: "Studio Perancangan Bali", type: "coworking_space", category: "\u041A\u043E\u0432\u043E\u0440\u043A\u0438\u043D\u0433", rating: 4.4, reviews: 62, status: "OPERATIONAL", open: true },
  { name: "Guardian Pharmacy Ubud", type: "pharmacy", category: "\u0410\u043F\u0442\u0435\u043A\u0430", rating: 4, reviews: 190, status: "OPERATIONAL", open: true },
  { name: "Ubud Clinic", type: "medical_clinic", category: "\u041A\u043B\u0438\u043D\u0438\u043A\u0430", rating: 4.1, reviews: 240, status: "OPERATIONAL", open: true },
  { name: "Bintang Supermarket Ubud", type: "supermarket", category: "\u0421\u0443\u043F\u0435\u0440\u043C\u0430\u0440\u043A\u0435\u0442", rating: 4.2, reviews: 3100, status: "OPERATIONAL", open: true },
  { name: "Coco Mart Ubud", type: "convenience_store", category: "\u041C\u0430\u0433\u0430\u0437\u0438\u043D \u0443 \u0434\u043E\u043C\u0430", rating: 4, reviews: 860, status: "OPERATIONAL", open: true },
  { name: "Ubud Market", type: "tourist_attraction", category: "\u0420\u044B\u043D\u043E\u043A", rating: 4.1, reviews: 12e3, status: "OPERATIONAL", open: true },
  { name: "Museum Puri Lukisan", type: "museum", category: "\u041C\u0443\u0437\u0435\u0439", rating: 4.4, reviews: 960, status: "OPERATIONAL", open: true },
  { name: "Bali Treasures Drum Factory", type: "gift_shop", category: "\u0421\u0443\u0432\u0435\u043D\u0438\u0440\u044B", rating: 4.6, reviews: 130, status: "OPERATIONAL", open: true },
  { name: "Pondok Pekak Library", type: "library", category: "\u0411\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0430", rating: 5, reviews: 42, status: "OPERATIONAL", open: true },
  { name: "Ubud Fitness Center", type: "gym", category: "\u0424\u0438\u0442\u043D\u0435\u0441", rating: 4.3, reviews: 75, status: "OPERATIONAL", open: true },
  { name: "Bali Eco Deli", type: "cafe", category: "\u041A\u0430\u0444\u0435", rating: 4.5, reviews: 340, status: "CLOSED_PERMANENTLY", open: false },
  { name: "Alchemy Ubud", type: "restaurant", category: "\u0412\u0435\u0433\u0435\u0442\u0430\u0440\u0438\u0430\u043D\u0441\u043A\u0438\u0439", rating: 4.6, reviews: 1250, status: "OPERATIONAL", open: true },
  { name: "Downshift Coffee", type: "coffee_shop", category: "\u041A\u043E\u0444\u0435\u0439\u043D\u044F", rating: 4.6, reviews: 180, status: "OPERATIONAL", open: true },
  { name: "Murni\u2019s Warung", type: "restaurant", category: "\u0420\u0435\u0441\u0442\u043E\u0440\u0430\u043D", rating: 4.4, reviews: 2200, status: "OPERATIONAL", open: true },
  { name: "Bridges Bali", type: "restaurant", category: "\u0420\u0435\u0441\u0442\u043E\u0440\u0430\u043D", rating: 4.7, reviews: 780, status: "OPERATIONAL", open: true },
  { name: "Threads of Life", type: "clothing_store", category: "\u041C\u0430\u0433\u0430\u0437\u0438\u043D \u043E\u0434\u0435\u0436\u0434\u044B", rating: 4.5, reviews: 210, status: "OPERATIONAL", open: true },
  { name: "Kou Cuisine", type: "gift_shop", category: "\u0421\u0443\u0432\u0435\u043D\u0438\u0440\u044B", rating: 4.7, reviews: 140, status: "OPERATIONAL", open: true },
  { name: "Nomad Ubud", type: "cafe", category: "\u041A\u0430\u0444\u0435", rating: 4.2, reviews: 900, status: "OPERATIONAL", open: true },
  { name: "The Yoga Barn", type: "yoga_studio", category: "\u0419\u043E\u0433\u0430", rating: 4.5, reviews: 2100, status: "OPERATIONAL", open: true },
  { name: "Bali Botanica Day Spa", type: "spa", category: "\u0421\u043F\u0430", rating: 4.8, reviews: 620, status: "OPERATIONAL", open: true },
  { name: "Ubud Sari Health Resort", type: "spa", category: "\u0421\u043F\u0430", rating: 4.4, reviews: 430, status: "OPERATIONAL", open: true },
  { name: "Gianyar Police Station", type: "police", category: "\u041F\u043E\u043B\u0438\u0446\u0438\u044F", rating: 4, reviews: 120, status: "OPERATIONAL", open: true },
  { name: "Ubud Post Office", type: "post_office", category: "\u041F\u043E\u0447\u0442\u0430", rating: 4.1, reviews: 260, status: "OPERATIONAL", open: false },
  { name: "Scooter Rental Ubud", type: "car_rental", category: "\u041F\u0440\u043E\u043A\u0430\u0442", rating: 4.4, reviews: 180, status: "OPERATIONAL", open: true },
  { name: "Bemo Corner Cafe", type: "cafe", category: "\u041A\u0430\u0444\u0435", rating: 3.8, reviews: 540, status: "CLOSED_TEMPORARILY", open: false },
  { name: "Ubud Palace", type: "tourist_attraction", category: "\u0414\u043E\u0441\u0442\u043E\u043F\u0440\u0438\u043C\u0435\u0447\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C", rating: 4.3, reviews: 6800, status: "OPERATIONAL", open: true }
];
function demoPlaces(seedOffset = 0) {
  return FIXTURE.map((f, i) => {
    const angle = i / FIXTURE.length * Math.PI * 2;
    const r = 12e-4 + i * 37 % 90 / 1e5;
    return {
      id: `demo:${(i + seedOffset) % FIXTURE.length}:${f.name}`,
      name: f.name,
      lat: UBUD.lat + Math.sin(angle) * r,
      lon: UBUD.lon + Math.cos(angle) * r,
      category: f.category,
      types: [f.type],
      rating: f.rating,
      reviews_count: f.reviews,
      status: f.status,
      open_now: f.open ?? null,
      price_level: null,
      address: "Ubud, Gianyar, Bali",
      source: "google",
      fetched_at: Date.now()
    };
  });
}

// worker/apify.ts
var DEFAULT_ACTOR = "fRSgBvgbsRB4o7t30";
var RUN_TTL_SEC = 900;
var MAX_WAIT_MS = 48e3;
var POLL_MS = 2500;
var CATEGORY_QUERIES = {
  \u0415\u0434\u0430: ["\u043A\u0430\u0444\u0435", "\u0440\u0435\u0441\u0442\u043E\u0440\u0430\u043D", "\u043A\u043E\u0444\u0435\u0439\u043D\u044F"],
  \u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435: ["\u0430\u043F\u0442\u0435\u043A\u0430", "\u043A\u043B\u0438\u043D\u0438\u043A\u0430"],
  \u0428\u043E\u043F\u0438\u043D\u0433: ["\u043C\u0430\u0433\u0430\u0437\u0438\u043D", "\u0441\u0443\u043F\u0435\u0440\u043C\u0430\u0440\u043A\u0435\u0442"],
  \u041A\u0440\u0430\u0441\u043E\u0442\u0430: ["\u0441\u0430\u043B\u043E\u043D \u043A\u0440\u0430\u0441\u043E\u0442\u044B", "\u043C\u0430\u0441\u0441\u0430\u0436"],
  \u0421\u043F\u043E\u0440\u0442: ["\u0444\u0438\u0442\u043D\u0435\u0441", "\u0439\u043E\u0433\u0430"],
  \u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435: ["\u0448\u043A\u043E\u043B\u0430", "\u0434\u0435\u0442\u0441\u043A\u0438\u0439 \u0441\u0430\u0434"],
  \u0414\u043E\u0441\u0443\u0433: ["\u0434\u043E\u0441\u0442\u043E\u043F\u0440\u0438\u043C\u0435\u0447\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C", "\u043C\u0443\u0437\u0435\u0439"],
  \u0410\u0432\u0442\u043E: ["\u0430\u0432\u0442\u043E\u0441\u0435\u0440\u0432\u0438\u0441", "\u043F\u0440\u043E\u043A\u0430\u0442"],
  \u0424\u0438\u043D\u0430\u043D\u0441\u044B: ["\u0431\u0430\u043D\u043A", "\u0431\u0430\u043D\u043A\u043E\u043C\u0430\u0442"],
  \u0423\u0441\u043B\u0443\u0433\u0438: ["\u043F\u0440\u0430\u0447\u0435\u0447\u043D\u0430\u044F", "\u043F\u043E\u0447\u0442\u0430"],
  \u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F: ["\u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F"]
};
function apifyConfigured(env) {
  return Boolean(env.APIFY_TOKEN);
}
function actorId(env) {
  return (env.APIFY_ACTOR_ID || DEFAULT_ACTOR).trim();
}
function maxPlaces(env) {
  const n = Number(env.APIFY_MAX_PLACES || "120");
  return Math.min(Math.max(Number.isFinite(n) ? n : 120, 10), 500);
}
function runKey(bbox, categories) {
  const raw = `${bbox.south.toFixed(4)},${bbox.west.toFixed(4)},${bbox.north.toFixed(4)},${bbox.east.toFixed(4)}|${[...categories].sort().join(",")}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
async function apifyFetch(env, path, init = {}) {
  const url = `https://api.apify.com/v2${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(env.APIFY_TOKEN || "")}`;
  return fetch(url, {
    ...init,
    headers: { accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(2e4)
  });
}
async function startRun(env, bbox, categories) {
  const spanLat = Math.abs(bbox.north - bbox.south);
  const spanLon = Math.abs(bbox.east - bbox.west);
  const centerLat = (bbox.north + bbox.south) / 2;
  const centerLon = (bbox.east + bbox.west) / 2;
  const queries = [...new Set(categories.flatMap((c) => CATEGORY_QUERIES[c] || []))].slice(0, 4);
  if (!queries.length) throw new Error("Categories have no Apify queries");
  const input = {
    query: queries,
    coordinates: `${centerLon.toFixed(6)},${centerLat.toFixed(6)}`,
    viewportSpan: `${spanLon.toFixed(6)},${spanLat.toFixed(6)}`,
    maxResults: maxPlaces(env),
    language: "ru",
    includeReviews: false,
    maxPhotos: 0,
    maxPosts: 0,
    enrichBusinessData: false
  };
  const r = await apifyFetch(env, `/acts/${actorId(env)}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input)
  });
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new Error(`Apify start ${r.status}: ${text.slice(0, 300)}`);
  }
  const payload = await r.json();
  const run = payload.data;
  if (!run?.id) throw new Error("Apify: no run id in response");
  return { run, input, queries };
}
async function unstick(env, runId) {
  try {
    await apifyFetch(env, `/actor-runs/${runId}/abort`, { method: "POST" });
  } catch {
  }
}
async function waitRun(env, initial) {
  let run = initial;
  const deadline = Date.now() + MAX_WAIT_MS;
  while (run.status === "READY" || run.status === "RUNNING") {
    if (Date.now() > deadline) {
      await unstick(env, run.id);
      throw new Error("Apify \u043D\u0435 \u0443\u0441\u043F\u0435\u043B \u0437\u0430 \u043E\u0442\u0432\u0435\u0434\u0451\u043D\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F (\u0437\u0430\u043F\u0443\u0441\u043A \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D, \u0434\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u0432 \u043A\u0435\u0448\u0435 \u043F\u043E\u0437\u0436\u0435)");
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
    const r = await apifyFetch(env, `/actor-runs/${run.id}`);
    if (!r.ok) continue;
    const payload = await r.json();
    if (payload.data) run = payload.data;
  }
  return run;
}
async function fetchItems(env, datasetId) {
  const r = await apifyFetch(env, `/datasets/${datasetId}/items?clean=true&format=json&limit=1000`);
  if (!r.ok) throw new Error(`Apify dataset ${r.status}`);
  const data = await r.json();
  return Array.isArray(data) ? data : [];
}
function pick(obj, keys) {
  for (const k of keys) {
    const v = obj[k];
    if (v !== void 0 && v !== null && v !== "") return v;
  }
  return void 0;
}
function num(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^\d.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}
function extractCoords(raw) {
  const loc = raw.location;
  const ll = raw.ll;
  if (ll && /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(ll)) {
    const [a, b] = ll.split(",").map(Number);
    const latFirst = Math.abs(a) <= 90 && Math.abs(b) <= 180;
    if (latFirst) return { lat: a, lon: b };
    return { lat: b, lon: a };
  }
  const lat = num(pick(raw, ["lat", "latitude", "coord_lat", "locationLat"]) ?? loc?.lat);
  const lon = num(pick(raw, ["lon", "lng", "longitude", "coord_lon", "locationLon"]) ?? loc?.lng ?? loc?.lon);
  if (lat && lon) return { lat, lon };
  const coords = pick(raw, ["coordinates", "coord"]);
  if (Array.isArray(coords) && coords.length >= 2) {
    const a = num(coords[0]);
    const b = num(coords[1]);
    if (Math.abs(a) <= 90) return { lat: a, lon: b };
    return { lat: b, lon: a };
  }
  return null;
}
function extractStatus(raw) {
  const bool = pick(raw, ["permanentlyClosed", "isPermanentlyClosed", "closedPermanently"]);
  if (bool === true) return "CLOSED_PERMANENTLY";
  const temp = pick(raw, ["temporarilyClosed", "isTemporarilyClosed", "closedTemporarily"]);
  if (temp === true) return "CLOSED_TEMPORARILY";
  const text = String(pick(raw, ["status", "businessStatus", "workingStatus", "closedStatus", "state"]) || "").toLowerCase();
  if (text.includes("permanently") || /закрыт(о)?\s+навсегда/.test(text)) return "CLOSED_PERMANENTLY";
  if (text.includes("temporarily") || /временно/.test(text)) return "CLOSED_TEMPORARILY";
  if (text.includes("open") || /работает|открыто/.test(text)) return "OPERATIONAL";
  const openNow = pick(raw, ["openNow", "isOpen", "isOpenNow", "opened"]);
  if (typeof openNow === "boolean") return "OPERATIONAL";
  const hours = pick(raw, ["workingHours", "openingHours", "schedule", "hours", "workingHoursText"]);
  if (hours) return "OPERATIONAL";
  return "UNKNOWN";
}
function extractOpenNow(raw) {
  const v = pick(raw, ["openNow", "isOpen", "isOpenNow", "opened"]);
  if (typeof v === "boolean") return v;
  const now = String(pick(raw, ["openNowText", "statusText", "workingStatus", "openStatus"]) || "").toLowerCase();
  if (/открыто|open/.test(now)) return true;
  if (/закрыто|closed/.test(now)) return false;
  return null;
}
function normalizeApifyItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = raw;
  const coords = extractCoords(r);
  if (!coords) return null;
  if (Math.abs(coords.lat) > 90 || Math.abs(coords.lon) > 180) return null;
  const name = String(pick(r, ["name", "title", "businessName", "displayName", "nameRu"]) || "").trim();
  if (!name) return null;
  const ids = pick(r, ["id", "placeId", "businessId", "uri", "url"]);
  const id = (Array.isArray(ids) ? ids[0] : ids) != null ? `apify:${String(Array.isArray(ids) ? ids[0] : ids)}` : `apify:${coords.lat.toFixed(5)},${coords.lon.toFixed(5)}:${name}`;
  const categoriesRaw = pick(r, [
    "categories",
    "primaryCategory",
    "category",
    "categoryName",
    "rubric",
    "rubrics",
    "types",
    "categoryTitles"
  ]);
  const categories = Array.isArray(categoriesRaw) ? categoriesRaw.map(String) : [];
  const primary = categories[0] || String(categoriesRaw || "\u0434\u0440\u0443\u0433\u043E\u0435");
  const rating = num(pick(r, ["rating", "score", "avgRating", "ratingValue", "aggregateRating"]));
  const reviews = num(pick(r, ["reviewsCount", "reviews", "numReviews", "reviewCount", "reviewCountAll"]));
  return {
    id,
    name,
    lat: coords.lat,
    lon: coords.lon,
    category: primary,
    types: categories,
    rating: Math.min(5, Math.max(0, rating)),
    reviews_count: Math.max(0, Math.round(reviews)),
    status: extractStatus(r),
    open_now: extractOpenNow(r),
    price_level: pick(r, ["priceLevel", "price", "priceCategory"]) || null,
    address: String(pick(r, ["address", "fullAddress", "addressString", "addr"]) || ""),
    source: "apify",
    fetched_at: Date.now()
  };
}
async function fetchApifyPlaces(env, bbox, categories, opts = {}) {
  const key = `apify:${runKey(bbox, categories)}`;
  if (!opts.refresh) {
    const cached = await env.PORTRAIT_KV.get(key).catch(() => null);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.at < 20 * 6e4) {
          return { ...parsed.result, cached: true };
        }
      } catch {
      }
    }
  }
  const started = Date.now();
  const { run, queries } = await startRun(env, bbox, categories);
  const done = await waitRun(env, run);
  if (done.status !== "SUCCEEDED") {
    throw new Error(`Apify run ${done.status}${done.defaultDatasetId ? "" : " (dataset \u043D\u0435\u0442)"}`);
  }
  if (!done.defaultDatasetId) throw new Error("Apify: dataset id missing after SUCCEEDED");
  const items = await fetchItems(env, done.defaultDatasetId);
  const normalized = items.map(normalizeApifyItem).filter((x) => x !== null);
  const places = [];
  const seen = /* @__PURE__ */ new Set();
  for (const p of normalized) {
    if (seen.has(p.id)) continue;
    if (p.lat < bbox.south - 0.05 || p.lat > bbox.north + 0.05) continue;
    if (p.lon < bbox.west - 0.05 || p.lon > bbox.east + 0.05) continue;
    seen.add(p.id);
    places.push(p);
  }
  const result = {
    places,
    run_id: done.id,
    actor_id: actorId(env),
    items_raw: items.length,
    items_used: places.length,
    duration_ms: Date.now() - started,
    cached: false,
    queries,
    items_rejected: items.length - places.length
  };
  await env.PORTRAIT_KV.put(key, JSON.stringify({ at: Date.now(), result }), {
    expirationTtl: RUN_TTL_SEC
  }).catch(() => {
  });
  return result;
}

// worker/api.ts
var LEGACY_SLUG = {
  \u0415\u0434\u0430: "cafe",
  \u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435: "pharmacy",
  \u0428\u043E\u043F\u0438\u043D\u0433: "supermarket",
  \u041A\u0440\u0430\u0441\u043E\u0442\u0430: "beauty",
  \u0421\u043F\u043E\u0440\u0442: "gym",
  \u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435: "school",
  \u0414\u043E\u0441\u0443\u0433: "cinema",
  \u0410\u0432\u0442\u043E: "car_repair",
  \u0424\u0438\u043D\u0430\u043D\u0441\u044B: "bank",
  \u0423\u0441\u043B\u0443\u0433\u0438: "laundry",
  \u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F: "townhall"
};
var DEFAULT_CATEGORIES = ["\u0415\u0434\u0430", "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435", "\u0428\u043E\u043F\u0438\u043D\u0433", "\u041A\u0440\u0430\u0441\u043E\u0442\u0430", "\u0421\u043F\u043E\u0440\u0442", "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435", "\u0414\u043E\u0441\u0443\u0433"];
function hash(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + input.length.toString(36);
}
async function rateLimit(env, req, bucket, limit, windowSec) {
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "local";
  const key = `rl:${bucket}:${ip}`;
  try {
    const raw = await env.PORTRAIT_KV.get(key);
    const count = raw ? Number(raw) || 0 : 0;
    if (count >= limit) return false;
    await env.PORTRAIT_KV.put(key, String(count + 1), { expirationTtl: windowSec });
    return true;
  } catch {
    return true;
  }
}
var FRESH_TTL_MIN = 20;
async function analyzeCore(env, bbox, categories, opts = {}) {
  const key = snapshotKey(bbox);
  const prev = await readSnapshot(env, key);
  const ttlMin = Number(env.SNAPSHOT_TTL_DAYS || "30") * 24 * 60;
  const fresh = prev && Date.now() - prev.as_of < FRESH_TTL_MIN * 6e4 && !opts.refresh;
  let places = [];
  let demo = false;
  let source = "apify";
  let requests = 0;
  let truncated = false;
  let coverage = "";
  if (fresh && prev) {
    places = prev.places.map((p) => ({
      id: p.id,
      name: p.name || "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F",
      lat: p.lat,
      lon: p.lon,
      category: p.category,
      types: p.types || [],
      rating: p.rating,
      reviews_count: p.reviews,
      status: p.status || "UNKNOWN",
      open_now: typeof p.open_now === "boolean" ? p.open_now : null,
      price_level: null,
      address: "",
      source: prev.source || "apify",
      fetched_at: prev.as_of
    }));
    coverage = "\u0414\u0430\u043D\u043D\u044B\u0435 \u0438\u0437 \u043D\u0435\u0434\u0430\u0432\u043D\u0435\u0433\u043E \u0441\u043B\u0435\u043F\u043A\u0430 (< 20 \u043C\u0438\u043D) \u2014 \u0431\u0435\u0437 \u043D\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u0430.";
    return {
      places,
      snapshot: prev,
      diff: diffSnapshots(prev, places),
      source,
      requests: 0,
      truncated: false,
      coverage,
      lat: (bbox.south + bbox.north) / 2,
      lon: (bbox.west + bbox.east) / 2,
      placeName: prev.city,
      verify: await verifyArea(env, bbox, places.length),
      freshness: buildFreshness({ asOf: prev.as_of, source, cached: true, ttlMin: FRESH_TTL_MIN, changes: 0 })
    };
  }
  let apifyInfo = void 0;
  let apifyError = "";
  if (apifyConfigured(env)) {
    try {
      const res = await fetchApifyPlaces(env, bbox, categories, { refresh: opts.refresh });
      places = res.places;
      requests = 1;
      source = "apify";
      apifyInfo = {
        run_id: res.run_id,
        items_raw: res.items_raw,
        items_used: res.items_used,
        duration_ms: res.duration_ms,
        cached: res.cached
      };
      const dup = res.items_rejected ? `, \u043E\u0442\u0431\u0440\u043E\u0448\u0435\u043D\u043E ${res.items_rejected} \u0432\u043D\u0435 \u0437\u043E\u043D\u044B/\u0431\u0435\u0437 \u043A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442` : "";
      coverage = res.cached ? `Apify (\u0430\u043A\u0442\u043E\u0440 ${res.actor_id}), \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u0438\u0437 \u043A\u0435\u0448\u0430 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0445 20 \u043C\u0438\u043D\u0443\u0442. \u041C\u0435\u0441\u0442: ${res.items_used}.` : `Apify (\u0430\u043A\u0442\u043E\u0440 ${res.actor_id}), \u0437\u0430\u043F\u0443\u0441\u043A ${res.run_id}: ${res.items_raw} \u0441\u0442\u0440\u043E\u043A \u2192 ${res.items_used} \u043C\u0435\u0441\u0442${dup}, ${Math.round(res.duration_ms / 1e3)} \u0441.`;
    } catch (e) {
      apifyError = String(e?.message || e);
      console.warn("apify failed:", apifyError);
    }
  }
  if (!places.length && placesConfigured(env)) {
    try {
      const res = await collectPlaces(env, bbox, categories, {
        radius: opts.radius,
        maxRequests: opts.maxRequests
      });
      places = res.places;
      requests = res.requests;
      truncated = res.truncated;
      source = "google";
      coverage = res.coverage_note;
    } catch (e) {
      console.warn("places failed:", String(e));
    }
  }
  if (!places.length && !apifyConfigured(env) && !placesConfigured(env) && env.DEMO_ANALYSIS === "true") {
    places = demoPlaces();
    demo = true;
    source = "apify";
    coverage = "\u0414\u0435\u043C\u043E-\u0434\u0430\u043D\u043D\u044B\u0435 (DEMO_ANALYSIS=true): \u0441\u0435\u0442\u044C \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430, \u043F\u043E\u043A\u0430\u0437\u0430\u043D \u043E\u0431\u0440\u0430\u0437\u0435\u0446 \u0440\u0430\u0439\u043E\u043D\u0430 \u0423\u0431\u0443\u0434.";
  }
  if (!places.length) {
    source = "osm";
    places = await fetchOsmPlaces(bbox);
    coverage = `OpenStreetMap (\u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E). ${places.length} \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432; \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u2014 \u0434\u043B\u044F \u043D\u0438\u0445 \u043D\u0443\u0436\u0435\u043D \u043A\u043B\u044E\u0447 Google Places.`;
  }
  const middle = { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 };
  const place = await reversePlace(env, middle.lat, middle.lon);
  const placeName = place?.name || prev?.city || (demo ? "\u0423\u0431\u0443\u0434, \u0411\u0430\u043B\u0438 (\u0434\u0435\u043C\u043E)" : "");
  const snapKey = key;
  const diff = diffSnapshots(prev, places);
  const verify = await verifyArea(env, bbox, places.length);
  const snapshot = {
    version: 2,
    key: snapKey,
    bbox,
    city: placeName,
    source,
    as_of: Date.now(),
    place_count: places.length,
    places: places.map((p) => toSnapshotPlace(p, env.SNAPSHOT_STORE_NAMES !== "false")),
    analysis: null
  };
  if (!opts.warmOnly) await writeSnapshot(env, snapshot);
  if (apifyError && !places.length) {
    coverage = `Apify \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B (${apifyError}). \u041F\u043E\u043A\u0430\u0437\u0430\u043D\u044B \u0434\u0430\u043D\u043D\u044B\u0435 OpenStreetMap.`;
  }
  return {
    places,
    snapshot: prev,
    diff,
    source,
    requests,
    apify: apifyInfo,
    truncated,
    coverage,
    lat: middle.lat,
    lon: middle.lon,
    placeName,
    verify,
    freshness: buildFreshness({
      asOf: snapshot.as_of,
      source,
      cached: false,
      ttlMin: FRESH_TTL_MIN,
      changes: diff.opened + diff.closed + diff.vanished
    })
  };
}
function toOrganizations(places) {
  return places.map((p) => {
    const ui = categoryOf(p);
    return {
      name: p.name,
      amenity: LEGACY_SLUG[ui] || "\u0434\u0440\u0443\u0433\u043E\u0435",
      category: p.category,
      category_ui: ui,
      rating: p.rating,
      reviews_count: p.reviews_count,
      status: p.status,
      open_now: p.open_now,
      lat: p.lat,
      lon: p.lon,
      address: p.address,
      source: p.source
    };
  });
}
function toOrgText(places) {
  return places.slice(0, 200).map((p) => {
    const bits = [`- ${p.name}: ${p.category || "\u0434\u0440\u0443\u0433\u043E\u0435"}`];
    if (p.rating) bits.push(`\u2605${p.rating}`);
    if (p.reviews_count) bits.push(`${p.reviews_count} \u043E\u0442\u0437.`);
    if (p.status === "CLOSED_PERMANENTLY") bits.push("\u0417\u0410\u041A\u0420\u042B\u0422\u041E \u041D\u0410\u0412\u0421\u0415\u0413\u0414\u0410");
    if (p.status === "CLOSED_TEMPORARILY") bits.push("\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u043E");
    return bits.join(" ");
  }).join("\n");
}
function categoriesForPlaces(places) {
  return countCategories(places);
}
async function handleAnalyze(env, req, url) {
  if (!await rateLimit(env, req, "analyze", 40, 3600)) return fail(429, "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432, \u043F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0443\u0442\u0443");
  const body = await req.json().catch(() => ({}));
  const bbox = parseBbox(body.bbox);
  if (!bbox) return fail(400, 'Bad bbox. \u041E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F "south,west,north,east"');
  const categories = Array.isArray(body.categories) && body.categories.length ? body.categories : DEFAULT_CATEGORIES;
  const areaKm2 = bboxAreaKm2(bbox);
  if (areaKm2 > 60) {
    return fail(
      400,
      `\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u0430\u044F (${areaKm2.toFixed(1)} \u043A\u043C\xB2). \u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u043A\u0432\u0430\u0440\u0442\u0430\u043B \u0434\u043E ~60 \u043A\u043C\xB2, \u0438\u043D\u0430\u0447\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0431\u0443\u0434\u0443\u0442 \u0432\u044B\u0431\u043E\u0440\u043E\u0447\u043D\u044B\u043C\u0438 \u0438 \u0434\u043E\u0440\u043E\u0433\u0438\u043C\u0438.`
    );
  }
  const refresh = url.searchParams.get("refresh") === "1";
  try {
    const core = await analyzeCore(env, bbox, categories, {
      refresh,
      radius: body.radius,
      maxRequests: areaKm2 > 12 ? 12 : 9
    });
    const scores = calculateScores(core.places, bbox, core.source === "google");
    const cats = categoriesForPlaces(core.places);
    const alerts = buildAlerts(core.places, core.diff);
    const gaps = findGaps(cats, scores);
    const brief = buildBrief(core.placeName, scores, cats, core.diff);
    return json({
      // ---- контракт старого фронта ----
      organizations: toOrganizations(core.places),
      scores,
      categories: cats,
      org_text: toOrgText(core.places),
      // ---- новые данные ----
      area: {
        name: core.placeName,
        lat: core.lat,
        lon: core.lon,
        bbox: bboxToString(bbox),
        area_km2: Math.round(areaKm2 * 1e3) / 1e3,
        verify: core.verify
      },
      freshness: core.freshness,
      changes: core.diff,
      alerts,
      gaps,
      brief,
      source: core.source,
      coverage: core.coverage,
      apify: core.apify || null,
      limits: {
        places_requests: core.requests,
        truncated: core.truncated,
        snapshot_ttl_days: Number(env.SNAPSHOT_TTL_DAYS || "30"),
        snapshot_store_names: env.SNAPSHOT_STORE_NAMES !== "false",
        snapshot_key: snapshotKey(bbox),
        fresh_ttl_min: FRESH_TTL_MIN
      }
    });
  } catch (e) {
    return fail(500, `\u0410\u043D\u0430\u043B\u0438\u0437 \u043D\u0435 \u0443\u0434\u0430\u043B\u0441\u044F: ${String(e?.message || e)}`);
  }
}
async function handleScrapeStart(env, req) {
  const status = await planStatus(env, req);
  const body = await req.json().catch(() => ({}));
  const bbox = parseBbox(body.bbox);
  if (!bbox) return fail(400, "Bad bbox");
  const requireAuth = env.PRO_REQUIRE_AUTH === "true";
  if (requireAuth && !status.is_pro) return fail(402, "PRO-\u0430\u043D\u0430\u043B\u0438\u0437 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u043F\u043E\u0441\u043B\u0435 \u0432\u0445\u043E\u0434\u0430 \u0438 \u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u0438 \u0442\u0430\u0440\u0438\u0444\u0430");
  const categories = Array.isArray(body.categories) && body.categories.length ? body.categories : DEFAULT_CATEGORIES;
  const runId = `cf_${hash(bboxToString(bbox) + categories.join(",") + Date.now())}`;
  try {
    const core = await analyzeCore(env, bbox, categories, { refresh: true, radius: 1200, maxRequests: 12 });
    const scores = calculateScores(core.places, bbox, core.source === "google");
    const cats = categoriesForPlaces(core.places);
    const payload = {
      run_id: runId,
      status: "SUCCEEDED",
      detected_city: core.placeName,
      from_cache: false,
      counts: { total: core.places.length, categories: cats },
      data: toOrganizations(core.places),
      scores,
      freshness: core.freshness,
      changes: core.diff,
      source: core.source
    };
    await env.PORTRAIT_KV.put(`run:${runId}`, JSON.stringify(payload), { expirationTtl: 3600 }).catch(() => {
    });
    return json({ run_id: runId, status: "SUCCEEDED", detected_city: core.placeName, from_cache: false });
  } catch (e) {
    return fail(500, `\u041F\u0430\u0440\u0441\u0438\u043D\u0433 \u043D\u0435 \u0443\u0434\u0430\u043B\u0441\u044F: ${String(e?.message || e)}`);
  }
}
async function handleScrapeStatus(env, runId) {
  const raw = await env.PORTRAIT_KV.get(`run:${runId}`).catch(() => null);
  if (!raw) return json({ status: "FAILED", detail: "run not found or expired" }, { status: 404 });
  return new Response(raw, { headers: { "content-type": "application/json; charset=utf-8" } });
}
async function handleChat(env, req) {
  const body = await req.json().catch(() => ({}));
  const question = String(body.question || body.message || "").slice(0, 600).trim();
  if (!question) return json({ answer: "\u0417\u0430\u0434\u0430\u0439\u0442\u0435 \u0432\u043E\u043F\u0440\u043E\u0441.", response: "\u0417\u0430\u0434\u0430\u0439\u0442\u0435 \u0432\u043E\u043F\u0440\u043E\u0441." });
  if (!await rateLimit(env, req, "chat", 60, 3600)) {
    const m = "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u0432\u043E\u043F\u0440\u043E\u0441\u043E\u0432 \u043F\u043E\u0434\u0440\u044F\u0434. \u041F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0443\u0442\u0443.";
    return json({ answer: m, response: m }, { status: 429 });
  }
  const history = (body.history || []).slice(-6);
  const historyText = history.map((m) => `${m.role === "user" ? "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C" : "\u0410\u0441\u0441\u0438\u0441\u0442\u0435\u043D\u0442"}: ${String(m.content || "").slice(0, 500)}`).join("\n");
  let prompt = `${AI_SYSTEM_RULES}

`;
  if (body.city) prompt += `\u0413\u043E\u0440\u043E\u0434/\u043C\u0435\u0441\u0442\u043E: ${body.city}
`;
  if (body.scores) prompt += `\u041E\u0446\u0435\u043D\u043A\u0430 \u0440\u0430\u0439\u043E\u043D\u0430: ${JSON.stringify(body.scores).slice(0, 800)}
`;
  if (body.context_data) prompt += `\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442: ${JSON.stringify(body.context_data).slice(0, 600)}
`;
  if (body.org_text) prompt += `\u041E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0438:
${String(body.org_text).slice(0, 2500)}
`;
  if (historyText) prompt += `\u0418\u0441\u0442\u043E\u0440\u0438\u044F:
${historyText}
`;
  prompt += `\u0412\u043E\u043F\u0440\u043E\u0441: ${question}
\u041E\u0442\u0432\u0435\u0442 (\u0434\u043E 180 \u0441\u043B\u043E\u0432, 3-6 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u0439 \u0438\u043B\u0438 \u043A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u0441\u043F\u0438\u0441\u043E\u043A):`;
  const { text, ok } = await askAI(env, prompt, { maxTokens: 700 });
  if (ok) return json({ answer: text, response: text, model: "workers-ai" });
  const answer = "AI \u0441\u0435\u0439\u0447\u0430\u0441 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D (\u043B\u0438\u043C\u0438\u0442 \u0438\u043B\u0438 \u043A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D). \u0414\u0430\u043D\u043D\u044B\u0435 \u0430\u043D\u0430\u043B\u0438\u0437\u0430 \u043F\u0440\u0438 \u044D\u0442\u043E\u043C \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u044B \u2014 \u0441\u043C\u043E\u0442\u0440\u0438\u0442\u0435 \u043C\u0435\u0442\u0440\u0438\u043A\u0438, \xAB\u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB \u0438 \u0438\u0434\u0435\u0438 \u0434\u043B\u044F \u0431\u0438\u0437\u043D\u0435\u0441\u0430 \u0432 \u043E\u0442\u0447\u0451\u0442\u0435.";
  return json({ answer, response: answer, model: "none" });
}
async function handleReport(env, req) {
  const body = await req.json().catch(() => ({}));
  const scores = body.scores || {};
  let prompt = `${AI_SYSTEM_RULES}
\u0422\u044B \u043E\u043F\u044B\u0442\u043D\u044B\u0439 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u044D\u043A\u0441\u043F\u0435\u0440\u0442. \u041F\u0438\u0448\u0435\u0448\u044C \u0436\u0438\u0432\u043E, \u0441 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u0438\u043A\u043E\u0439, \u0431\u0435\u0437 \u0432\u043E\u0434\u044B. \u041D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C.

`;
  prompt += `=== \u0420\u0410\u0419\u041E\u041D ===
\u0413\u043E\u0440\u043E\u0434/\u043C\u0435\u0441\u0442\u043E: ${body.city || "\u043D\u0435 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u043E"}
`;
  prompt += `\u0418\u043D\u0434\u0435\u043A\u0441: ${scores.overall ?? "?"}/100
\u041F\u043B\u043E\u0449\u0430\u0434\u044C: ${scores.area_km2 ?? "?"} \u043A\u043C\xB2, \u043C\u0435\u0441\u0442: ${scores.total_places ?? "?"}
`;
  prompt += `\u041C\u0435\u0442\u0440\u0438\u043A\u0438: \u0415\u0434\u0430 ${scores.food ?? "?"}, \u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435 ${scores.health ?? "?"}, \u0428\u043E\u043F\u0438\u043D\u0433 ${scores.shopping ?? "?"}, \u0421\u043F\u043E\u0440\u0442 ${scores.sport ?? "?"}, \u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435 ${scores.education ?? "?"}, \u0414\u043E\u0441\u0443\u0433 ${scores.entertainment ?? "?"}, \u0420\u0430\u0437\u043D\u043E\u043E\u0431\u0440\u0430\u0437\u0438\u0435 ${scores.diversity ?? "?"}
`;
  if (scores.closed_permanently) prompt += `\u0417\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430: ${scores.closed_permanently}
`;
  if (body.changes?.available) prompt += `\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F: ${body.changes.headline}
`;
  const scraped = body.scraped_data || [];
  if (scraped.length) {
    prompt += `
=== \u0417\u0410\u0412\u0415\u0414\u0415\u041D\u0418\u042F ===
`;
    for (const item of scraped.slice(0, 25)) {
      const line = [
        `- ${String(item.name || "").slice(0, 60)}`,
        item.category ? `[${String(item.category).slice(0, 30)}]` : "",
        item.rating ? `\u2605${item.rating}` : "",
        item.reviews_count ? `(${item.reviews_count} \u043E\u0442\u0437\u044B\u0432\u043E\u0432)` : "",
        item.status === "CLOSED_PERMANENTLY" ? "\u0417\u0410\u041A\u0420\u042B\u0422\u041E \u041D\u0410\u0412\u0421\u0415\u0413\u0414\u0410" : ""
      ].filter(Boolean).join(" ");
      if (line.trim() !== "-") prompt += line + "\n";
    }
  } else if (body.org_text) {
    prompt += `
=== \u041E\u0420\u0413\u0410\u041D\u0418\u0417\u0410\u0426\u0418\u0418 ===
${String(body.org_text).slice(0, 1800)}
`;
  }
  prompt += `
\u041D\u0430\u043F\u0438\u0448\u0438 \u041A\u0420\u0410\u0422\u041A\u041E (3-4 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u043D\u0430 \u0440\u0430\u0437\u0434\u0435\u043B):
## \u0425\u0430\u0440\u0430\u043A\u0442\u0435\u0440 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430
## \u041A\u0443\u0434\u0430 \u0441\u0442\u043E\u0438\u0442 \u0441\u0445\u043E\u0434\u0438\u0442\u044C
## \u041A\u0443\u0434\u0430 \u043B\u0443\u0447\u0448\u0435 \u043D\u0435 \u0445\u043E\u0434\u0438\u0442\u044C
## \u041F\u043B\u044E\u0441\u044B
## \u041C\u0438\u043D\u0443\u0441\u044B
## \u041E \u0447\u0451\u043C \u0433\u043E\u0432\u043E\u0440\u044F\u0442 \u0436\u0438\u0442\u0435\u043B\u0438
## \u0418\u0434\u0435\u0438 \u0434\u043B\u044F \u0431\u0438\u0437\u043D\u0435\u0441\u0430
## \u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C
`;
  const { text, ok } = await askAI(env, prompt, { maxTokens: 1400 });
  if (ok) return json({ report: text, model: "workers-ai" });
  const bbox = parseBbox(body.bbox);
  const fallback = reportFallbackMarkdown(
    String(body.city || "\u0420\u0430\u0439\u043E\u043D"),
    {
      overall: Number(scores.overall || 0),
      density: Number(scores.density || 0),
      food: Number(scores.food || 0),
      health: Number(scores.health || 0),
      sport: Number(scores.sport || 0),
      education: Number(scores.education || 0),
      shopping: Number(scores.shopping || 0),
      entertainment: Number(scores.entertainment || 0),
      diversity: Number(scores.diversity || 0),
      area_km2: Number(scores.area_km2 || bboxAreaKm2(bbox || { south: 0, west: 0, north: 0, east: 0 })),
      total_places: Number(scores.total_places || scraped.length || 0),
      avg_rating: Number(scores.avg_rating || 0),
      poi_density: Number(scores.poi_density || 0),
      open_now: Number(scores.open_now || 0),
      closed_permanently: Number(scores.closed_permanently || 0),
      closed_temporarily: Number(scores.closed_temporarily || 0),
      unknown_status: Number(scores.unknown_status || 0)
    },
    body.categories || {},
    scraped,
    body.changes || { available: false }
  );
  return json({ report: fallback, model: "template", note: "AI \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u2014 \u043E\u0442\u0447\u0451\u0442 \u0441\u043E\u0431\u0440\u0430\u043D \u043F\u043E \u0434\u0430\u043D\u043D\u044B\u043C \u0430\u043D\u0430\u043B\u0438\u0437\u0430" });
}
async function handleDigest(env, url) {
  const days = Math.min(Math.max(Number(url.searchParams.get("days") || "7"), 1), 90);
  const items = [];
  let cursor;
  do {
    const page = await env.PORTRAIT_KV.list({ prefix: "watch:", limit: 100, cursor });
    for (const k of page.keys) {
      const listKey = `digest:${k.name.slice("watch:".length)}`;
      const raw = await env.PORTRAIT_KV.get(listKey);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        const since = Date.now() - days * 864e5;
        if ((parsed.history || []).some((h) => h.as_of >= since)) items.push(parsed);
      } catch {
      }
    }
    cursor = page.list_complete ? void 0 : page.cursor;
  } while (cursor);
  return json({ days, zones: items.length, items });
}
async function handleWatchlist(env) {
  try {
    const watched = await listWatched(env);
    const enriched = await Promise.all(
      watched.map(async (w) => {
        const snap = await readSnapshot(env, w.key);
        return { ...w, snapshot_as_of: snap?.as_of || null, places: snap?.place_count || 0 };
      })
    );
    return json({ zones: enriched.sort((a, b) => (b.last_seen || 0) - (a.last_seen || 0)) });
  } catch (e) {
    return json({ zones: [], error: String(e?.message || e) });
  }
}
async function handleApi(req, env, ctx) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method.toUpperCase();
  if (method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/api/health") {
    const checks = {
      assets: Boolean(env.ASSETS),
      kv: Boolean(env.PORTRAIT_KV),
      apify: apifyConfigured(env),
      supabase_service_key: Boolean(env.SUPABASE_SERVICE_KEY),
      ai: Boolean(env.AI)
    };
    const problems = [];
    if (!checks.assets) problems.push("ASSETS \u043D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0432 \u0434\u0430\u0448\u0431\u043E\u0440\u0434\u0435, \u0441\u043A\u043E\u0440\u0435\u0435 \u0432\u0441\u0435\u0433\u043E, \u043E\u0441\u0442\u0430\u043B\u0441\u044F Hello world \u2014 \u0437\u0430\u0434\u0435\u043F\u043B\u043E\u0439\u0442\u0435 \u0438\u0437 \u043F\u0430\u043F\u043A\u0438 \u043F\u0440\u043E\u0435\u043A\u0442\u0430 (npm run cf:deploy)");
    if (!checks.kv) problems.push("PORTRAIT_KV \u043D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0432\u0441\u0442\u0430\u0432\u044C\u0442\u0435 id namespace \u0432 wrangler.toml");
    if (!checks.apify) problems.push("APIFY_TOKEN \u043D\u0435 \u0437\u0430\u0434\u0430\u043D: \u0434\u0430\u043D\u043D\u044B\u0435 \u0431\u0443\u0434\u0443\u0442 \u0431\u0435\u0437 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u0432 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u043E\u0432");
    if (!checks.supabase_service_key) problems.push("SUPABASE_SERVICE_KEY \u043D\u0435 \u0437\u0430\u0434\u0430\u043D: \u0432\u0445\u043E\u0434 \u0438 VIP/PRO \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B");
    if (!checks.ai) problems.push("Workers AI \u043D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0447\u0430\u0442 \u0438 \u043E\u0442\u0447\u0451\u0442 \u0431\u0443\u0434\u0443\u0442 \u0432 \u0448\u0430\u0431\u043B\u043E\u043D\u043D\u043E\u043C \u0440\u0435\u0436\u0438\u043C\u0435");
    return json({
      status: problems.length ? "degraded" : "healthy",
      engine: "cloudflare-workers",
      version: env.APP_VERSION,
      worker_name: "portrait",
      checks,
      problems,
      apify_configured: checks.apify,
      apify_actor: env.APIFY_ACTOR_ID || "fRSgBvgbsRB4o7t30",
      google_places_configured: placesConfigured(env),
      ai_configured: checks.ai,
      kv: checks.kv,
      snapshot_policy_days: Number(env.SNAPSHOT_TTL_DAYS || "30"),
      // Готовые ссылки для проверки из адресной строки (без терминала)
      links: {
        diag: `${url.origin}/diag`,
        ready: `${url.origin}/ready`,
        ui: `${url.origin}/`
      },
      time: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  if (path === "/api/search" || path === "/api/geocode/search") {
    const q = (url.searchParams.get("q") || "").trim();
    if (q.length < 2) return json({ results: [] });
    const res = await geocodeSearch(env, q);
    return json(res);
  }
  if (path === "/api/geocode/resolve") {
    const lat = Number(url.searchParams.get("lat"));
    const lon = Number(url.searchParams.get("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fail(400, "lat/lon required");
    const place = await reversePlace(env, lat, lon);
    return json({ place, area: place?.name || "" });
  }
  if (path === "/api/geocode/verify") {
    const bbox = parseBbox(url.searchParams.get("bbox"));
    if (!bbox) return fail(400, "bbox required");
    return json(await verifyArea(env, bbox, null));
  }
  if (path === "/api/analyze" && method === "POST") return handleAnalyze(env, req, url);
  if (path === "/api/scrape/start" && method === "POST") return handleScrapeStart(env, req);
  if (path.startsWith("/api/scrape/status/")) return handleScrapeStatus(env, path.split("/").pop() || "");
  if (path === "/api/chat" && method === "POST") return handleChat(env, req);
  if (path === "/api/report" && method === "POST") return handleReport(env, req);
  if (path === "/api/auth/status") return handleStatus(env, req);
  if (path === "/api/auth/session" && method === "POST") return handleSession(env, req);
  if (path === "/api/auth/trial" && method === "POST") return handleTrial(env, req);
  if (path === "/api/watchlist") return handleWatchlist(env);
  if (path === "/api/digest") return handleDigest(env, url);
  return fail(404, `\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442: ${path}`);
}
async function runCron(env) {
  const zones = await listWatched(env);
  let errors = 0;
  let done = 0;
  const entries = [];
  for (const zone of zones.slice(0, 25)) {
    try {
      const prev = await readSnapshot(env, zone.key);
      const core = await analyzeCore(env, zone.bbox, DEFAULT_CATEGORIES, { refresh: true, warmOnly: true });
      const diff = diffSnapshots(prev, core.places);
      const snapshot = {
        version: 2,
        key: zone.key,
        bbox: zone.bbox,
        city: core.placeName || zone.city,
        source: core.source,
        as_of: Date.now(),
        place_count: core.places.length,
        places: core.places.map((p) => toSnapshotPlace(p, env.SNAPSHOT_STORE_NAMES !== "false")),
        analysis: null
      };
      await writeSnapshot(env, snapshot);
      const prevDigestRaw = await env.PORTRAIT_KV.get(`digest:${zone.key}`);
      const prevDigest = prevDigestRaw ? JSON.parse(prevDigestRaw) : { history: [] };
      const history = [
        {
          as_of: Date.now(),
          headline: diff.headline,
          opened: diff.opened,
          closed: diff.closed,
          new_places: diff.new_places,
          vanished: diff.vanished
        },
        ...prevDigest.history || []
      ].slice(0, 52);
      await env.PORTRAIT_KV.put(
        `digest:${zone.key}`,
        JSON.stringify({
          key: zone.key,
          city: core.placeName || zone.city,
          bbox: zone.bbox,
          history
        }),
        { expirationTtl: 400 * 86400 }
      );
      entries.push({
        key: zone.key,
        city: core.placeName || zone.city,
        headline: diff.headline,
        opened: diff.opened,
        closed: diff.closed,
        new_places: diff.new_places,
        vanished: diff.vanished,
        as_of: Date.now()
      });
      done++;
    } catch (e) {
      errors++;
      console.warn("cron zone failed", zone.key, String(e));
    }
  }
  if (entries.length && env.RESEND_API_KEY) {
    ctxFreeDigestEmail(env, entries);
  }
  return { zones: done, errors };
}
function ctxFreeDigestEmail(env, entries) {
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) return;
  const text = entries.map((e) => {
    const row = e;
    return `${row.city}: ${row.headline}`;
  }).join("\n");
  void fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: "Atlas <digest@portrait.dev>",
      to: ["tech@tim2030.by"],
      subject: "Atlas: \u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C \u0432 \u043D\u0430\u0431\u043B\u044E\u0434\u0430\u0435\u043C\u044B\u0445 \u0437\u043E\u043D\u0430\u0445",
      text
    })
  }).catch(() => {
  });
}

// worker/diagnostics.ts
function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
async function probeAnalyze(env) {
  try {
    const req = new Request("https://self.local/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bbox: "-8.512,115.256,-8.500,115.268", categories: ["\u0415\u0434\u0430", "\u0421\u043F\u043E\u0440\u0442"] })
    });
    const res = await handleApi(req, env, { waitUntil() {
    } });
    const data = await res.json();
    return {
      okStatus: res.status,
      places: data.scores?.total_places ?? 0,
      source: data.source || "\u2014",
      coverage: data.coverage || data.detail || ""
    };
  } catch (e) {
    return { okStatus: 0, places: 0, source: "\u2014", coverage: String(e?.message || e) };
  }
}
async function diagnosticsPage(env, url) {
  const checks = [];
  const kvOk = Boolean(env.PORTRAIT_KV);
  const assetsOk = Boolean(env.ASSETS);
  const apifyOk = Boolean(env.APIFY_TOKEN);
  const supaOk = Boolean(env.SUPABASE_SERVICE_KEY);
  const aiOk = Boolean(env.AI);
  checks.push({
    id: "worker",
    title: "\u042D\u0442\u043E \u043D\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440",
    status: "ok",
    detail: `\u041E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u043A\u043E\u0434 \u043F\u043E\u0440\u0442\u0440\u0435\u0442\u0430, \u0432\u0435\u0440\u0441\u0438\u044F ${esc(env.APP_VERSION || "dev")}. \u0415\u0441\u043B\u0438 \u0431\u044B \u0437\u0434\u0435\u0441\u044C \u0431\u044B\u043B \u0447\u0443\u0436\u043E\u0439 \xABHello world\xBB, \u044D\u0442\u043E\u0439 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u044B \u0431\u044B \u043D\u0435 \u0431\u044B\u043B\u043E.`
  });
  checks.push({
    id: "assets",
    title: "\u0418\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441 (static assets)",
    status: assetsOk ? "ok" : "fail",
    detail: assetsOk ? "\u041F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0431\u0440\u0430\u0443\u0437\u0435\u0440 \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u0442 index.html, js \u0438 css \u0438\u0437 \u043F\u0430\u043F\u043A\u0438 frontend/." : "\u041D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D. \u0414\u0430\u0448\u0431\u043E\u0440\u0434 \u2192 \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Settings \u2192 Build \u2192 Static assets: \u0443\u0431\u0435\u0434\u0438\u0442\u0435\u0441\u044C, \u0447\u0442\u043E \u0434\u0438\u0440\u0435\u043A\u0442\u043E\u0440\u0438\u044F \u0441\u0431\u043E\u0440\u043A\u0438 \u2014 frontend.",
    fix: assetsOk ? void 0 : "Workers & Pages \u2192 \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Settings \u2192 Build \u2192 Static assets \u2192 Directory: frontend. \u041B\u0438\u0431\u043E \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0432\u043E\u0440\u043A\u0435\u0440 \u0447\u0435\u0440\u0435\u0437 Upload (\u0441\u043C. docs/DASHBOARD.md)."
  });
  checks.push({
    id: "kv",
    title: "KV (\u0441\u043D\u0430\u043F\u0448\u043E\u0442\u044B, \xAB\u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB)",
    status: kvOk ? "ok" : "fail",
    detail: kvOk ? "\u041F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0441\u043B\u0435\u043F\u043A\u0438 \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0438 \u0434\u0438\u0444\u0444\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F." : "\u041D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0430\u043D\u0430\u043B\u0438\u0437 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442, \u043D\u043E \xAB\u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB, \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0438 \u0434\u0430\u0439\u0434\u0436\u0435\u0441\u0442 \u0431\u0443\u0434\u0443\u0442 \u043F\u0443\u0441\u0442\u044B\u043C\u0438.",
    fix: kvOk ? void 0 : "Workers & Pages \u2192 KV \u2192 \u0441\u043E\u0437\u0434\u0430\u0442\u044C namespace \u2192 \u0441\u043A\u043E\u043F\u0438\u0440\u0443\u0439\u0442\u0435 \u0435\u0433\u043E ID. \u0417\u0430\u0442\u0435\u043C \u043D\u0430 GitHub \u043E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 wrangler.toml \u2192 \u043A\u0430\u0440\u0430\u043D\u0434\u0430\u0448 \u2192 \u0440\u0430\u0441\u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0438\u0440\u0443\u0439\u0442\u0435 \u0431\u043B\u043E\u043A [[kv_namespaces]] \u0438 \u0432\u0441\u0442\u0430\u0432\u044C\u0442\u0435 id \u2192 Commit. \u0414\u0435\u043F\u043B\u043E\u0439 \u043F\u0440\u043E\u0438\u0437\u043E\u0439\u0434\u0451\u0442 \u0441\u0430\u043C."
  });
  checks.push({
    id: "apify",
    title: "Apify (\u0434\u0430\u043D\u043D\u044B\u0435 \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445)",
    status: apifyOk ? "ok" : "warn",
    detail: apifyOk ? `\u041A\u043B\u044E\u0447 \u0437\u0430\u0434\u0430\u043D, \u0430\u043A\u0442\u043E\u0440 ${esc(env.APIFY_ACTOR_ID || "fRSgBvgbsRB4o7t30")}.` : "\u041A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D: \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u0432, \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u043E\u0432 \xAB\u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430\xBB \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u2014 \u043E\u0441\u0442\u0430\u043D\u0435\u0442\u0441\u044F OpenStreetMap.",
    fix: apifyOk ? void 0 : "console.apify.com \u2192 Settings \u2192 Integrations \u2192 Personal API token. \u0417\u0430\u0442\u0435\u043C \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Settings \u2192 Variables and Secrets \u2192 Add \u2192 Secret \u2192 APIFY_TOKEN."
  });
  checks.push({
    id: "supabase",
    title: "Supabase (\u0432\u0445\u043E\u0434, VIP/PRO)",
    status: supaOk ? "ok" : "warn",
    detail: supaOk ? "\u041A\u043B\u044E\u0447 \u0437\u0430\u0434\u0430\u043D: \u0432\u0445\u043E\u0434 \u043F\u043E email \u0438 OAuth \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442." : "\u041A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D: \u0430\u043D\u0430\u043B\u0438\u0437 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0431\u0435\u0437 \u0432\u0445\u043E\u0434\u0430, \u043D\u043E \u043A\u043D\u043E\u043F\u043A\u0438 \xAB\u0412\u043E\u0439\u0442\u0438\xBB/PRO \u043D\u0435 \u0437\u0430\u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442.",
    fix: supaOk ? void 0 : "Supabase \u2192 Project Settings \u2192 API \u2192 service_role key. \u0417\u0430\u0442\u0435\u043C \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Settings \u2192 Variables and Secrets \u2192 Secret \u2192 SUPABASE_SERVICE_KEY."
  });
  checks.push({
    id: "ai",
    title: "Workers AI (\u0447\u0430\u0442 \u0438 \u043E\u0442\u0447\u0451\u0442)",
    status: aiOk ? "ok" : "warn",
    detail: aiOk ? "\u041F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \xABAI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\xBB \u0438 \u043E\u0442\u0447\u0451\u0442 \u0433\u0435\u043D\u0435\u0440\u0438\u0440\u0443\u044E\u0442\u0441\u044F \u043C\u043E\u0434\u0435\u043B\u044C\u044E." : "\u041D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0447\u0430\u0442 \u0438 \u043E\u0442\u0447\u0451\u0442 \u0431\u0443\u0434\u0443\u0442 \u0432 \u0448\u0430\u0431\u043B\u043E\u043D\u043D\u043E\u043C \u0440\u0435\u0436\u0438\u043C\u0435 (\u0431\u0435\u0437 \u043C\u043E\u0434\u0435\u043B\u0438).",
    fix: aiOk ? void 0 : "\u0412\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Settings \u2192 Bindings \u2192 Add \u2192 Workers AI, Variable name: AI. \u041E\u0431\u044B\u0447\u043D\u043E \u0443\u0436\u0435 \u043F\u0440\u0438\u0445\u043E\u0434\u0438\u0442 \u0438\u0437 \u043A\u043E\u043D\u0444\u0438\u0433\u0430."
  });
  let analyze = { okStatus: 0, places: 0, source: "\u2014", coverage: "" };
  let analyzeDisabled = "\u0447\u0442\u043E\u0431\u044B \u043D\u0435 \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0442\u044C \u0441\u043A\u0440\u0430\u043F\u0435\u0440 \u043F\u0440\u0438 \u043A\u0430\u0436\u0434\u043E\u043C \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0438 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u044B";
  if (url.searchParams.get("run") === "1") {
    analyzeDisabled = "";
    analyze = await probeAnalyze(env);
  }
  const fails = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  const overall = fails ? "fail" : warns ? "warn" : "ok";
  const color = { ok: "#3ddc97", warn: "#ffc857", fail: "#ff6b6b" }[overall];
  const title = fails ? "\u0415\u0441\u0442\u044C \u0431\u043B\u043E\u043A\u0435\u0440\u044B \u2014 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441 \u0438\u043B\u0438 \u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0435 \u043D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D\u044B" : warns ? "\u0412\u0441\u0451 \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0435\u0442\u0441\u044F, \u043D\u043E \u0447\u0430\u0441\u0442\u044C \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0430" : "\u0412\u0441\u0451 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u043E";
  const rows = checks.map((c) => {
    const col = { ok: "#3ddc97", warn: "#ffc857", fail: "#ff6b6b" }[c.status];
    const mark = { ok: "\u2713", warn: "!", fail: "\u2717" }[c.status];
    return `<div class="row">
        <div class="mark" style="color:${col};border-color:${col}33;background:${col}14">${mark}</div>
        <div class="body">
          <div class="t">${esc(c.title)}</div>
          <div class="d">${esc(c.detail)}</div>
          ${c.fix ? `<div class="fix">\u041A\u0430\u043A \u0438\u0441\u043F\u0440\u0430\u0432\u0438\u0442\u044C: ${esc(c.fix)}</div>` : ""}
        </div>
      </div>`;
  }).join("");
  const analyzeBlock = url.searchParams.get("run") === "1" ? `<div class="row">
          <div class="mark" style="color:${analyze.okStatus === 200 ? "#3ddc97" : "#ff6b6b"}">${analyze.okStatus === 200 ? "\u2713" : "\u2717"}</div>
          <div class="body">
            <div class="t">\u041F\u0440\u043E\u0431\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430</div>
            <div class="d">${analyze.okStatus === 200 ? `HTTP 200, \u043C\u0435\u0441\u0442: ${analyze.places}, \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A: ${esc(analyze.source)}. ${esc(analyze.coverage)}` : `HTTP ${analyze.okStatus || "0"}. ${esc(analyze.coverage)}`}</div>
          </div>
        </div>` : `<div class="hint">\u041F\u0440\u043E\u0431\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437 \u043D\u0435 \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u043B\u0441\u044F (${esc(analyzeDisabled)}).
         <a href="?run=1">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u043E\u0431\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437</a> \u2014 \u043E\u043D \u043C\u043E\u0436\u0435\u0442 \u043F\u043E\u0442\u0440\u0430\u0442\u0438\u0442\u044C \u043E\u0434\u0438\u043D \u0437\u0430\u043F\u0443\u0441\u043A Apify.</div>`;
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Atlas \xB7 \u0441\u0430\u043C\u043E\u0434\u0438\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0430</title>
<style>
  :root{color-scheme:dark}
  body{margin:0;min-height:100vh;background:#0b0b12;color:#e8e6f0;
       font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:28px 16px}
  .wrap{max-width:760px;margin:0 auto}
  .head{display:flex;align-items:center;gap:12px;margin-bottom:6px}
  .logo{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;
        background:rgba(124,92,255,.16);color:#a78bfa;border:1px solid rgba(124,92,255,.3);font-weight:700}
  h1{font-size:18px;margin:0}
  .sub{color:#9b96ad;font-size:13px;margin:0 0 18px}
  .verdict{border:1px solid ${color}40;background:${color}14;color:${color};
           border-radius:12px;padding:12px 14px;font-weight:600;margin-bottom:16px}
  .row{display:flex;gap:12px;padding:12px;border:1px solid rgba(255,255,255,.09);
       border-radius:12px;background:#14131d;margin-bottom:8px}
  .mark{width:26px;height:26px;flex:0 0 26px;border-radius:50%;display:grid;place-items:center;
        font-weight:700;border:1px solid rgba(255,255,255,.1)}
  .t{font-weight:600;font-size:14px}
  .d{color:#a9a4bd;font-size:13px;margin-top:2px}
  .fix{margin-top:8px;font-size:12px;color:#c9b8ff;background:#1d1a2e;
       border:1px solid rgba(124,92,255,.25);border-radius:8px;padding:8px 10px}
  .hint{font-size:13px;color:#9b96ad;margin:10px 0 18px}
  a{color:#9f8cff}
  .links{margin-top:20px;padding-top:16px;border-top:1px solid rgba(255,255,255,.08);
         display:flex;gap:14px;flex-wrap:wrap;font-size:13px}
  .copy{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#cfcae0;
        background:#191725;border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:8px 10px;
        word-break:break-all;margin-top:6px}
</style></head><body><div class="wrap">
  <div class="head"><div class="logo">A</div><h1>Atlas \xB7 \u0441\u0430\u043C\u043E\u0434\u0438\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0430</h1></div>
  <p class="sub">\u0410\u0434\u0440\u0435\u0441: ${esc(url.origin)} \xB7 \u0432\u0435\u0440\u0441\u0438\u044F ${esc(env.APP_VERSION || "dev")} \xB7 ${(/* @__PURE__ */ new Date()).toLocaleString("ru-RU")}</p>
  <div class="verdict">${esc(title)}</div>
  ${rows}
  ${analyzeBlock}
  <div class="links">
    <a href="/">\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441</a>
    <a href="/health">/health (JSON)</a>
    <a href="/ready">/ready (\u043C\u0430\u0440\u043A\u0435\u0440 \u0432\u043E\u0440\u043A\u0435\u0440\u0430)</a>
    <a href="/diag?run=1">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u043E\u0431\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437</a>
  </div>
  <div class="copy">\u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u043E\u0434\u043D\u043E\u0439 \u0441\u0442\u0440\u043E\u043A\u043E\u0439: /ready \u043E\u0442\u0434\u0430\u0451\u0442 <code>{"worker":"portrait"}</code> \u2014 \u0437\u043D\u0430\u0447\u0438\u0442 \u0430\u0434\u0440\u0435\u0441 \u043D\u0430\u0448. \u0415\u0441\u043B\u0438 \u043F\u0440\u0438\u0445\u043E\u0434\u0438\u0442 \xABHello world\xBB, \u0437\u0430\u043F\u0440\u043E\u0441 \u043F\u043E\u043F\u0430\u043B \u0432 \u0434\u0440\u0443\u0433\u043E\u0439 \u0432\u043E\u0440\u043A\u0435\u0440: Workers &amp; Pages \u2192 \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Overview / Settings \u2192 Domains &amp; Routes.</div>
  <div class="copy">\u0415\u0441\u043B\u0438 \u043E\u0442\u043A\u0440\u044B\u0442 \xABHello world\xBB \u0441 \u044D\u0442\u0438\u043C \u0430\u0434\u0440\u0435\u0441\u043E\u043C \u2014 \u044D\u0442\u043E \u0447\u0443\u0436\u043E\u0439 \u0432\u043E\u0440\u043A\u0435\u0440. \u041D\u0430\u0441\u0442\u043E\u044F\u0449\u0438\u0439 \u0430\u0434\u0440\u0435\u0441 \u0432\u0438\u0434\u0435\u043D \u0432 \u0434\u0430\u0448\u0431\u043E\u0440\u0434\u0435: Workers &amp; Pages \u2192 \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 \u0432\u043A\u043B\u0430\u0434\u043A\u0430 \xABOverview\xBB/\xABSettings \u2192 Domains &amp; Routes\xBB.</div>
</div></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
  });
}

// worker/index.ts
var LANDING = "__portrait_ready__";
var SHORT_API = {
  "/health": "/api/health",
  "/healthz": "/api/health",
  "/api": "/api/health"
};
function shortApiPath(path) {
  return SHORT_API[path];
}
function assetsMissingHtml(env, url) {
  const api = `${url.origin}/api/health`;
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Atlas: \u0432\u043E\u0440\u043A\u0435\u0440 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442, \u0441\u0442\u0430\u0442\u0438\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0430</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b12;color:#e8e6f0;
       font:15px/1.6 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .card{max-width:620px;margin:24px;padding:28px;border:1px solid rgba(255,255,255,.12);
        border-radius:16px;background:#15141f}
  h1{margin:0 0 6px;font-size:20px}
  p{margin:8px 0;color:#a9a4bd}
  code{background:#24213a;padding:2px 6px;border-radius:6px;color:#c9b8ff}
  ol{margin:10px 0 0;padding-left:20px;color:#cfcae0}
  a{color:#9f8cff}
  .bad{color:#ff8a8a}
</style></head><body><div class="card">
  <h1>\u0412\u043E\u0440\u043A\u0435\u0440 \u0436\u0438\u0432, \u043D\u043E \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D</h1>
  <p>\u042D\u0442\u043E \u043D\u0430\u0448 \u043A\u043E\u0434 (<span class="bad">${LANDING}</span>), \u0437\u043D\u0430\u0447\u0438\u0442 \u0434\u0435\u043F\u043B\u043E\u0439 \u043F\u0440\u043E\u0448\u0451\u043B, \u043D\u043E
  Cloudflare \u043D\u0435 \u0440\u0430\u0437\u0434\u0430\u0451\u0442 \u0444\u0430\u0439\u043B\u044B \u0438\u0437 <code>frontend/</code> \u043A\u0430\u043A static assets.</p>
  <ol>
    <li>\u0421\u043A\u043E\u0440\u0435\u0435 \u0432\u0441\u0435\u0433\u043E, \u0432 \u0434\u0430\u0448\u0431\u043E\u0440\u0434\u0435 \u043E\u0441\u0442\u0430\u043B\u0441\u044F \u0434\u0435\u043C\u043E-\u0432\u043E\u0440\u043A\u0435\u0440 <b>Hello world</b> \u043F\u043E\u0434 \u0442\u0435\u043C \u0436\u0435
        \u0438\u043C\u0435\u043D\u0435\u043C \u2014 \u043D\u0430\u0448 \u0434\u0435\u043F\u043B\u043E\u0439 \u043F\u0435\u0440\u0435\u0437\u0430\u043F\u0438\u0441\u0430\u043B \u0435\u0433\u043E, \u043D\u043E \u0431\u0435\u0437 assets. \u0417\u0430\u0434\u0435\u043F\u043B\u043E\u0439\u0442\u0435 \u0438\u0437 \u043F\u0430\u043F\u043A\u0438 \u043F\u0440\u043E\u0435\u043A\u0442\u0430:
        <code>npm run cf:deploy</code>.</li>
    <li>\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435, \u0447\u0442\u043E \u0432 <code>wrangler.toml</code> \u0435\u0441\u0442\u044C \u0431\u043B\u043E\u043A
        <code>[assets] directory = "./frontend"</code> \u0438
        <code>binding = "ASSETS"</code>.</li>
    <li>\u0414\u0438\u0430\u0433\u043D\u043E\u0441\u0442\u0438\u043A\u0430 API: <a href="${api}">${api}</a></li>
  </ol>
  <p style="margin-top:16px">\u0415\u0441\u043B\u0438 \u0432 \u0441\u0441\u044B\u043B\u043A\u0435 \u0432\u044B\u0448\u0435 <code>"kv": false</code> \u2014 \u043D\u0435 \u0432\u0441\u0442\u0430\u0432\u043B\u0435\u043D id
  KV-namespace \u0432 <code>wrangler.toml</code>.</p>
</div></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path === "/__diag" || path === "/diag") {
      return diagnosticsPage(env, url);
    }
    let req = request;
    if (path === "/ready" || path === "/__ready") {
      url.pathname = `/${LANDING}`;
      req = new Request(url.toString(), request);
    } else {
      const alias = shortApiPath(path);
      if (alias) {
        url.pathname = alias;
        req = new Request(url.toString(), request);
      }
    }
    if (!url.pathname.startsWith("/api/")) {
      if (url.pathname.startsWith(`/${LANDING}`)) {
        return new Response(
          JSON.stringify({
            ok: true,
            worker: "portrait",
            version: env.APP_VERSION || "dev",
            assets: Boolean(env.ASSETS),
            kv: Boolean(env.PORTRAIT_KV),
            time: (/* @__PURE__ */ new Date()).toISOString()
          }),
          { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }
        );
      }
      if (!env.ASSETS) return assetsMissingHtml(env, url);
      try {
        return await env.ASSETS.fetch(req);
      } catch (e) {
        console.error("assets fetch failed", String(e));
        return assetsMissingHtml(env, url);
      }
    }
    const cors = corsHeaders(env, request.headers.get("origin"));
    try {
      const res = await handleApi(req, env, ctx);
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors)) headers.set(k, v);
      headers.set("x-portrait-version", env.APP_VERSION || "dev");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
    } catch (e) {
      const message = String(e?.stack || e);
      console.error("api error", message);
      return new Response(JSON.stringify({ detail: "\u0412\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u044F\u044F \u043E\u0448\u0438\u0431\u043A\u0430 \u0432\u043E\u0440\u043A\u0435\u0440\u0430", error: String(e) }), {
        status: 500,
        headers: { ...cors, "content-type": "application/json; charset=utf-8" }
      });
    }
  },
  /**
   * Крон: раз в неделю обновляем наблюдаемые зоны и считаем диффы,
   * чтобы дайджест «что открылось/закрылось» был всегда под рукой.
   * Расписание — [triggers] в wrangler.toml.
   */
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      runCron(env).then((r) => console.log(`cron done: ${r.zones} zones, ${r.errors} errors`)).catch((e) => console.error("cron failed", String(e)))
    );
  }
};

// worker/inline-assets.ts
var INLINE_ASSETS = {
  "css/style.css": {
    "body": `* { margin: 0; padding: 0; box-sizing: border-box; }

:root {
    /* \u0410\u0442\u043B\u0430\u0441: \u0442\u0451\u043F\u043B\u044B\u0439 \u0433\u0440\u0430\u0444\u0438\u0442 \u0438 \u0431\u0443\u043C\u0430\u0433\u0430. \u041E\u0434\u0438\u043D \u0430\u043A\u0446\u0435\u043D\u0442 (\u0433\u043B\u0438\u043D\u0430), \u043D\u0438\u043A\u0430\u043A\u043E\u0439 \u0440\u0430\u0434\u0443\u0433\u0438. */
    --background: oklch(0.245 0.008 75);
    --foreground: oklch(0.935 0.008 80);
    --ink: oklch(0.318 0.026 45);
    --ink-fg: oklch(0.955 0.01 80);
    --card: oklch(0.285 0.009 75);
    --card-hover: oklch(0.318 0.01 75);
    --popover: oklch(0.295 0.009 75);
    --primary: oklch(0.62 0.098 42);
    --primary-foreground: oklch(0.19 0.012 60);
    --primary-soft: oklch(0.62 0.098 42 / 0.14);
    --secondary: oklch(0.345 0.008 75);
    --muted: oklch(0.345 0.008 75);
    --muted-fg: oklch(0.705 0.012 80);
    --accent: oklch(0.35 0.01 75);
    --destructive: oklch(0.6 0.135 28);
    --success: oklch(0.62 0.07 150);
    --warning: oklch(0.74 0.09 78);
    --border: oklch(0.44 0.01 75);
    --input: oklch(0.42 0.01 75);
    --ring: oklch(0.7 0.09 45);
    --sidebar: oklch(0.265 0.009 75);
    /* \u041F\u0440\u044F\u043C\u044B\u0435 \u0443\u0433\u043B\u044B: \u0440\u0430\u0434\u0438\u0443\u0441 \u043E\u0434\u0438\u043D \u0438 \u043F\u043E\u0447\u0442\u0438 \u043D\u0443\u043B\u0435\u0432\u043E\u0439 */
    --radius: 1px;
}

body[data-theme="light"] {
    /* \u0411\u0443\u043C\u0430\u0433\u0430: \u043D\u0435 \u0431\u0435\u043B\u0430\u044F, \u0430 \u0442\u0451\u043F\u043B\u0430\u044F */
    --background: oklch(0.935 0.008 82);
    --foreground: oklch(0.25 0.012 70);
    --ink: oklch(0.285 0.026 45);
    --ink-fg: oklch(0.955 0.01 80);
    --card: oklch(0.958 0.006 82);
    --card-hover: oklch(0.915 0.01 82);
    --popover: oklch(0.97 0.005 82);
    --primary: oklch(0.47 0.1 40);
    --primary-foreground: oklch(0.96 0.01 80);
    --primary-soft: oklch(0.47 0.1 40 / 0.12);
    --secondary: oklch(0.9 0.008 82);
    --muted: oklch(0.9 0.008 82);
    --muted-fg: oklch(0.49 0.012 70);
    --accent: oklch(0.885 0.012 82);
    --border: oklch(0.8 0.012 78);
    --input: oklch(0.78 0.012 78);
    --ring: oklch(0.5 0.1 42);
    --sidebar: oklch(0.945 0.007 82);
}

#mobile-panel-btn { display: none; }
#mobile-handle { display: none; }
#mobile-overlay { display: none; }
@media (max-width: 920px) {
    #mobile-handle { display: flex; }
}


/* \u0421\u043A\u0440\u044B\u0432\u0430\u0435\u043C \u0444\u043B\u0430\u0433 OSM attribution */
.leaflet-attribution-flag,
.leaflet-control-attribution svg {
    display: none !important;
}

/* \u0424\u0438\u043B\u044C\u0442\u0440\u044B \u043A\u0430\u0440\u0442 \u2014 \u0441\u043C\u044F\u0433\u0447\u0435\u043D\u0438\u0435 \u043A\u043E\u043D\u0442\u0440\u0430\u0441\u0442\u0430 \u0438 \u044F\u0440\u043A\u043E\u0441\u0442\u0438 */
/* \u0422\u0451\u043C\u043D\u0430\u044F \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u0430: \u0442\u0430 \u0436\u0435 \u043A\u0430\u0440\u0442\u0430 OSM, \u043D\u043E \u0438\u043D\u0432\u0435\u0440\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u0430\u044F (\u0431\u0435\u0437 \u0432\u0442\u043E\u0440\u043E\u0433\u043E \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430) */
.leaflet-tile-pane {
    filter: invert(1) hue-rotate(180deg) brightness(0.92) contrast(0.88) saturate(0.5);
}
body[data-theme="light"] .leaflet-tile-pane {
    filter: saturate(0.7) contrast(0.94);
}

/* \u0410\u043D\u0438\u043C\u0430\u0446\u0438\u044F \u043F\u043E\u044F\u0432\u043B\u0435\u043D\u0438\u044F \u0442\u0443\u043B\u0431\u0430\u0440\u0430 \u0440\u0438\u0441\u043E\u0432\u0430\u043D\u0438\u044F */
.draw-toolbar {
    position: absolute;
    bottom: 32px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1200;
    display: flex;
    gap: 10px;
    padding: 10px 14px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
}


.draw-toolbar button {
    padding: 8px 16px;
    border-radius: var(--radius);
    border: 1px solid var(--border);
    background: var(--background);
    color: var(--foreground);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 6px;
}


.draw-toolbar button.btn-finish {
    background: var(--primary);
    color: var(--ink-fg);
    border-color: var(--primary);
}


/* \u0421\u043A\u0440\u044B\u0432\u0430\u0435\u043C \u0441\u0442\u0430\u043D\u0434\u0430\u0440\u0442\u043D\u044B\u0439 \u0443\u0436\u0430\u0441\u043D\u044B\u0439 \u0442\u0443\u043B\u0431\u0430\u0440 Leaflet Draw */
.leaflet-draw-actions {
    display: none !important;
}

body {
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
    background: var(--background);
    color: var(--foreground);
    overflow: hidden;
    height: 100vh;
    font-size: 14px;
    -webkit-font-smoothing: antialiased;
}

#app { display: flex; height: 100vh; width: 100vw; }

/* \u041D\u0430\u0432\u0438\u0433\u0430\u0446\u0438\u044F \u0436\u0438\u0432\u0451\u0442 \u0432 \u0448\u0430\u043F\u043A\u0435: \u043D\u0438\u043A\u0430\u043A\u043E\u0439 \u0432\u0435\u0440\u0442\u0438\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u043F\u043E\u043B\u043E\u0441\u044B \u0441\u043B\u0435\u0432\u0430. */
.header-nav {
    display: flex; align-items: center; gap: 2px;
    margin-left: 18px; margin-right: auto;
    border-left: 1px solid var(--border); padding-left: 12px;
}
.nav-btn {
    width: 32px; height: 32px; border: none; background: transparent;
    color: var(--muted-fg); border-radius: var(--radius); cursor: pointer;
    display: flex; align-items: center; justify-content: center;
}
.nav-btn.active { background: var(--accent); color: var(--foreground); }
.nav-btn .ic { width: 17px; height: 17px; }
.brand-mark {
    width: 24px; height: 24px; border: 1px solid var(--primary);
    color: var(--primary); display: flex; align-items: center; justify-content: center;
    font-size: 12px; font-weight: 700; letter-spacing: 0.5px;
    font-family: ui-monospace, 'Courier New', monospace;
}

#main { flex: 1; display: flex; flex-direction: column; min-width: 0; }

#header {
    height: 54px; background: var(--card);
    border-bottom: 1px solid var(--border);
    display: flex; align-items: center;
    padding: 0 16px 0 14px; flex-shrink: 0;
}
.header-left { display: flex; align-items: center; gap: 12px; }
.header-title {
    font-size: 14px; font-weight: 600; letter-spacing: 1.2px;
    text-transform: uppercase; color: var(--foreground);
}
.header-badge {
    padding: 2px 8px; border-radius: var(--radius);
    background: var(--primary-soft); color: var(--primary);
    border: 1px solid oklch(0.58 0.21 277 / 0.2);
    font-size: 10px; font-weight: 600;
    font-family: ui-monospace, 'Courier New', monospace;
}
.header-right { display: flex; align-items: center; gap: 12px; }

.search-box { position: relative; width: 280px; z-index: 10001; }
.search-icon {
    position: absolute; left: 12px; top: 50%; transform: translateY(-50%);
    width: 14px; height: 14px; color: var(--muted-fg);
}
#search-input {
    width: 100%; height: 34px; border-radius: var(--radius);
    border: 1px solid var(--border); background: var(--background);
    color: var(--foreground); padding: 0 12px 0 36px;
    font-size: 13px; outline: none;
}
#search-input:focus { border-color: var(--primary); }
#search-results {
    position: absolute; top: 40px; left: 0; right: 0;
    background: var(--popover); border: 1px solid var(--border);
    border-radius: var(--radius); max-height: 320px; overflow-y: auto;
    z-index: 10000;
}
.leaflet-pane { z-index: 100 !important; }
.leaflet-top, .leaflet-bottom { z-index: 200 !important; }
.search-item { padding: 10px 14px; cursor: pointer; font-size: 13px; border-bottom: 1px solid var(--border); }

#theme-toggle {
    width: 34px; height: 34px;
    background: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    color: var(--muted-fg);
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
}
#theme-toggle svg { width: 16px; height: 16px; }
#theme-toggle .icon-light { display: none; }
body[data-theme="light"] #theme-toggle .icon-dark { display: none; }
body[data-theme="light"] #theme-toggle .icon-light { display: block; }



#user-info {
    display: flex;
    align-items: center;
    gap: 12px !important; /* \u0415\u0434\u0438\u043D\u044B\u0439 \u043E\u0442\u0441\u0442\u0443\u043F \u0434\u043B\u044F \u0432\u0441\u0435\u0445 */
}
#user-info > * {
    margin: 0 !important; /* \u0423\u0431\u0438\u0440\u0430\u0435\u043C \u043B\u0438\u0448\u043D\u0438\u0435 \u043C\u0430\u0440\u0436\u0438\u043D\u044B, \u0447\u0442\u043E\u0431\u044B gap \u0440\u0430\u0431\u043E\u0442\u0430\u043B \u0447\u0438\u0441\u0442\u043E */
}
#theme-toggle {
    margin-right: 2px;
}
#profile-trigger {
    margin-left: 2px;
    margin-right: 6px;
}

#profile-trigger {
    width: 34px; height: 34px; border-radius: var(--radius);
    background: var(--primary); color: var(--primary-foreground);
    display: flex; align-items: center; justify-content: center;
    cursor: pointer;
}
#profile-trigger svg { width: 16px; height: 16px; }

#workspace { flex: 1; display: flex; min-height: 0; }
#map-section { flex: 1; position: relative; min-width: 300px; border-right: 1px solid var(--border); }
#map { width: 100%; height: 100%; background: var(--background); }
.leaflet-container { background: var(--background) !important; }

#map-legend {
    position: absolute; bottom: 16px; left: 16px; z-index: 400;
    background: var(--card);
    border: 1px solid var(--border); border-radius: var(--radius);
    padding: 10px 14px; pointer-events: none;
    opacity: 0.95;
}
.legend-title {
    font-size: 10px; font-weight: 600;
    text-transform: uppercase; letter-spacing: 0.5px;
    color: var(--muted-fg); margin-bottom: 6px;
}
.legend-items { display: flex; gap: 12px; font-size: 11px; }
.legend-items span { display: flex; align-items: center; gap: 5px; }
.legend-dot { width: 8px; height: 8px; border-radius: 50%; }
.legend-dot.high { background: var(--ink); }
.legend-dot.mid { background: var(--warning); }
.legend-dot.low { background: var(--muted-fg); }

#resizer {
    width: 4px; background: var(--border); cursor: col-resize;
    position: relative; flex-shrink: 0;
}
.resizer-handle {
    position: absolute; top: 50%; left: 50%;
    transform: translate(-50%, -50%);
    width: 3px; height: 50px; background: var(--muted-fg);
    border-radius: var(--radius); opacity: 0.5;
}

#sidebar {
    width: 400px; min-width: 360px; max-width: 760px;
    background: var(--background); display: flex; flex-direction: column;
    overflow-y: auto; padding: 16px; gap: 14px; flex-shrink: 0;
}

#scores-panel { display: flex; flex-direction: column; gap: 12px; }
.score-card {
    background: var(--card); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 16px;
}
body[data-theme="light"] .score-card {
}

.score-overall {
    background: var(--ink);
    border: none; color: var(--ink-fg);
}
.score-overall .score-label { color: oklch(0.9 0.01 80 / 0.8); }
.score-overall .score-big { color: var(--ink-fg); }
.score-label {
    font-size: 11px; font-weight: 600;
    text-transform: uppercase; letter-spacing: 0.5px;
    color: var(--muted-fg); margin-bottom: 6px;
}
.score-big { font-size: 32px; font-weight: 700; color: var(--foreground); letter-spacing: -1px; }
.score-sub { font-size: 11px; color: var(--muted-fg); margin-top: 2px; }

.metrics-grid { display: flex; flex-direction: column; gap: 8px; }
.metric-row {
    display: flex; align-items: center; gap: 10px;
    padding: 8px 10px; border-radius: var(--radius);
    cursor: pointer;
}
.metric-row.active { background: var(--primary-soft); }
.metric-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.metric-label { flex: 1; font-size: 13px; color: var(--foreground); }
.metric-bar-bg { width: 60px; height: 4px; background: var(--secondary); border-radius: var(--radius); overflow: hidden; }
.metric-bar-fill { height: 100%; border-radius: var(--radius); }
.metric-value {
    font-size: 12px; font-weight: 600; color: var(--foreground);
    width: 30px; text-align: right; font-family: ui-monospace, 'Courier New', monospace;
}

#actions-panel { display: flex; flex-direction: column; gap: 8px; }
#quick-questions { display: flex; flex-wrap: wrap; gap: 6px; }

.btn-primary, .btn-primary-sm {
    background: var(--primary); color: var(--primary-foreground);
    border: none; border-radius: var(--radius); cursor: pointer;
    font-weight: 600;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
}
.btn-primary { padding: 10px 16px; font-size: 14px; width: 100%; }
.btn-primary-sm { padding: 6px 14px; font-size: 12px; }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

.btn-outline {
    background: transparent; color: var(--foreground);
    border: 1px solid var(--border); border-radius: var(--radius);
    padding: 9px 14px; font-size: 13px; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
}

.btn-ghost {
    background: transparent; color: var(--muted-fg);
    border: 1px solid var(--border); border-radius: var(--radius);
    padding: 5px 12px; font-size: 12px; cursor: pointer;
}

.btn-chip {
    padding: 6px 12px; border-radius: var(--radius);
    border: 1px solid var(--border); background: var(--card);
    color: var(--muted-fg); font-size: 12px; cursor: pointer;
}

.btn-primary svg, .btn-outline svg { width: 14px; height: 14px; }

#chat-section {
    background: var(--card); border: 1px solid var(--border);
    border-radius: var(--radius); display: flex; flex-direction: column;
    flex: 1; min-height: 320px; overflow: hidden;
}
.chat-section-header {
    padding: 12px 14px; border-bottom: 1px solid var(--border);
    display: flex; align-items: center; gap: 8px;
    font-size: 12px; font-weight: 600;
    text-transform: uppercase; letter-spacing: 0.5px;
}
.spark-icon { width: 14px; height: 14px; color: var(--primary); }
.version-badge {
    margin-left: auto; font-size: 10px; color: var(--muted-fg);
    text-transform: none; letter-spacing: 0; font-weight: 500;
    font-family: 'SF Mono', monospace;
}

#chat-messages {
    flex: 1; overflow-y: auto; padding: 12px;
    display: flex; flex-direction: column; gap: 10px;
}
.message { max-width: 90%; }
.msg-assistant {
    background: var(--secondary); border-radius: var(--radius);
    padding: 11px 13px; font-size: 13px; line-height: 1.5;
    align-self: flex-start;
}
.msg-user {
    background: var(--primary); color: var(--primary-foreground);
    border-radius: var(--radius); padding: 11px 13px;
    font-size: 13px; align-self: flex-end;
}
body[data-theme="light"] #chat-messages .msg-user {
    color: var(--ink-fg);
}
.msg-loading {
    background: var(--secondary); padding: 10px 12px;
    font-size: 12px; color: var(--muted-fg);
}

.chat-input-box {
    padding: 10px; border-top: 1px solid var(--border);
    display: flex; gap: 6px;
}
#chat-input {
    flex: 1; background: var(--background); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 8px 12px;
    color: var(--foreground); font-size: 13px; outline: none;
}
#chat-input:focus { border-color: var(--primary); }
#send-btn {
    width: 32px; height: 32px; background: var(--primary);
    border: none; border-radius: var(--radius); color: var(--primary-foreground);
    cursor: pointer; display: flex; align-items: center; justify-content: center;
}
#send-btn svg { width: 14px; height: 14px; }

#city-modal, #auth-modal, #profile-modal, #confirm-modal, #report-modal,
#changes-modal, #watch-modal {
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    z-index: 10000; display: flex; justify-content: center; align-items: center;
}
.modal-bg {
    position: absolute; top: 0; left: 0; right: 0; bottom: 0;
    background: rgba(0,0,0,0.7);
}
.modal-box {
    position: relative; z-index: 1; background: var(--card);
    border: 1px solid var(--border); border-radius: var(--radius);
    padding: 32px 28px; max-width: 420px; width: 90%;
    text-align: center;
}
.modal-box h2 { font-size: 20px; font-weight: 700; margin-bottom: 6px; color: var(--foreground); }
.modal-sub, .modal-box p { font-size: 13px; color: var(--muted-fg); margin-bottom: 16px; }
.modal-icon { font-size: 44px; margin-bottom: 12px; }
.modal-close {
    position: absolute; top: 14px; right: 14px;
    width: 30px; height: 30px; border-radius: var(--radius);
    border: none; background: var(--accent); color: var(--foreground);
    font-size: 18px; cursor: pointer;
}
.modal-actions { display: flex; gap: 8px; justify-content: center; }
.modal-actions button { padding: 9px 20px; width: auto; }

.auth-buttons {
    display: flex;
    gap: 10px;
    margin-top: 8px;
}
.auth-buttons button {
    flex: 1;
    padding: 11px 16px;
}

.btn-social {
    width: 100%; padding: 10px 16px; margin-bottom: 8px;
    background: var(--secondary); border: 1px solid var(--border);
    border-radius: var(--radius); color: var(--foreground); font-size: 14px;
    cursor: pointer; display: flex; align-items: center; gap: 12px;
}
.social-icon {
    width: 24px; height: 24px; border-radius: var(--radius); color: var(--ink-fg);
    display: flex; align-items: center; justify-content: center;
    font-weight: 700; font-size: 13px; flex-shrink: 0;
}
.divider {
    margin: 16px 0; display: flex; align-items: center;
    font-size: 12px; color: var(--muted-fg);
}
.divider::before, .divider::after { content: ""; flex: 1; border-top: 1px solid var(--border); }
.divider span { padding: 0 12px; }
.auth-input {
    width: 100%; padding: 10px 14px; margin-bottom: 8px;
    background: var(--background); border: 1px solid var(--border);
    border-radius: var(--radius); color: var(--foreground);
    font-size: 14px; outline: none;
}
.auth-input:focus { border-color: var(--primary); }
#auth-error { color: var(--destructive); font-size: 12px; min-height: 18px; margin-bottom: 4px; }

.btn-link {
    background: none; border: none; color: var(--muted-fg);
    cursor: pointer; font-size: 13px; text-decoration: underline; margin-top: 12px;
}

#city-input {
    width: 100%; padding: 10px 14px;
    background: var(--background); border: 1px solid var(--border);
    border-radius: var(--radius); color: var(--foreground);
    margin-bottom: 8px; outline: none;
}

.profile-row {
    display: flex; justify-content: space-between;
    padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px;
}
.profile-label { color: var(--muted-fg); }

.report-content {
    position: relative; z-index: 1; background: var(--card);
    border-radius: var(--radius); padding: 28px;
    max-width: 860px; width: 92%; max-height: 88vh; overflow-y: auto;
}
.report-content h2 {
    color: var(--primary); margin: 18px 0 8px;
    font-size: 16px; text-transform: uppercase;
    letter-spacing: 0.5px; font-weight: 600;
}
.report-header { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 16px; }
#report-charts { display: flex; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
.chart-box {
    flex: 1; min-width: 280px; height: 260px;
    background: var(--secondary); border-radius: var(--radius); padding: 12px;
}
.chart-box-full {
    width: 100%; height: 240px; background: var(--secondary);
    border-radius: var(--radius); padding: 12px; margin-bottom: 16px;
}
#report-text { font-size: 14px; line-height: 1.6; color: var(--foreground); }

::-webkit-scrollbar { width: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: var(--radius); }

/* \u041E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u043D\u044B\u0439 \u044F\u0440\u043B\u044B\u043A FREE - \u0447\u0435\u0442\u043A\u0438\u0439 \u0438 \u043A\u043E\u043D\u0442\u0440\u0430\u0441\u0442\u043D\u044B\u0439 */
.btn-tag {
    margin-left: 8px;
    padding: 2px 6px;
    border-radius: var(--radius);
    font-size: 9px;
    font-weight: 700;
    font-family: ui-monospace, 'Courier New', monospace;
    letter-spacing: 0.5px;
}
.tag-free {
    background: var(--foreground);
    color: var(--background);
    opacity: 0.9;
    font-weight: 800;
}
.tag-pro {
    background: var(--primary);
    color: #000;
}
#analyze-pro-btn {
    border-color: oklch(0.7 0.18 50);
    color: var(--foreground);
}
.density-card {
    background: var(--card);
}

.spinning {
    animation: spin 1s linear infinite;
}
@keyframes spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
}

/* ===== ANALYZE MODAL ===== */
#analyze-modal {
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    z-index: 10005;
    display: flex; justify-content: center; align-items: center;
}
#analyze-modal .modal-box {
    max-width: 480px;
    text-align: left;
}
.opt-section {
    background: var(--secondary);
    border-radius: var(--radius);
    padding: 12px 14px;
    margin: 12px 0;
}
.opt-section h3 {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--muted-fg);
    margin-bottom: 8px;
    font-weight: 600;
}
.opt-cat-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
}
.opt-cat-grid label {
    display: flex;
    align-items: center;
    padding: 5px 4px;
    cursor: pointer;
    font-size: 13px;
    color: var(--foreground);
    border-radius: var(--radius);
}
.opt-cat-grid input { margin-right: 8px; }

.opt-toggle {
    display: flex;
    background: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 4px;
    gap: 4px;
    margin-bottom: 4px;
}
.opt-toggle-btn {
    flex: 1;
    padding: 10px 12px;
    border: none;
    background: transparent;
    color: var(--muted-fg);
    border-radius: var(--radius);
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    text-align: left;
}
.opt-toggle-btn.active {
    background: var(--primary);
    color: var(--primary-foreground);
}
.opt-toggle-btn .opt-desc {
    display: block;
    font-size: 10px;
    font-weight: 400;
    opacity: 0.8;
    margin-top: 2px;
}

/* ===== HISTORY ===== */
.history-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 320px;
    overflow-y: auto;
    margin-top: 8px;
}
.history-item {
    background: var(--secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 10px 12px;
    display: flex;
    align-items: center;
    gap: 8px;
}
.history-item-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--foreground);
    margin-bottom: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.history-item-meta {
    font-size: 11px;
    color: var(--muted-fg);
    display: flex;
    justify-content: space-between;
}
.history-item-del {
    background: transparent;
    border: 1px solid transparent;
    color: var(--muted-fg);
    width: 24px;
    height: 24px;
    border-radius: var(--radius);
    cursor: pointer;
    font-size: 18px;
    line-height: 1;
    display: flex;
    align-items: center; justify-content: center;
    flex-shrink: 0;
    opacity: 0.5;
}
.history-empty {
    text-align: center;
    padding: 20px;
    color: var(--muted-fg);
    font-size: 13px;
}



/* ==================== MOBILE ADAPTATION ==================== */
@media (max-width: 920px) {
    body, html {
        overflow: hidden !important;
        height: 100dvh;
        width: 100vw;
    }

    #app {
        height: 100dvh;
        width: 100vw;
        flex-direction: column;
    }

    .header-nav {
        display: flex; margin-left: 8px; padding-left: 8px; gap: 0;
    }
    .nav-btn { width: 28px; height: 28px; }
    #sidebar { display: none !important; }
    #resizer { display: none !important; }

    #header {
        padding: 0 12px;
        height: 56px;
        flex-shrink: 0;
        z-index: 100;
    }


.header-badge {
    display: none !important;
}

#header {
    gap: 8px;
    padding: 0 10px;
}

.header-left {
    min-width: 0;
    flex-shrink: 0;
}

.header-title {
    font-size: 11px;
    max-width: 96px;
    white-space: normal;
    line-height: 1.1;
    letter-spacing: 0.2px;
}

.search-box {
    flex: 1;
    max-width: none;
    width: auto;
    margin: 0 8px;
    height: 36px;
    flex: 0 0 36px;
    z-index: 1200;
}

.search-box .search-icon {
    left: 11px;
    z-index: 2;
}

#search-input {
    width: 36px;
    height: 36px;
    padding: 0;
    color: transparent;
    cursor: pointer;
    border-radius: var(--radius);
}

#search-input::placeholder {
    color: transparent;
}

.search-box.search-open {
    position: fixed;
    top: 8px;
    left: 8px;
    right: 8px;
    width: auto !important;
    height: 42px;
    flex: none;
    z-index: 20000;
}

.search-box.search-open #search-input {
    width: 100%;
    height: 42px;
    padding: 0 12px 0 38px;
    color: var(--foreground);
    cursor: text;
    background: var(--popover);
}

.search-box.search-open #search-input::placeholder {
    color: var(--muted-fg);
}

.search-box.search-open #search-results {
    top: 48px;
    max-height: 60vh;
}

.header-right {
    flex: 1;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
    flex-shrink: 0;
}

#user-info {
    gap: 8px;
}

#theme-toggle,
#profile-trigger {
    width: 34px;
    height: 34px;
    flex-shrink: 0;
}

#auth-btn {
    padding: 6px 10px;
    white-space: nowrap;
}

#user-info .btn-ghost {
    padding: 5px 8px;
    font-size: 11px;
}

#workspace {
    flex: 1;
    position: relative;
}

#map-section {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1;
}

#mobile-panel-btn {
    display: none !important;
}

#mobile-handle {
    position: fixed;
    top: 50%;
    right: 0;
    transform: translateY(-50%);
    width: 30px;
    height: 84px;
    background: var(--primary);
    border-radius: var(--radius);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 999;
    cursor: pointer;
    color: var(--ink-fg);
    touch-action: none;
}

#mobile-handle:active {
    transform: translateY(-50%) scale(0.92);
}

#mobile-handle svg {
    width: 18px;
    height: 18px;
}

/* \u041E\u0441\u0442\u0430\u043B\u044C\u043D\u043E\u0439 \u043C\u043E\u0431\u0438\u043B\u044C\u043D\u044B\u0439 CSS (overlay) \u043E\u0441\u0442\u0430\u0432\u044C\u0442\u0435 \u043A\u0430\u043A \u0431\u044B\u043B \u0440\u0430\u043D\u0435\u0435 */
#mobile-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.88);
    z-index: 1100;
    display: none;
    align-items: flex-end;
}

#mobile-overlay.active {
    display: flex;
}

#mobile-content {
    width: 100%;
    max-height: 92%;
    background: var(--card);
    border-top-left-radius: 20px;
    border-top-right-radius: 20px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

#mobile-header {
    padding: 14px 20px;
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 16px;
    font-weight: 600;
    flex-shrink: 0;
}

} /* ===== \u041A\u041E\u041D\u0415\u0426 @media (max-width: 920px) ===== */


#help-btn {
    display: none;
}
@media (max-width: 920px) {
    #help-btn {
        display: flex;
        width: 34px;
        height: 34px;
        background: var(--background);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        color: var(--muted-fg);
        cursor: pointer;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }
    #help-btn svg { width: 16px; height: 16px; }
}

/* Help popup */
#help-popup {
    position: fixed; inset: 0; z-index: 10000;
    display: flex; justify-content: center; align-items: center;
}

/* \u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C/\u0441\u043A\u0440\u044B\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C */
.password-wrapper {
    position: relative;
    width: 100%;
    margin-bottom: 8px;
}
.password-wrapper .auth-input {
    margin-bottom: 0;
    padding-right: 42px;
}
.btn-toggle-pw {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    color: var(--muted-fg);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
}
.btn-toggle-pw svg {
    width: 18px;
    height: 18px;
}


/* \u041A\u043D\u043E\u043F\u043A\u0438 \u0441 \u043F\u043E\u0434\u0441\u043A\u0430\u0437\u043A\u0430\u043C\u0438 */
.btn-with-info {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    gap: 6px;
}
.btn-with-info button {
    flex: 1;
}
.info-tooltip-trigger {
    color: var(--muted-fg);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 6px;
    border-radius: var(--radius);
    position: relative;
}
.info-tooltip-trigger svg {
    width: 18px;
    height: 18px;
}
.info-tooltip-trigger::after {
    content: attr(data-tooltip);
    position: absolute;
    right: 110%;
    top: 50%;
    transform: translateY(-50%);
    width: 220px;
    padding: 8px 12px;
    background: var(--popover);
    color: var(--foreground);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    font-size: 11px;
    line-height: 1.4;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
    z-index: 10000;
    font-weight: normal;
    text-transform: none;
}


.combined-card { padding: 16px; }
.combined-grid { display: flex; align-items: stretch; gap: 16px; }
.combined-col { flex: 1; display: flex; flex-direction: column; gap: 2px; position: relative; }
.combined-divider { width: 1px; background: rgba(255,255,255,0.15); align-self: stretch; }

.btn-density-details {
    margin-top: 8px; align-self: flex-start;
    background: rgba(255,255,255,0.15);
    border: 1px solid rgba(255,255,255,0.25);
    color: var(--ink-fg); font-size: 11px; padding: 4px 10px;
    border-radius: var(--radius); cursor: pointer;
}

.density-details-popup {
    display: none; position: absolute; top: 100%; right: 0;
    margin-top: 6px; width: 240px;
    background: var(--popover); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 10px 12px;
    z-index: 500; color: var(--foreground);
}
.density-popup-title {
    font-size: 11px; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.4px; color: var(--muted-fg); margin-bottom: 8px;
}
.density-popup-row {
    display: flex; justify-content: space-between; font-size: 12px;
    padding: 5px 0; border-bottom: 1px solid var(--border);
}
.density-popup-row:last-child { border-bottom: none; }
.density-popup-value { font-weight: 600; color: var(--primary); }
.density-popup-value small { color: var(--muted-fg); font-weight: 400; }
.density-popup-empty { font-size: 12px; color: var(--muted-fg); text-align: center; padding: 8px 0; }




.combined-card {
    background: var(--ink) !important;
    border: none !important;
    color: var(--ink-fg) !important;
}
.combined-card .score-big,
.combined-card .score-sub,
.combined-card .score-label,
.combined-card .btn-density-details {
}


input {
    autocomplete: off;
    autocorrect: off;
    autocapitalize: off;
    spellcheck: false;
}

.draw-toolbar button {
    background: var(--secondary);
    color: var(--foreground);
    border: 1px solid var(--border);
}

.draw-toolbar button.btn-finish {
    background: var(--primary) !important;
    color: var(--primary-foreground) !important;
}




/* --- \u041A\u0440\u0430\u0441\u043D\u044B\u0435 \u043E\u0448\u0438\u0431\u043A\u0438 \u0432 \u0441\u0442\u0438\u043B\u0435 \u0441\u0430\u0439\u0442\u0430 --- */
#auth-error, #reset-password-error {
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  background: oklch(0.65 0.22 25 / 0.12);
  border: 1px solid oklch(0.65 0.22 25 / 0.22);
  color: oklch(0.78 0.18 25);
  padding: 10px 12px;
  border-radius: var(--radius);
  margin: 8px 0;
  min-height: auto;
  display: none;
  word-break: break-word;
}
#auth-error:not(:empty), #reset-password-error:not(:empty) {
  display: block;
}

/* \u041E\u0448\u0438\u0431\u043A\u0438 \u0432 \u0447\u0430\u0442\u0435 */
.msg-assistant.msg-error {
  border: 1px solid var(--destructive);
  background: oklch(0.65 0.22 25 / 0.1);
}

.analyze-toolbar {
    position: absolute;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1400;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
}

.analyze-toolbar .btn-primary,
.analyze-toolbar .btn-outline {
    width: auto;
    padding: 9px 14px;
    font-size: 13px;
    white-space: nowrap;
    flex-shrink: 0;
}

.analyze-toolbar .analyze-close-btn {
    padding: 9px 10px;
    min-width: 36px;
    height: 36px;
    line-height: 1;
    flex-shrink: 0;
}

@media (max-width: 920px) {
    .analyze-toolbar {
        width: calc(100% - 24px);
        max-width: 380px;
        justify-content: center;
        flex-wrap: nowrap;
    }

    .analyze-toolbar .btn-primary,
    .analyze-toolbar .btn-outline {
        flex: 1;
        justify-content: center;
    }
}







/* =========================================================================
   v2.0 \u2014 \u0410\u041A\u0422\u0423\u0410\u041B\u042C\u041D\u041E\u0421\u0422\u042C \u0414\u0410\u041D\u041D\u042B\u0425
   \u0422\u0435 \u0436\u0435 \u043F\u0435\u0440\u0435\u043C\u0435\u043D\u043D\u044B\u0435/\u0440\u0430\u0434\u0438\u0443\u0441\u044B/\u0442\u0438\u043F\u043E\u0433\u0440\u0430\u0444\u0438\u043A\u0430, \u0447\u0442\u043E \u0438 \u0443 \u043E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0445 \u043A\u0430\u0440\u0442\u043E\u0447\u0435\u043A.
   ========================================================================= */

#map-freshness {
    position: absolute; top: 16px; left: 16px; z-index: 450;
    max-width: 330px;
    background: var(--card);
    border: 1px solid var(--border); border-radius: var(--radius);
    padding: 10px 12px;
    font-size: 12px; color: var(--foreground);
}

.freshness-top { display: flex; align-items: center; gap: 8px; }
.freshness-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.freshness-dot.live { background: var(--success); }
.freshness-dot.cached { background: var(--primary); }
.freshness-dot.stale { background: var(--warning); }
.freshness-age { font-weight: 600; font-size: 12px; }
.freshness-src {
    margin-left: auto; font-size: 10px; color: var(--muted-fg);
    font-family: ui-monospace, 'Courier New', monospace; text-transform: uppercase;
    letter-spacing: 0.3px;
}
.freshness-changes {
    margin-top: 6px; font-size: 11px; color: var(--muted-fg); line-height: 1.45;
}
.freshness-warn { margin-top: 6px; font-size: 11px; color: var(--destructive); }
.freshness-refresh {
    margin-top: 8px; width: 100%;
    background: var(--primary-soft); color: var(--primary);
    border: 1px solid oklch(0.58 0.21 277 / 0.25);
    border-radius: var(--radius); padding: 5px 10px;
    font-size: 11px; font-weight: 600; cursor: pointer;
}

/* \u0411\u043B\u043E\u043A \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439 (\u0432 \u043E\u0442\u0447\u0451\u0442\u0435 \u0438 \u0432 \u0448\u0442\u043E\u0440\u043A\u0435) */
.changes-card {
    background: var(--card); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 14px 16px; margin-bottom: 16px;
}
.changes-head { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 6px; }
.changes-stat {
    font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: var(--radius);
    border: 1px solid var(--border);
}
.changes-stat.new { color: var(--success); background: oklch(0.68 0.18 145 / 0.12); border-color: oklch(0.68 0.18 145 / 0.25); }
.changes-stat.closed { color: var(--destructive); background: oklch(0.65 0.22 25 / 0.12); border-color: oklch(0.65 0.22 25 / 0.25); }
.changes-stat.vanished { color: var(--muted-fg); }
.changes-sub { font-size: 11px; color: var(--muted-fg); margin-bottom: 8px; }
.changes-list { list-style: none; display: flex; flex-direction: column; gap: 6px; }
.changes-list li { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.changes-icon { width: 16px; text-align: center; font-weight: 700; }
.changes-icon.new { color: var(--success); }
.changes-icon.closed { color: var(--destructive); }
.changes-icon.vanished { color: var(--muted-fg); }
.changes-name { flex: 1; }
.changes-tag { font-size: 10px; color: var(--muted-fg); }
.changes-empty { font-size: 12px; color: var(--muted-fg); line-height: 1.5; }
.changes-hint { margin-top: 6px; font-size: 11px; color: var(--muted-fg); opacity: 0.8; }

/* \u0410\u043B\u0435\u0440\u0442\u044B */
.alerts-grid { display: flex; flex-direction: column; gap: 8px; }
.alert-card {
    background: var(--secondary); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 10px 12px;
}
.alert-title { font-size: 12px; font-weight: 600; margin-bottom: 3px; }
.alert-detail { font-size: 11px; color: var(--muted-fg); line-height: 1.45; }
.alert-names { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 7px; }
.alert-names span {
    font-size: 10px; padding: 2px 7px; border-radius: var(--radius);
    background: var(--card); border: 1px solid var(--border); color: var(--foreground);
}
.score-alerts { display: flex; flex-direction: column; gap: 8px; }

/* \u0421\u0442\u0430\u0442\u0443\u0441\u044B \u0432 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0435 \u043C\u0435\u0442\u0440\u0438\u043A */
.score-status-card .status-row { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 6px; }
.status-chip {
    font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: var(--radius);
    border: 1px solid var(--border);
}
.status-chip.open { color: var(--success); background: oklch(0.68 0.18 145 / 0.1); }
.status-chip.temp { color: var(--warning); background: oklch(0.78 0.16 75 / 0.1); }
.status-chip.closed { color: var(--destructive); background: oklch(0.65 0.22 25 / 0.1); }

/* \u0428\u0442\u043E\u0440\u043A\u0430 (drawer) \u2014 \u0432\u0438\u0437\u0443\u0430\u043B\u044C\u043D\u043E \u0442\u043E\u0442 \u0436\u0435 \u044F\u0437\u044B\u043A, \u0447\u0442\u043E \u0443 .modal-box */
.drawer-overlay { z-index: 20000; }
.drawer {
    position: relative; z-index: 1;
    width: 440px; max-width: 92vw; height: 100%;
    margin-left: auto;
    background: var(--card); border: 1px solid var(--border);
    display: flex; flex-direction: column;
}
.drawer-head h2 { font-size: 16px; font-weight: 700; color: var(--foreground); }
.drawer-body { flex: 1; overflow-y: auto; padding: 16px 18px; display: flex; flex-direction: column; gap: 14px; }
.drawer-section-title {
    font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;
    color: var(--muted-fg);
}
.drawer-actions { display: flex; gap: 8px; }
.drawer-hint { font-size: 11px; color: var(--muted-fg); line-height: 1.5; }

.watch-list { display: flex; flex-direction: column; gap: 8px; }
.watch-item {
    background: var(--secondary); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 10px 12px;
}
.watch-city { font-size: 13px; font-weight: 600; }
.watch-meta { font-size: 11px; color: var(--muted-fg); margin-top: 2px; }
.digest-zone { border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 10px; }
.digest-row { display: flex; gap: 8px; font-size: 11px; color: var(--muted-fg); margin-top: 5px; line-height: 1.4; }
.digest-date { color: var(--primary); font-family: ui-monospace, 'Courier New', monospace; flex-shrink: 0; }

/* \u0421\u0442\u0440\u043E\u043A\u0430 \u0441 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u0430\u043C\u0438 \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u0430 \u0432\u043D\u0443\u0442\u0440\u0438 \u043F\u043B\u0430\u0448\u043A\u0438 \u0441\u0432\u0435\u0436\u0435\u0441\u0442\u0438 */
.freshness-scraper {
    margin-top: 4px; font-size: 10px; color: var(--muted-fg);
    font-family: ui-monospace, 'Courier New', monospace; letter-spacing: 0.2px;
}

/* ============================================================
   \u0412\u0438\u0437\u0443\u0430\u043B\u044C\u043D\u044B\u0439 \u0440\u0435\u0433\u043B\u0430\u043C\u0435\u043D\u0442 Atlas
   ------------------------------------------------------------
   \u041E\u0434\u0438\u043D \u0430\u043A\u0446\u0435\u043D\u0442 (\u0433\u043B\u0438\u043D\u0430), \u043F\u0440\u044F\u043C\u044B\u0435 \u0443\u0433\u043B\u044B, \u043F\u043B\u043E\u0441\u043A\u0438\u0435 \u0437\u0430\u043B\u0438\u0432\u043A\u0438, \u0431\u0435\u0437 \u0442\u0435\u043D\u0435\u0439,
   \u0431\u0435\u0437 \u043F\u043E\u0434\u0441\u0432\u0435\u0442\u043A\u0438 \u043F\u0440\u0438 \u043D\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0438, \u0431\u0435\u0437 \u0430\u043D\u0438\u043C\u0430\u0446\u0438\u0439 \u043A\u0440\u043E\u043C\u0435 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u043E\u0433\u043E
   \u0441\u043F\u0438\u043D\u043D\u0435\u0440\u0430, \u0431\u0435\u0437 \u0440\u0430\u0434\u0443\u0436\u043D\u044B\u0445 \u0441\u0442\u0430\u0442\u0443\u0441\u043E\u0432. \u0412\u0441\u0451, \u0447\u0442\u043E \u0440\u0430\u043D\u044C\u0448\u0435 \u0440\u0438\u0441\u043E\u0432\u0430\u043B\u043E\u0441\u044C
   \u0442\u0435\u043D\u044C\u044E \u0438\u043B\u0438 \u0433\u0440\u0430\u0434\u0438\u0435\u043D\u0442\u043E\u043C, \u0442\u0435\u043F\u0435\u0440\u044C \u0440\u0435\u0448\u0430\u0435\u0442\u0441\u044F \u0440\u0430\u043C\u043A\u043E\u0439 \u0438 \u043E\u0442\u0441\u0442\u0443\u043F\u043E\u043C.
   ============================================================ */

:root {
    --radius: 1px;
}

body, button, input, textarea, select {
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
}

/* \u041F\u043B\u043E\u0441\u043A\u043E: \u043D\u0438 \u0442\u0435\u043D\u0435\u0439, \u043D\u0438 \u0440\u0430\u0437\u043C\u044B\u0442\u0438\u044F, \u043D\u0438 \u043F\u0435\u0440\u0435\u0445\u043E\u0434\u043E\u0432 */
* {
    box-shadow: none !important;
    backdrop-filter: none !important;
}
*:hover {
    transition: none !important;
    animation: none !important;
}
.legend-dot, .metric-dot, .freshness-dot { border-radius: 50%; }

/* \u0422\u0451\u043C\u043D\u0430\u044F \u0442\u0435\u043C\u0430: \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u0430 \u043A\u0430\u0440\u0442\u044B \u0438\u043D\u0432\u0435\u0440\u0442\u0438\u0440\u0443\u0435\u0442\u0441\u044F, \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u043F\u043E\u0434\u043F\u0438\u0441\u0438 \u0441\u0432\u0435\u0442\u043B\u0435\u0435 */
body[data-theme="dark"] .leaflet-container,
body:not([data-theme="light"]) .leaflet-container {
    background: var(--background) !important;
}

/* \u0418\u043A\u043E\u043D\u043A\u0438: \u043A\u043E\u043D\u0442\u0443\u0440, \u0440\u0430\u0437\u043C\u0435\u0440 \u043F\u043E \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u0443 */
.ic { display: block; }
[data-icon] { display: inline-flex; align-items: center; justify-content: center; }
#help-btn [data-icon] .ic,
#theme-toggle [data-icon] .ic,
#profile-trigger [data-icon] .ic,
#auth-btn [data-icon] .ic { width: 16px; height: 16px; }
.btn-primary [data-icon] .ic,
.btn-outline [data-icon] .ic,
.btn-ghost [data-icon] .ic { width: 14px; height: 14px; }
#send-btn [data-icon] .ic { width: 14px; height: 14px; }
.search-icon [data-icon] .ic, .search-icon .ic { width: 14px; height: 14px; }
.modal-icon {
    width: 34px; height: 34px; margin: 0 auto 14px;
    border: 1px solid var(--border); color: var(--primary);
    display: flex; align-items: center; justify-content: center;
}
.modal-icon .ic { width: 18px; height: 18px; }
.btn-toggle-pw .ic { width: 15px; height: 15px; }

/* \u041A\u043D\u043E\u043F\u043A\u0438: \u0440\u043E\u0432\u043D\u044B\u0439 \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A, \u0440\u0430\u0437\u043B\u0438\u0447\u0438\u0435 \u0442\u043E\u043B\u044C\u043A\u043E \u0437\u0430\u043B\u0438\u0432\u043A\u043E\u0439 */
.btn-primary, .btn-primary-sm {
    background: var(--ink); color: var(--ink-fg);
    border: 1px solid var(--ink);
}
.btn-primary-sm { padding: 6px 14px; }
.btn-outline { border: 1px solid var(--border); }
.btn-outline, .btn-ghost, .btn-chip, .btn-link {
    background: transparent;
}
.btn-chip {
    border: 1px solid var(--border);
    background: var(--card);
}
.tag-free { background: var(--foreground); color: var(--background); }
.tag-pro { background: var(--ink); color: var(--ink-fg); }
.plan-badge {
    display: inline-block; padding: 1px 7px; font-size: 10px; font-weight: 700;
    letter-spacing: 0.6px; border: 1px solid var(--border);
    font-family: ui-monospace, 'Courier New', monospace;
}
.plan-vip { border-color: var(--primary); color: var(--primary); }
.plan-pro { background: var(--ink); color: var(--ink-fg); border-color: var(--ink); }

/* \u0421\u0435\u043B\u0435\u043A\u0442\u044B \u0438 \u043F\u043E\u043B\u044F: \u0440\u0430\u043C\u043A\u0430 \u0432\u043C\u0435\u0441\u0442\u043E \u0442\u0435\u043D\u0438, \u043D\u0438\u043A\u0430\u043A\u043E\u0433\u043E \u0441\u0432\u0435\u0447\u0435\u043D\u0438\u044F \u043F\u0440\u0438 \u0444\u043E\u043A\u0443\u0441\u0435 */
input:focus, textarea:focus, select:focus {
    outline: none;
    border-color: var(--primary);
}
::selection { background: oklch(0.62 0.098 42 / 0.35); }

/* \u041A\u0430\u0440\u0442\u043E\u0447\u043A\u0438: \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u0430\u043C\u043A\u0430 */
.score-card, .chat-section, .drawer, .watch-item, .alert-card,
.analysis-chip, .metric-row, .modal-box, .report-content {
    border: 1px solid var(--border);
    background: var(--card);
}
.score-overall {
    background: var(--ink); color: var(--ink-fg);
    border-color: var(--ink);
}

/* \u0421\u0430\u0439\u0434\u0431\u0430\u0440: \u0441\u043F\u043E\u043A\u043E\u0439\u043D\u044B\u0439 \u0444\u043E\u043D, \u043D\u0438\u043A\u0430\u043A\u043E\u0439 \u043A\u0430\u0440\u0443\u0441\u0435\u043B\u0438 \u043A\u0430\u0440\u0442\u043E\u0447\u0435\u043A */
#sidebar { gap: 12px; }

/* \u041F\u043B\u0430\u0448\u043A\u0430 \u0441\u0432\u0435\u0436\u0435\u0441\u0442\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 */
#map-freshness, .freshness {
    border: 1px solid var(--border);
    background: var(--card);
}

/* \u0418\u043D\u0434\u0438\u043A\u0430\u0442\u043E\u0440 \u043F\u0440\u043E\u0431\u043B\u0435\u043C \u0441 \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u043E\u0439 */
#map-problem {
    position: absolute; left: 16px; top: 16px; right: 16px; z-index: 500;
    display: none; padding: 10px 12px; font-size: 12px; line-height: 1.45;
    background: var(--card); color: var(--foreground);
    border: 1px solid var(--destructive);
}

/* \u0421\u0441\u044B\u043B\u043A\u0438 \u043D\u0430 \u044E\u0440\u0438\u0434\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B */
.legal-links {
    display: flex; gap: 14px; flex-wrap: wrap;
    padding: 10px 2px 2px; font-size: 11px;
    border-top: 1px solid var(--border);
}
.legal-links a { color: var(--muted-fg); text-decoration: none; }
.legal-links a:hover { color: var(--foreground); text-decoration: underline; }

/* \u0421\u0442\u0440\u0430\u043D\u0438\u0446\u044B \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u043E\u0432 (terms.html, privacy.html) */
.doc-page {
    min-height: 100vh; background: var(--background); color: var(--foreground);
    overflow-y: auto; font-size: 14px; line-height: 1.65;
}
.doc-wrap { max-width: 720px; margin: 0 auto; padding: 48px 20px 80px; }
.doc-head {
    display: flex; align-items: baseline; justify-content: space-between;
    gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 14px;
    margin-bottom: 28px;
}
.doc-head .brand { font-size: 13px; letter-spacing: 1.4px; text-transform: uppercase; font-weight: 600; }
.doc-head a { color: var(--muted-fg); font-size: 12px; text-decoration: none; }
.doc-head a:hover { color: var(--foreground); text-decoration: underline; }
.doc-wrap h1 { font-size: 26px; line-height: 1.2; margin-bottom: 6px; font-weight: 600; }
.doc-wrap h2 { font-size: 16px; margin: 26px 0 8px; font-weight: 600; }
.doc-wrap p, .doc-wrap li { color: var(--foreground); margin-bottom: 10px; }
.doc-wrap ul { padding-left: 18px; }
.doc-wrap .meta { color: var(--muted-fg); font-size: 12px; margin-bottom: 22px; }
.doc-wrap a { color: var(--primary); }
.doc-footer {
    margin-top: 36px; padding-top: 14px; border-top: 1px solid var(--border);
    display: flex; gap: 16px; font-size: 12px;
}

/* \u0412\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u0435 \u0432 \u0447\u0430\u0442\u0435: \u043A\u0442\u043E \u044D\u0442\u043E \u0438 \u043E\u0442\u043A\u0443\u0434\u0430 \u0434\u0430\u043D\u043D\u044B\u0435, \u0431\u0435\u0437 \u043A\u0430\u0440\u0442\u043E\u0447\u0435\u043A \u0438 \u0438\u043A\u043E\u043D\u043E\u043A */
.chat-intro {
    padding: 2px 2px 10px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 4px;
}
.chat-intro-mark {
    font-size: 11px; letter-spacing: 1.6px; text-transform: uppercase;
    color: var(--primary); font-weight: 700; margin-bottom: 4px;
    font-family: ui-monospace, 'Courier New', monospace;
}
.chat-intro p {
    margin: 0; font-size: 12px; line-height: 1.55; color: var(--muted-fg);
}

/* \u041B\u0435\u0433\u0435\u043D\u0434\u0430 \u043D\u0430 \u043A\u0430\u0440\u0442\u0435: \u0441\u0435\u0442\u043A\u0430 \u0438\u0437 \u0434\u0432\u0443\u0445 \u0441\u0442\u0440\u043E\u043A, \u0431\u0435\u0437 \u043F\u043E\u0434\u0441\u0432\u0435\u0442\u043A\u0438 */
#map-legend { line-height: 1.5; }
.legend-items { flex-wrap: wrap; row-gap: 4px; }

/* \u0422\u0451\u043C\u043D\u0430\u044F \u0448\u0430\u043F\u043A\u0430 \u043D\u0430\u0434 \u043A\u0430\u0440\u0442\u043E\u0439 \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u0430 \u0441\u043B\u0438\u0432\u0430\u0442\u044C\u0441\u044F \u0441 \u0442\u0430\u0439\u043B\u0430\u043C\u0438 */
#map-section { border-top: 0; }
`,
    "type": "text/css; charset=utf-8",
    "encoding": "utf8"
  },
  "favicon.png": {
    "body": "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",
    "type": "image/png",
    "encoding": "base64"
  },
  "index.html": {
    "body": `<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <title>Atlas. \u041F\u043E\u0440\u0442\u0440\u0435\u0442 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430</title>
    <link rel="icon" type="image/png" href="/static/favicon.png">
    <link rel="shortcut icon" type="image/png" href="/favicon.png">
    <link rel="stylesheet" href="/css/style.css?v=22">
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
    <link rel="stylesheet" href="https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css">
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script>
    <script src="https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js"><\/script>
    <script src="https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js"><\/script>
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"><\/script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"><\/script>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"><\/script>
    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"><\/script>
</head>
<body>
<div id="app">
    <div id="main">
        <!-- \u0412\u0435\u0440\u0445\u043D\u044F\u044F \u043F\u0430\u043D\u0435\u043B\u044C: \u043D\u0430\u0432\u0438\u0433\u0430\u0446\u0438\u044F, \u043F\u043E\u0438\u0441\u043A, \u0442\u0435\u043C\u0430, \u0432\u0445\u043E\u0434 -->
        <header id="header">
            <div class="header-left">
                <span class="brand-mark">A</span>
                <h1 class="header-title">Atlas</h1>
                <span class="header-badge">v2.0</span>
            </div>

            <nav class="header-nav" aria-label="\u0420\u0430\u0437\u0434\u0435\u043B\u044B">
                <button class="nav-btn active" title="\u041E\u0431\u0437\u043E\u0440" data-icon="compass" aria-label="\u041E\u0431\u0437\u043E\u0440"></button>
                <button class="nav-btn" title="\u041A\u0430\u0440\u0442\u0430" data-icon="grid" aria-label="\u041A\u0430\u0440\u0442\u0430"></button>
                <button class="nav-btn" title="\u041C\u0435\u0442\u0440\u0438\u043A\u0438" data-icon="chart" aria-label="\u041C\u0435\u0442\u0440\u0438\u043A\u0438"></button>
                <button class="nav-btn" title="\u0420\u0430\u0439\u043E\u043D\u044B" data-icon="layers" aria-label="\u0420\u0430\u0439\u043E\u043D\u044B"></button>
                <button class="nav-btn" id="rail-changes" title="\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C" data-icon="clock" aria-label="\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C" onclick="openChanges()"></button>
                <button class="nav-btn" id="rail-watch" title="\u041C\u043E\u0438 \u0437\u043E\u043D\u044B \u0438 \u0434\u0430\u0439\u0434\u0436\u0435\u0441\u0442" data-icon="bell" aria-label="\u041C\u043E\u0438 \u0437\u043E\u043D\u044B \u0438 \u0434\u0430\u0439\u0434\u0436\u0435\u0441\u0442" onclick="openWatchlist()"></button>
            </nav>

            <div class="header-right">
                <button id="help-btn" onclick="toggleHelp()" title="\u041A\u0430\u043A \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F" aria-label="\u041A\u0430\u043A \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F">
                    <span data-icon="help"></span>
                </button>
                <div class="search-box">
                    <span class="search-icon" data-icon="search"></span>
                    <input type="text" id="search-input" placeholder="\u041F\u043E\u0438\u0441\u043A \u043C\u0435\u0441\u0442\u0430" class="search-input" autocomplete="new-password" name="unique_search_id_8829" readonly onfocus="this.removeAttribute('readonly');">
                    <div id="search-results"></div>
                </div>
                <button id="theme-toggle" onclick="toggleTheme()" title="\u0422\u0435\u043C\u0430" aria-label="\u0422\u0435\u043C\u0430">
                    <span class="icon-dark" data-icon="moon"></span>
                    <span class="icon-light" data-icon="sun"></span>
                </button>
                <div id="user-info" style="display:none;">
                    <div id="profile-trigger" onclick="openProfile()" title="\u041F\u0440\u043E\u0444\u0438\u043B\u044C" aria-label="\u041F\u0440\u043E\u0444\u0438\u043B\u044C">
                        <span data-icon="user"></span>
                    </div>
                    <a class="btn-ghost" href="/terms.html" title="\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F">\u0423\u0441\u043B\u043E\u0432\u0438\u044F</a>
                    <button class="btn-ghost" onclick="confirmSignOut()">\u0412\u044B\u0439\u0442\u0438</button>
                </div>
                <button id="auth-btn" class="btn-primary-sm" onclick="toggleAuth()">\u0412\u043E\u0439\u0442\u0438</button>
            </div>
        </header>

        <!-- \u041A\u043E\u043D\u0442\u0435\u043D\u0442: \u043A\u0430\u0440\u0442\u0430 + \u0441\u0430\u0439\u0434\u0431\u0430\u0440 -->
        <div id="workspace">
            <!-- \u041A\u0430\u0440\u0442\u0430 -->
            <section id="map-section">
                <div id="map"></div>
                <div id="map-freshness" style="display:none;"></div>
                <div id="map-legend">
                    <p class="legend-title">\u041F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C POI</p>
                    <div class="legend-items">
                        <span><span class="legend-dot high"></span>\u0412\u044B\u0441\u043E\u043A\u0430\u044F</span>
                        <span><span class="legend-dot mid"></span>\u0421\u0440\u0435\u0434\u043D\u044F\u044F</span>
                        <span><span class="legend-dot low"></span>\u041D\u0438\u0437\u043A\u0430\u044F</span>
                    </div>
                </div>
            </section>

            <!-- Resizer -->
            <div id="resizer"><div class="resizer-handle"></div></div>

            <!-- \u041F\u0440\u0430\u0432\u0430\u044F \u043F\u0430\u043D\u0435\u043B\u044C -->
            <aside id="sidebar">
                <!-- \u041C\u0435\u0442\u0440\u0438\u043A\u0438 -->
                <div id="scores-panel" style="display:none;"></div>

                <!-- \u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F -->
                <div id="actions-panel" style="display:none;">
                    <div class="btn-with-info">
                        <button id="analyze-btn" class="btn-primary" onclick="openAnalyzeModal('free')">
                            <span data-icon="activity"></span> \u0410\u043D\u0430\u043B\u0438\u0437
                            <span class="btn-tag tag-free">FREE</span>
                        </button>
                        <div class="info-tooltip-trigger" data-tooltip="\u042D\u043A\u0441\u043F\u0440\u0435\u0441\u0441-\u0430\u043D\u0430\u043B\u0438\u0437 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430: \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0430, \u043C\u0435\u0442\u0440\u0438\u043A\u0438, \u0438\u043D\u0434\u0435\u043A\u0441 \u0438 \xAB\u0447\u0435\u0433\u043E \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442\xBB. \u0414\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043C\u0435\u0447\u0435\u043D\u044B \u0432\u043E\u0437\u0440\u0430\u0441\u0442\u043E\u043C, \u0432\u0438\u0434\u043D\u043E, \u043D\u0430\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0438\u043C \u043C\u043E\u0436\u043D\u043E \u0432\u0435\u0440\u0438\u0442\u044C.">
                            <span data-icon="help"></span>
                        </div>
                    </div>

                    <div class="btn-with-info">
                        <button id="analyze-pro-btn" class="btn-outline" onclick="openAnalyzeModal('pro')">
                            <span data-icon="plus"></span> \u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437
                            <span class="btn-tag tag-pro">PRO</span>
                        </button>
                        <div class="info-tooltip-trigger" data-tooltip="\u0416\u0438\u0432\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u043A\u0430\u0440\u0442: \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438, \u043E\u0442\u0437\u044B\u0432\u044B, \u0441\u0442\u0430\u0442\u0443\u0441\u044B \xAB\u043E\u0442\u043A\u0440\u044B\u0442\u043E/\u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430\xBB, \u0447\u0430\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B \u0438 \u0441\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u0435 \u0441 \u043F\u0440\u043E\u0448\u043B\u044B\u043C \u0441\u043B\u0435\u043F\u043A\u043E\u043C \u0440\u0430\u0439\u043E\u043D\u0430.">
                            <span data-icon="help"></span>
                        </div>
                    </div>

                    <button id="report-btn" class="btn-outline" style="display:none;" onclick="generateReport()">
                        <span data-icon="pdf" id="report-icon"></span> \u041F\u043E\u043B\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442
                    </button>
                </div>

                <!-- \u0411\u044B\u0441\u0442\u0440\u044B\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u044B -->
                <div id="quick-questions" style="display:none;">
                    <button class="btn-chip" onclick="askQuick('\u041A\u0430\u043A\u043E\u0439 \u0431\u0438\u0437\u043D\u0435\u0441 \u043E\u0442\u043A\u0440\u044B\u0442\u044C?')">\u0411\u0438\u0437\u043D\u0435\u0441?</button>
                    <button class="btn-chip" onclick="askQuick('\u0411\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E \u043B\u0438 \u0442\u0443\u0442?')">\u0411\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E?</button>
                    <button class="btn-chip" onclick="askQuick('\u041F\u043E\u0434\u0445\u043E\u0434\u0438\u0442 \u0434\u043B\u044F \u0441\u0435\u043C\u044C\u0438?')">\u0414\u043B\u044F \u0441\u0435\u043C\u044C\u0438?</button>
                    <button class="btn-chip" onclick="askQuick('\u0427\u0435\u0433\u043E \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442?')">\u0427\u0435\u0433\u043E \u043D\u0435\u0442?</button>
                    <button class="btn-chip" onclick="openChanges()">\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C?</button>
                </div>

                <!-- AI \u0427\u0430\u0442 -->
                <div id="chat-section">
                    <div class="chat-section-header">
                        <span class="spark-icon" data-icon="chart"></span>
                        <span>AI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442</span>
                        <span class="version-badge">v2.0</span>
                    </div>
                    <div id="chat-messages"></div>
                    <div class="chat-input-box">
                        <input type="text" id="chat-input" placeholder="\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043F\u0440\u043E \u0440\u0430\u0439\u043E\u043D..." class="chat-input" autocomplete="new-password" name="unique_chat_id_9921" readonly onfocus="this.removeAttribute('readonly');">
                        <button id="send-btn" onclick="sendMessage()" title="\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C">
                            <span data-icon="send"></span>
                        </button>
                    </div>
                </div>
                <div class="legal-links">
                    <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>
                    <a href="/privacy.html">\u041A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C</a>
                </div>
            </aside>
        </div>
    </div>

    <!-- City Modal -->
    <div id="city-modal">
        <div class="modal-bg"></div>
        <div class="modal-box">
            <div class="modal-icon" data-icon="compass"></div>
            <h2>Atlas Urban Analytics</h2>
            <p class="modal-sub">AI-\u0430\u043D\u0430\u043B\u0438\u0437 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u044B</p>
            <div id="city-detecting">\u041E\u043F\u0440\u0435\u0434\u0435\u043B\u044F\u0435\u043C \u0432\u0430\u0448 \u0433\u043E\u0440\u043E\u0434...</div>
            <div id="city-confirm" style="display:none;">
                <p>\u0412\u0430\u0448 \u0433\u043E\u0440\u043E\u0434: <b id="city-name-show"></b>?</p>
                <div class="modal-actions">
                    <button class="btn-primary" onclick="confirmCity()">\u0414\u0430</button>
                    <button class="btn-outline" onclick="showCityInput()">\u0414\u0440\u0443\u0433\u043E\u0439</button>
                </div>
            </div>
            <div id="city-input-block" style="display:none;">
                <input type="text" id="city-input" placeholder="\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0433\u043E\u0440\u043E\u0434...">
                <button class="btn-primary" onclick="searchAndGoCity()">\u041F\u0435\u0440\u0435\u0439\u0442\u0438</button>
            </div>
            <button class="btn-link" onclick="skipCity()">\u041F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C</button>
        </div>
    </div>

    <!-- Auth Modal -->
    <div id="auth-modal" style="display:none;">
        <div class="modal-bg"></div>
        <div class="modal-box">
            <button class="modal-close" onclick="toggleAuth()">\xD7</button>
            <h2>\u0412\u0445\u043E\u0434 \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u0443</h2>
            <button class="btn-social" onclick="loginYandexDirect()">
                <span class="social-icon" style="background:#FC3F1D">\u042F</span> \u0427\u0435\u0440\u0435\u0437 \u042F\u043D\u0434\u0435\u043A\u0441
            </button>
            <button class="btn-social" onclick="loginMailruDirect()">
                <span class="social-icon" style="background:#0077FF">M</span> \u0427\u0435\u0440\u0435\u0437 Mail.ru
            </button>
            <div class="divider"><span>\u0438\u043B\u0438 email</span></div>
            <input type="email" id="auth-email" placeholder="Email" class="auth-input">
            <div class="password-wrapper">
                <input type="password" id="auth-password" placeholder="\u041F\u0430\u0440\u043E\u043B\u044C" class="auth-input" autocomplete="new-password">
                <button type="button" class="btn-toggle-pw" onclick="togglePasswordVisibility()" title="\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C/\u0441\u043A\u0440\u044B\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C" aria-label="\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C"><span data-icon="eye"></span></button>
            </div>
            <div id="auth-error"></div>
            <div style="text-align:right;margin-top:-4px;margin-bottom:4px">
            <button class="btn-link" onclick="forgotPassword()" style="font-size:12px;text-decoration:underline;background:none;border:none;color:var(--muted-fg);cursor:pointer">\u0417\u0430\u0431\u044B\u043B\u0438 \u043F\u0430\u0440\u043E\u043B\u044C?</button>
            </div>
            <!-- \u041A\u043D\u043E\u043F\u043A\u0438 \u0432 \u043E\u0434\u043D\u0443 \u0441\u0442\u0440\u043E\u043A\u0443 -->
            <div class="modal-actions auth-buttons" style="display:flex;gap:10px;margin-top:8px;">
                <button class="btn-primary" style="flex:1" onclick="emailSignIn()">\u0412\u043E\u0439\u0442\u0438</button>
                <button class="btn-outline" style="flex:1" onclick="emailSignUp()">\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F</button>
            </div>
        </div>
    </div>

    <!-- Profile Modal -->
    <div id="profile-modal" style="display:none;">
        <div class="modal-bg"></div>
        <div class="modal-box">
            <button class="modal-close" onclick="closeProfile()">\xD7</button>
            <h2>\u041F\u0440\u043E\u0444\u0438\u043B\u044C</h2>
            <div id="profile-content"></div>
        </div>
    </div>

    <!-- Confirm Modal -->
    <div id="confirm-modal" style="display:none;">
        <div class="modal-bg"></div>
        <div class="modal-box" style="max-width:340px">
            <h2>\u0412\u044B\u0439\u0442\u0438 \u0438\u0437 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430?</h2>
            <!-- \u041E\u0442\u0441\u0442\u0443\u043F \u0441\u0432\u0435\u0440\u0445\u0443 \u0438 \u0432\u0435\u0440\u0442\u0438\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u0440\u0430\u0441\u043F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043A\u043D\u043E\u043F\u043E\u043A -->
            <div class="modal-actions" style="margin-top:24px;flex-direction:column;gap:10px">
                <button class="btn-primary" onclick="doSignOut()">\u0414\u0430, \u0432\u044B\u0439\u0442\u0438</button>
                <button class="btn-outline" onclick="closeConfirm()">\u041E\u0442\u043C\u0435\u043D\u0430</button>
            </div>
        </div>
    </div>

    <!-- Reset Password Modal -->
    <div id="reset-password-modal" style="display:none;">
        <div class="modal-bg"></div>
        <div class="modal-box">
            <h2>\u0421\u043C\u0435\u043D\u0430 \u043F\u0430\u0440\u043E\u043B\u044F</h2>
            <p>\u041F\u0440\u0438\u0434\u0443\u043C\u0430\u0439\u0442\u0435 \u043D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043B\u044F \u0432\u0445\u043E\u0434\u0430</p>
            <div class="password-wrapper">
                <input type="password" id="new-password-input" placeholder="\u041D\u043E\u0432\u044B\u0439 \u043F\u0430\u0440\u043E\u043B\u044C" class="auth-input" autocomplete="new-password">
                <button type="button" class="btn-toggle-pw" onclick="toggleNewPasswordVisibility()" title="\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C/\u0441\u043A\u0440\u044B\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C" aria-label="\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044C"><span data-icon="eye"></span></button>
            </div>
            <div class="password-wrapper">
                <input type="password" id="confirm-password-input" placeholder="\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u0430\u0440\u043E\u043B\u044C" class="auth-input" autocomplete="new-password">
            </div>
            <div id="reset-password-error" style="color:var(--destructive);font-size:12px;min-height:18px;margin-bottom:4px;"></div>
            <button class="btn-primary" onclick="submitNewPassword()">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</button>
        </div>
    </div>

    <!-- Analyze Settings Modal -->
    <div id="analyze-modal" style="display:none;">
        <div class="modal-bg" onclick="closeAnalyzeModal()"></div>
        <div class="modal-box" id="analyze-modal-content"></div>
    </div>

    <!-- Report Modal -->
    <div id="report-modal" style="display:none;">
        <div class="modal-bg"></div>
        <div class="report-content" id="report-export-area">
            <div class="report-header">
                <button class="btn-outline" onclick="closeReport()"><span data-icon="close"></span> \u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>
                <button class="btn-outline" id="pdf-btn" onclick="exportPDF()"><span data-icon="download"></span> PDF</button>
            </div>
            <div id="report-changes"></div>
            <div id="report-charts">
                <div class="chart-box"><canvas id="pieChart"></canvas></div>
                <div class="chart-box"><canvas id="radarChart"></canvas></div>
                <div class="chart-box-full"><canvas id="barChart"></canvas></div>
            </div>
            <div id="report-text"></div>
        </div>
    </div>

    <!-- Help popup -->
    <div id="help-popup" style="display:none;">
        <div class="modal-bg" onclick="toggleHelp()"></div>
        <div class="modal-box" style="max-width:380px;text-align:left;">
            <button class="modal-close" onclick="toggleHelp()">\xD7</button>
            <h2>\u041A\u0430\u043A \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F</h2>
            <p style="text-align:left;line-height:1.6;">
                \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435: \u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0438\u043B\u0438 \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C<br>
                \u0432 \u043B\u0435\u0432\u043E\u043C \u043D\u0438\u0436\u043D\u0435\u043C \u0443\u0433\u043B\u0443 \u043A\u0430\u0440\u0442\u044B. \u0417\u0430\u0442\u0435\u043C \u043D\u0430\u0436\u043C\u0438\u0442\u0435 <b>\u0410\u043D\u0430\u043B\u0438\u0437</b>.<br><br>
                \u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u0447\u043A\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043D\u0435\u0443\u0434\u0430\u0447\u043D\u0443\u044E \u0447\u0435\u0440\u0435\u0437 \u043C\u0435\u043D\u044E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.
            </p>
        </div>
    </div>

    <!-- Mobile chat handle -->
    <div id="mobile-handle" title="AI-\u0447\u0430\u0442">
        <span data-icon="help"></span>
    </div>

    <!-- Mobile chat overlay -->
    <div id="mobile-overlay">
        <div id="mobile-content">
            <div id="mobile-header">
                <span>AI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442</span>
                <div id="mobile-close" style="cursor:pointer;font-size:14px;font-weight:600;">\u041D\u0430\u0437\u0430\u0434 \u043A \u043A\u0430\u0440\u0442\u0435</div>
            </div>
            <div id="mobile-body" style="flex:1;overflow-y:auto;padding:0;display:flex;flex-direction:column;"></div>
        </div>
    </div>

</div> <!-- \u041A\u043E\u043D\u0435\u0446 #app -->

<script>
    const SUPABASE_URL = "https://epjtzfhlyyrzmcjqqlyw.supabase.co";
    const SUPABASE_KEY = "sb_publishable_yj38_Ym2C8_Sm-MN-icfSw_URGS-h-J";
<\/script>
<script src="/js/app.js?v=22"><\/script>
<script>paintSvgIcons();<\/script>
</body>
</html>
`,
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "js/app.js": {
    "body": `// app.js - \u0418\u0421\u041F\u0420\u0410\u0412\u041B\u0415\u041D\u041D\u0410\u042F \u0412\u0415\u0420\u0421\u0418\u042F

const APP_VERSION = "1.0";



// \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430: \u043F\u0440\u0438\u043D\u0443\u0434\u0438\u0442\u0435\u043B\u044C\u043D\u0430\u044F \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0441 \u043F\u043E\u0447\u0442\u0430\u043C\u0438 \u0420\u0424 (.ru, .su, .\u0440\u0444, Yandex, Mail.ru \u0438 \u0434\u0440.)
const REQUIRE_RU_EMAIL = false; // \u041F\u043E\u0441\u0442\u0430\u0432\u044C false, \u0447\u0442\u043E\u0431\u044B \u043E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435

function isRussianEmail(email) {
    if (!email || !email.includes("@")) return false;
    const domain = email.split("@")[1].toLowerCase();
    const ruTLDs = [".ru", ".su", ".\u0440\u0444"];
    const ruDomains = ["yandex.ru", "mail.ru", "bk.ru", "inbox.ru", "list.ru", "rambler.ru", "ya.ru", "vk.com"];
    return ruTLDs.some(tld => domain.endsWith(tld)) || ruDomains.includes(domain);
}



async function safeJson(response) {
    const text = await response.text();
    try {
        return JSON.parse(text);
    } catch (e) {
        console.error("Non-JSON response:", text.substring(0, 300));
        throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0436\u0435\u043D \u0438\u043B\u0438 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D, \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437");
    }
}



// ========== CITY ==========
let detectedCity = "", detectedLat = 55.7558, detectedLon = 37.6173;
let cityInitTimeout = null;

const map = L.map("map").setView([55.7558, 37.6173], 13);
const initTheme = document.body.getAttribute("data-theme") || "dark";
window.currentTileLayer = makeTileLayer(initTheme).addTo(map);
window.map = map;

/**
 * \u041F\u043E\u0434\u043B\u043E\u0436\u043A\u0430 \u043A\u0430\u0440\u0442\u044B: \u043E\u0431\u044B\u0447\u043D\u044B\u0435 \u0442\u0430\u0439\u043B\u044B OpenStreetMap, \u0431\u0435\u0437 \u043A\u043B\u044E\u0447\u0435\u0439 \u0438 \u0431\u0435\u0437 \u0441\u0442\u043E\u0440\u043E\u043D\u043D\u0438\u0445 CDN.
 * \u0422\u0451\u043C\u043D\u0430\u044F \u0442\u0435\u043C\u0430 \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u0442\u0441\u044F \u0444\u0438\u043B\u044C\u0442\u0440\u043E\u043C \u0432 CSS (\u0438\u043D\u0432\u0435\u0440\u0441\u0438\u044F \u044F\u0440\u043A\u043E\u0441\u0442\u0438), \u0430 \u043D\u0435 \u0432\u0442\u043E\u0440\u044B\u043C
 * \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u043E\u043C, \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u043A\u0430\u0440\u0442\u0430 \u043D\u0435 \u0437\u0430\u0432\u0438\u0441\u0438\u0442 \u043E\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E\u0441\u0442\u0438 CARTO/Mapbox.
 */
/* ==================== \u0418\u041A\u041E\u041D\u041A\u0418 ====================
   \u0420\u0430\u043D\u044C\u0448\u0435 \u0438\u043A\u043E\u043D\u043A\u0438 \u043F\u043E\u0434\u0442\u044F\u0433\u0438\u0432\u0430\u043B Lucide \u0441 CDN: \u043B\u0438\u0448\u043D\u044F\u044F \u0437\u0430\u0432\u0438\u0441\u0438\u043C\u043E\u0441\u0442\u044C, \u043B\u0438\u0448\u043D\u0438\u0439 \u0432\u0435\u0441 \u0438
   \u0447\u0443\u0436\u0438\u0435 \u0438\u043A\u043E\u043D\u043A\u0438. \u0417\u0434\u0435\u0441\u044C \u0441\u0432\u043E\u0439 \u043D\u0435\u0431\u043E\u043B\u044C\u0448\u043E\u0439 \u043D\u0430\u0431\u043E\u0440 \u043A\u043E\u043D\u0442\u0443\u0440\u043D\u044B\u0445 SVG. \u0420\u0430\u0437\u043C\u0435\u0442\u043A\u0430 \u0447\u0438\u0442\u0430\u0435\u0442
   data-icon="\u0438\u043C\u044F", \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u0438 \u043C\u0435\u043D\u044F\u0442\u044C \u0438\u0445 \u043C\u043E\u0436\u043D\u043E \u043F\u0440\u044F\u043C\u043E \u0432 HTML \u0431\u0435\u0437 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0438. */

const ICON_PATHS = {
    compass: 'M12 3v2M12 19v2M3 12h2M19 12h2M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4M17.7 17.7l-1.4-1.4M7.7 7.7L6.3 6.3M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    chart: 'M4 20V9M10 20V4M16 20v-7M22 20H2',
    layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
    activity: 'M2 12h4l3-8 4 16 3-8h6',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    bell: 'M6 9a6 6 0 1 1 12 0v5l2 3H4l2-3V9zM10 20a2 2 0 0 0 4 0',
    gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.1 1-1.1 1.7M12 16.5h.01',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
    close: 'M6 6l12 12M18 6L6 18',
    menu: 'M4 7h16M4 12h16M4 17h16',
    chevron: 'M8 10l4 4 4-4',
    back: 'M14 6l-6 6 6 6',
    pdf: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h5M10 17h5',
    lock: 'M6 11h12v10H6zM9 11V8a3 3 0 0 1 6 0v3',
    key: 'M14 7a4 4 0 1 0-3.5 4L4 17.5V21h3.5L14 14.5',
    eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'eye-off': 'M2 12s3.5-6 10-6c2 0 3.6.6 5 1.4M22 12s-3.5 6-10 6c-2 0-3.6-.6-5-1.4M4 4l16 16',
    refresh: 'M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5',
    download: 'M12 4v10M8 11l4 4 4-4M4 20h16',
    send: 'M4 12l16-8-6 16-3-6-7-2z',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.5 16.5L21 21',
    sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
    check: 'M4 12l5 5L20 6',
    alert: 'M12 4l9 16H3l9-16zM12 10v4M12 17h.01',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    dot: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    square: 'M4 4h16v16H4z',
    polygon: 'M12 3l8 6-3 10H7L4 9l8-6z'
};

function iconSvg(name, size) {
    const d = ICON_PATHS[name] || ICON_PATHS.dot;
    const s = size || 16;
    return '<svg class="ic" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" ' +
        'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ' +
        'aria-hidden="true"><path d="' + d + '"/></svg>';
}

/* \u0421\u0442\u0430\u0432\u0438\u0442 SVG \u0432 \u043A\u0430\u0436\u0434\u044B\u0439 [data-icon]: \u0438 \u0432 \u0441\u0442\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u043E\u0439 \u0440\u0430\u0437\u043C\u0435\u0442\u043A\u0435, \u0438 \u0432 \u0434\u0438\u043D\u0430\u043C\u0438\u0447\u0435\u0441\u043A\u043E\u0439. */
function paintSvgIcons(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-icon]').forEach(function(el) {
        const name = el.getAttribute('data-icon');
        if (!name) return;
        if (el.getAttribute('data-icon-done') === name) return;
        const label = el.getAttribute('title') || el.getAttribute('aria-label') || '';
        el.innerHTML = iconSvg(name, Number(el.getAttribute('data-icon-size') || 16));
        el.setAttribute('data-icon-done', name);
        if (!el.getAttribute('role')) el.setAttribute('role', 'img');
        if (label) el.setAttribute('aria-label', label);
    });
}

/* \u0418\u043A\u043E\u043D\u043A\u0438 \u0432 HTML \u0440\u0438\u0441\u0443\u044E\u0442\u0441\u044F \u0441\u0440\u0430\u0437\u0443 \u043F\u043E\u0441\u043B\u0435 \u0432\u0441\u0442\u0430\u0432\u043A\u0438 \u043D\u043E\u0432\u044B\u0445 \u0443\u0437\u043B\u043E\u0432. */
window.paintIconsSoon = function() { paintSvgIcons(document); };

function tileUrlFor(theme) {
    return "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
}

function makeTileLayer(theme) {
    const layer = L.tileLayer(tileUrlFor(theme), {
        attribution: "OpenStreetMap",
        maxZoom: 19,
        crossOrigin: true
    });
    let errors = 0, shown = false;
    layer.on("tileerror", function() {
        errors += 1;
        if (errors === 4 && !shown) { shown = true; showMapProblem("\u0442\u0430\u0439\u043B\u044B OpenStreetMap \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u043B\u0438\u0441\u044C"); }
    });
    return layer;
}

function showMapProblem(text) {
    let box = document.getElementById("map-problem");
    if (!box) {
        box = document.createElement("div");
        box.id = "map-problem";
        const host = document.getElementById("map-section") || document.body;
        host.appendChild(box);
    }
    box.textContent = "\u041A\u0430\u0440\u0442\u0430 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u043B\u0430\u0441\u044C: " + text + ". \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0449\u0438\u043A \u0440\u0435\u043A\u043B\u0430\u043C\u044B \u0438\u043B\u0438 \u0441\u0435\u0442\u044C; \u0430\u043D\u0430\u043B\u0438\u0437 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0438 \u0431\u0435\u0437 \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u0438.";
    box.style.display = "block";
}


window.confirmCity = function() {
    clearTimeout(cityInitTimeout);
    markCityChosen();
    localStorage.setItem("qp_city", JSON.stringify({ name: detectedCity, lat: detectedLat, lon: detectedLon }));
    map.setView([detectedLat, detectedLon], 13);
    const modal = document.getElementById("city-modal");
    if (modal) modal.style.display = "none";
    addBotMessage("\u041F\u0440\u0438\u0432\u0435\u0442! \u042F AI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\\n\\n\u0413\u043E\u0440\u043E\u0434: " + detectedCity + "\\n\\n\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0443\u044E\u0449\u0443\u044E \u0432\u0430\u0441 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u0441 \u043F\u043E\u043C\u043E\u0449\u044C\u044E:\\n\u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0438\u043B\u0438 \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0432 \u043B\u0435\u0432\u043E\u043C \u043D\u0438\u0436\u043D\u0435\u043C \u0443\u0433\u043B\u0443 \u043A\u0430\u0440\u0442\u044B\\n\u0437\u0430\u0442\u0435\u043C \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u0410\u043D\u0430\u043B\u0438\u0437\\n\\n\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u0447\u043A\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043D\u0435\u0443\u0434\u0430\u0447\u043D\u0443\u044E \u0447\u0435\u0440\u0435\u0437 \u043C\u0435\u043D\u044E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.");
};

window.skipCity = function() {
    clearTimeout(cityInitTimeout);
    markCityChosen();
    localStorage.setItem("qp_city", JSON.stringify({ name: "\u041C\u043E\u0441\u043A\u0432\u0430", lat: 55.7558, lon: 37.6173 }));
    map.setView([55.7558, 37.6173], 13);
    const modal = document.getElementById("city-modal");
    if (modal) modal.style.display = "none";
    addBotMessage("\u041F\u0440\u0438\u0432\u0435\u0442! \u042F AI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\\n\\n\u0413\u043E\u0440\u043E\u0434: \u041C\u043E\u0441\u043A\u0432\u0430\\n\\n\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0443\u044E\u0449\u0443\u044E \u0432\u0430\u0441 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u0441 \u043F\u043E\u043C\u043E\u0449\u044C\u044E:\\n\u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0438\u043B\u0438 \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0432 \u043B\u0435\u0432\u043E\u043C \u043D\u0438\u0436\u043D\u0435\u043C \u0443\u0433\u043B\u0443 \u043A\u0430\u0440\u0442\u044B\\n\u0437\u0430\u0442\u0435\u043C \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u0410\u043D\u0430\u043B\u0438\u0437\\n\\n\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u0447\u043A\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043D\u0435\u0443\u0434\u0430\u0447\u043D\u0443\u044E \u0447\u0435\u0440\u0435\u0437 \u043C\u0435\u043D\u044E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.");
};

window.searchAndGoCity = async function() {
    const q = document.getElementById("city-input").value.trim();
    if (!q) return;
    try {
        const r = await fetch("/api/search?q=" + encodeURIComponent(q));
        const d = await r.json();
        if (d.results?.length > 0) {
            detectedLat = d.results[0].lat;
            detectedLon = d.results[0].lon;
            detectedCity = d.results[0].display_name.split(",")[0];
        }
    } catch (e) {}
    window.confirmCity();
};

window.showCityInput = function() {
    clearTimeout(cityInitTimeout);
    document.getElementById("city-detecting").style.display = "none";
    document.getElementById("city-confirm").style.display = "none";
    document.getElementById("city-input-block").style.display = "block";
};

// ========== \u0422\u0415\u041C\u0410 ==========
// ========== \u0422\u0415\u041C\u0410 ==========
function toggleTheme() {
    const cur = document.body.getAttribute("data-theme") || "dark";
    const newTheme = cur === "dark" ? "light" : "dark";
    document.body.setAttribute("data-theme", newTheme);
    localStorage.setItem("qp_theme", newTheme);
    if (window.currentTileLayer) map.removeLayer(window.currentTileLayer);
    window.currentTileLayer = makeTileLayer(newTheme).addTo(map);
    paintSvgIcons();
}
const savedTheme = localStorage.getItem("qp_theme") || "dark";
document.body.setAttribute("data-theme", savedTheme);

// ========== SUPABASE ==========
const { createClient } = supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { detectSessionInUrl: true, flowType: 'pkce', persistSession: true, autoRefreshToken: true }
});
let currentUser = null;
let userStats = { requests: 0 };

async function initAuth() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (session) { currentUser = session.user; updateAuthUI(); loadUserStats(); }
        else { updateAuthUILoggedOut(); }
    } catch (e) {
        console.warn("Supabase \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D:", e);
        updateAuthUILoggedOut();
        if (!localStorage.getItem("qp_supabase_warned")) {
            setTimeout(() => addBotMessage("\u0421\u0435\u0440\u0432\u0438\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u0410\u043D\u0430\u043B\u0438\u0437 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0431\u0435\u0437 \u0432\u0445\u043E\u0434\u0430."), 1500);
            localStorage.setItem("qp_supabase_warned", "1");
        }
    }
}
supabaseClient.auth.onAuthStateChange((event, session) => {
    if (session && session.user) {
        currentUser = session.user; updateAuthUI();
        document.getElementById("auth-modal").style.display = "none";
        loadUserStats();
    } else { currentUser = null; updateAuthUILoggedOut(); }
});
initAuth();

function isUserPro() {
    return currentUser && (localStorage.getItem("is_pro_" + currentUser.id) === "1");
}

function updateAuthUI() {
    document.getElementById("auth-btn").style.display = "none";
    document.getElementById("user-info").style.display = "flex";
    updateChatInputState();
}

function updateAuthUILoggedOut() {
    document.getElementById("auth-btn").style.display = "inline-flex";
    document.getElementById("user-info").style.display = "none";
    updateChatInputState();
}

function updateChatInputState() {
    const chatInput = document.getElementById("chat-input");
    const sendBtn = document.getElementById("send-btn");
    if (!chatInput) return;

    // \u0412\u0432\u043E\u0434 \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D \u0422\u041E\u041B\u042C\u041A\u041E \u0435\u0441\u043B\u0438 \u0435\u0441\u0442\u044C \u044E\u0437\u0435\u0440 \u0418 \u043E\u043D PRO
    if (isUserPro()) {
        chatInput.disabled = false;
        chatInput.placeholder = "\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043F\u0440\u043E \u0440\u0430\u0439\u043E\u043D...";
        if (sendBtn) sendBtn.disabled = false;
    } else {
        // \u0414\u043B\u044F \u0432\u0441\u0435\u0445 \u043E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0445 (\u043D\u0435\u0430\u0432\u0442\u043E\u0440\u0438\u0437\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0438 Free) \u043F\u043E\u043B\u0435 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043E
        chatInput.disabled = true;
        chatInput.placeholder = "\u0412\u0432\u043E\u0434 \u0442\u0435\u043A\u0441\u0442\u0430 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0432 PRO. \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439\u0442\u0435 \u0431\u044B\u0441\u0442\u0440\u044B\u0435 \u043A\u043D\u043E\u043F\u043A\u0438";
        if (sendBtn) sendBtn.disabled = true;
    }
}
async function socialLogin(provider) {
    showAuthError("\u041E\u0442\u043A\u0440\u044B\u0432\u0430\u0435\u043C " + provider + "...");
    const { error } = await supabaseClient.auth.signInWithOAuth({
        provider, options: { redirectTo: window.location.origin }
    });
    if (error) showAuthError(error.message);
}

// ========== YANDEX & MAILRU ==========
const YANDEX_CLIENT_ID = "00a282071c984f6c8015bdbe0852a5b8";
const MAILRU_CLIENT_ID = "019e459104e27d97893914d68e0920e4";

function loginYandexDirect() {
    const r = window.location.origin + "/";
    window.location.href = "https://oauth.yandex.ru/authorize?response_type=token&client_id=" + YANDEX_CLIENT_ID +
        "&redirect_uri=" + encodeURIComponent(r) + "&state=yandex&force_confirm=yes";
}
function loginMailruDirect() {
    const r = window.location.origin + "/";
    window.location.href = "https://oauth.mail.ru/login?client_id=" + MAILRU_CLIENT_ID +
        "&response_type=code&scope=" + encodeURIComponent("userinfo openid email profile") +
        "&redirect_uri=" + encodeURIComponent(r) + "&state=mailru";
}

function processOAuthCallback() {
    var sp = new URLSearchParams(window.location.search);
    var hp = new URLSearchParams(window.location.hash.substring(1));

    var code = sp.get("code");
    var error = sp.get("error");

    var isRecovery =
        sp.get("reset") === "1" ||
        sp.get("reset_password") === "1" ||
        sp.get("type") === "recovery" ||
        hp.get("type") === "recovery" ||
        localStorage.getItem("qp_recovery_pending") === "1";

    if (isRecovery) {
        localStorage.removeItem("qp_recovery_pending");

        setTimeout(function() {
            var modal = document.getElementById("reset-password-modal");
            if (modal) {
                modal.style.display = "flex";
                paintSvgIcons();
                window.history.replaceState({}, document.title, window.location.pathname);
            }
        }, 200);

        return;
    }

    if (error) {
        showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430: " + error);
        window.history.replaceState({}, document.title, window.location.pathname);
        return;
    }

    if (code && sp.get("state") === "mailru") {
        saveMapPosition();
        window.history.replaceState({}, document.title, window.location.pathname);
        showAuthError("\u0412\u0445\u043E\u0434\u0438\u043C \u0447\u0435\u0440\u0435\u0437 Mail.ru...");

        fetch("/api/auth/mailru", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ access_token: "code_" + code })
        })
        .then(function(r) { return r.json(); })
        .then(function(d) {
            if (d.email && d.temp_password) {
                return supabaseClient.auth.signInWithPassword({
                    email: d.email,
                    password: d.temp_password
                });
            } else {
                showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430: " + (d.detail || "unknown"));
            }
        })
        .then(function() {
            window.location.reload();
        })
        .catch(function(e) {
            console.error(e);
            showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u0445\u043E\u0434\u0430");
        });

        return;
    }

    var at = hp.get("access_token");

    if (at && hp.get("state") === "yandex") {
        saveMapPosition();
        window.location.hash = "";
        showAuthError("\u0412\u0445\u043E\u0434\u0438\u043C \u0447\u0435\u0440\u0435\u0437 \u042F\u043D\u0434\u0435\u043A\u0441...");

        fetch("/api/auth/yandex", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ access_token: at })
        })
        .then(function(r) { return r.json(); })
        .then(function(d) {
            if (d.email && d.temp_password) {
                return supabaseClient.auth.signInWithPassword({
                    email: d.email,
                    password: d.temp_password
                });
            } else {
                showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430: " + (d.detail || "unknown"));
            }
        })
        .then(function() {
            window.location.reload();
        })
        .catch(function(e) {
            console.error(e);
            showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u0445\u043E\u0434\u0430");
        });
    }
}

function saveMapPosition() {
    try {
        if (window.map && typeof window.map.getCenter === 'function') {
            const c = window.map.getCenter();
            const z = window.map.getZoom();
            localStorage.setItem("qp_map_pos", JSON.stringify({ lat: c.lat, lon: c.lng, zoom: z }));
        }
    } catch (e) {
        console.warn("Map position not saved:", e.message);
    }
}
// OAuth callback \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0435\u043C \u041F\u041E\u0421\u041B\u0415 \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u0438 \u043A\u0430\u0440\u0442\u044B
window.addEventListener("hashchange", processOAuthCallback);

// ========== EMAIL AUTH ==========
async function emailSignIn() {
    const e = document.getElementById("auth-email").value.trim();
    const p = document.getElementById("auth-password").value;
    if (!e || !p) { showAuthError("\u0417\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u043F\u043E\u043B\u044F"); return; }

    if (REQUIRE_RU_EMAIL === true && !isRussianEmail(e)) {
        showAuthError("\u0421\u043E\u0433\u043B\u0430\u0441\u043D\u043E \u0424\u0417 \u2116405, \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F \u0432\u043E\u0437\u043C\u043E\u0436\u043D\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 \u0440\u043E\u0441\u0441\u0438\u0439\u0441\u043A\u0443\u044E \u043F\u043E\u0447\u0442\u0443 (.ru, .su, .\u0440\u0444)");
        return;
    }

    const { error } = await supabaseClient.auth.signInWithPassword({ email: e, password: p });
    if (error) showAuthError(translateError(error.message));
}

async function emailSignUp() {
    const e = document.getElementById("auth-email").value.trim();
    const p = document.getElementById("auth-password").value;
    if (!e || !p) { showAuthError("\u0417\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u043F\u043E\u043B\u044F"); return; }
    if (p.length < 6) { showAuthError("\u041C\u0438\u043D\u0438\u043C\u0443\u043C 6 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432"); return; }

    if (REQUIRE_RU_EMAIL === true && !isRussianEmail(e)) {
        showAuthError("\u0421\u043E\u0433\u043B\u0430\u0441\u043D\u043E \u0424\u0417 \u2116405, \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F \u0432\u043E\u0437\u043C\u043E\u0436\u043D\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 \u0440\u043E\u0441\u0441\u0438\u0439\u0441\u043A\u0443\u044E \u043F\u043E\u0447\u0442\u0443 (.ru, .su, .\u0440\u0444)");
        return;
    }

    const { error } = await supabaseClient.auth.signUp({ email: e, password: p });
    if (error) showAuthError(translateError(error.message));
    else showAuthError("\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u043E\u0447\u0442\u0443");
}
function translateError(m) {
    if (m.includes("rate limit")) return "\u041F\u043E\u0434\u043E\u0436\u0434\u0438\u0442\u0435 \u0447\u0430\u0441";
    if (m.includes("Invalid login")) return "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 email/\u043F\u0430\u0440\u043E\u043B\u044C";
    if (m.includes("already registered")) return "Email \u0437\u0430\u043D\u044F\u0442";
    return m;
}
function confirmSignOut() { document.getElementById("confirm-modal").style.display = "flex"; }
function closeConfirm() { document.getElementById("confirm-modal").style.display = "none"; }
async function doSignOut() { closeConfirm(); await supabaseClient.auth.signOut(); }
function showAuthError(m) { const e = document.getElementById("auth-error"); if (e) e.textContent = m; }
function toggleAuth() {
    const m = document.getElementById("auth-modal");
    m.style.display = m.style.display === "none" ? "flex" : "none";
    showAuthError("");
}

// ========== PROFILE ==========
function loadUserStats() {
    const s = localStorage.getItem("stats_" + currentUser?.id);
    if (s) userStats = JSON.parse(s);
    fetchUserPlan();
}

async function fetchUserPlan() {
    if (!currentUser) return;
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const token = session?.access_token || "";

        const r = await fetch("/api/auth/status", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                access_token: token,
                email: currentUser.email || ""
            })
        });

        const d = await r.json();

        if (d.is_vip) {
            localStorage.setItem("is_pro_" + currentUser.id, "1");
            localStorage.setItem("plan_" + currentUser.id, "vip");
        } else if (d.is_pro) {
            localStorage.setItem("is_pro_" + currentUser.id, "1");
            localStorage.setItem("plan_" + currentUser.id, "pro");
        } else {
            localStorage.removeItem("is_pro_" + currentUser.id);
            localStorage.setItem("plan_" + currentUser.id, "free");
        }

        updateChatInputState();
    } catch (e) {
        console.warn("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0443\u0441 VIP/PRO:", e);
    }
}
function saveStats() { if (currentUser) localStorage.setItem("stats_" + currentUser.id, JSON.stringify(userStats)); }
function trackRequest() { userStats.requests++; saveStats(); }
function openProfile() {
    if (!currentUser) { toggleAuth(); return; }
    const d = new Date(currentUser.created_at).toLocaleDateString("ru-RU");
    const p = currentUser.app_metadata?.provider || "email";
    const container = document.getElementById("profile-content");
    container.innerHTML = "";
    const info = document.createElement("div");
    const plan = localStorage.getItem("plan_" + currentUser.id) || "free";
    let planBadge = '<span style="color:var(--muted-fg)">Free</span>';
    if (plan === "vip") planBadge = '<span class="plan-badge plan-vip">VIP</span>';
    else if (plan === "pro") planBadge = '<span class="plan-badge plan-pro">PRO</span>';

    info.innerHTML =
        '<div class="profile-row"><span class="profile-label">\u0422\u0430\u0440\u0438\u0444</span><span>' + planBadge + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">Email</span><span>' + (currentUser.email || "\u043D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D") + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">\u0421\u043F\u043E\u0441\u043E\u0431 \u0432\u0445\u043E\u0434\u0430</span><span style="text-transform:capitalize">' + p + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F</span><span>' + d + '</span></div>' +
        '<div class="profile-row"><span class="profile-label">\u0417\u0430\u043F\u0440\u043E\u0441\u043E\u0432</span><span>' + userStats.requests + '</span></div>';
    container.appendChild(info);
    const history = JSON.parse(localStorage.getItem(getHistoryKey()) || "[]");
    const histHeader = document.createElement("div");
    histHeader.style.cssText = "margin-top:16px;display:flex;justify-content:space-between;align-items:center;margin-bottom:8px";
    histHeader.innerHTML = '<span class="profile-label" style="font-weight:600">\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432 (' + history.length + ')</span>';
    if (history.length > 0) {
        const clearBtn = document.createElement("button");
        clearBtn.className = "btn-ghost";
        clearBtn.style.cssText = "font-size:11px;padding:3px 8px";
        clearBtn.textContent = "\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0432\u0441\u0451";
        clearBtn.onclick = clearHistory;
        histHeader.appendChild(clearBtn);
    }
    container.appendChild(histHeader);
    if (history.length === 0) {
        const empty = document.createElement("div");
        empty.className = "history-empty";
        empty.textContent = "\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0445 \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432";
        container.appendChild(empty);
    } else {
        const list = document.createElement("div");
        list.className = "history-list";
        history.forEach((item, idx) => {
            const dt = new Date(item.date);
            const dtStr = dt.toLocaleDateString("ru-RU") + " " + dt.toLocaleTimeString("ru-RU", {hour:'2-digit', minute:'2-digit'});
            const modeLabel = item.mode === "free" ? "\u0431\u044B\u0441\u0442\u0440\u044B\u0439" : item.mode === "pro+ai" ? "\u043F\u0440\u0435\u043C\u0438\u0443\u043C \u0438 AI" : "\u043F\u0440\u0435\u043C\u0438\u0443\u043C";
            const shapeLabel = (item.shape && item.shape.type === "polygon") ? "\u043F\u043E\u043B\u0438\u0433\u043E\u043D" : "\u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A";
            const histItem = document.createElement("div");
            histItem.className = "history-item";
            const itemContent = document.createElement("div");
            itemContent.className = "history-item-content";
            itemContent.style.cssText = "flex:1;cursor:pointer;min-width:0";
            itemContent.innerHTML =
                '<div class="history-item-title">' + modeLabel + ', ' + shapeLabel + ', \u0438\u043D\u0434\u0435\u043A\u0441: ' + (item.score || "?") + '/100, \u043C\u0435\u0441\u0442: ' + (item.places || 0) + '</div>' +
                '<div class="history-item-meta"><span>' + dtStr + '</span><span>' + (item.mode || "free") + '</span></div>';
            itemContent.onclick = function() { loadFromHistory(idx); };
            const delBtn = document.createElement("button");
            delBtn.className = "history-item-del";
            delBtn.title = "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0437\u0430\u043F\u0438\u0441\u044C";
            delBtn.innerHTML = "\xD7";
            delBtn.onclick = function(e) { deleteHistoryItem(idx, e); };
            histItem.appendChild(itemContent);
            histItem.appendChild(delBtn);
            list.appendChild(histItem);
        });
        container.appendChild(list);
    }
    document.getElementById("profile-modal").style.display = "flex";
}
function closeProfile() { document.getElementById("profile-modal").style.display = "none"; }

// ========== \u0418\u0421\u0422\u041E\u0420\u0418\u042F \u0417\u0410\u041F\u0420\u041E\u0421\u041E\u0412 ==========
function getHistoryKey() {
    return currentUser ? "qp_history_" + currentUser.id : "qp_history_guest";
}

/* \u0413\u0435\u043E-\u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u043F\u0440\u0438 \u0432\u0445\u043E\u0434\u0435 \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u044F\u0435\u0442\u0441\u044F: \u043F\u043E\u0441\u043B\u0435 \u043F\u0435\u0440\u0432\u043E\u0433\u043E \u0432\u044B\u0431\u043E\u0440\u0430 \u0433\u043E\u0440\u043E\u0434\u0430
   \u0441\u0442\u0430\u0432\u0438\u043C \u0444\u043B\u0430\u0433, \u0447\u0442\u043E\u0431\u044B \u0432\u043E\u0437\u0432\u0440\u0430\u0442 \u0441 oauth (?code=...) \u043D\u0435 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043B \u043A\u0430\u0440\u0442\u0443. */
function markCityChosen() {
    try { localStorage.setItem("qp_city_ready", "1"); } catch (e) {}
}
function cityAlreadyChosen() {
    try { return localStorage.getItem("qp_city_ready") === "1"; } catch (e) { return false; }
}

function saveToHistory(mode, placesCount, score) {
    if (!state.bbox) return;
    const key = getHistoryKey();
    let history = [];
    try {
        history = JSON.parse(localStorage.getItem(key) || "[]");
    } catch (e) {}
    const center = state.drawnLayer ? state.drawnLayer.getBounds().getCenter() : null;
    let shapeData = null;
    if (state.drawnLayer) {
        try {
            const isRectangle = state.drawnLayer instanceof L.Rectangle;
            const latlngs = state.drawnLayer.getLatLngs();
            const points = (latlngs[0] || latlngs).map(p => ({ lat: p.lat, lng: p.lng }));
            shapeData = {
                type: isRectangle ? "rectangle" : "polygon",
                points: points
            };
        } catch (e) {
            console.warn("Cant save shape", e);
        }
    }
    history.unshift({
        bbox: state.bbox,
        center: center ? [center.lat, center.lng] : null,
        shape: shapeData,
        mode: mode,
        places: placesCount,
        score: score,
        scores: state.scores,
        organizations: state.organizations.slice(0, 100),
        scrapedData: state.scrapedData.slice(0, 100),
        orgText: state.orgText.substring(0, 5000),
        categories: state.categories,
        date: new Date().toISOString()
    });
    history = history.slice(0, 20);
    localStorage.setItem(key, JSON.stringify(history));
}

function loadFromHistory(idx) {
    const key = getHistoryKey();
    const history = JSON.parse(localStorage.getItem(key) || "[]");
    if (!history[idx]) return;
    const h = history[idx];
    state.bbox = h.bbox;
    state.scores = h.scores || {};
    state.organizations = h.organizations || [];
    state.scrapedData = h.scrapedData || [];
    state.orgText = h.orgText || "";
    state.categories = h.categories || {};
    state.reportCache = null;
    drawnItems.clearLayers();
    let shape = null;
    if (h.shape && h.shape.points && h.shape.points.length >= 2) {
        const latlngs = h.shape.points.map(p => [p.lat, p.lng]);
        const style = { color: "#b07a5a", fillOpacity: 0.15, weight: 2 };
        if (h.shape.type === "polygon") {
            shape = L.polygon(latlngs, style);
        } else {
            const bounds = L.latLngBounds(latlngs);
            shape = L.rectangle(bounds, style);
        }
    } else if (h.bbox) {
        const parts = h.bbox.split(",").map(parseFloat);
        shape = L.rectangle([[parts[0], parts[1]], [parts[2], parts[3]]], {
            color: "#b07a5a", fillOpacity: 0.15, weight: 2
        });
    }
    if (shape) {
        drawnItems.addLayer(shape);
        state.drawnLayer = shape;
        map.fitBounds(shape.getBounds());
    }
    if (state.heatLayer) { map.removeLayer(state.heatLayer); }
    if (state.markersLayer) { map.removeLayer(state.markersLayer); }
    if (state.scrapedMarkersLayer) { map.removeLayer(state.scrapedMarkersLayer); }
    if (state.organizations.length > 0) {
        state.heatLayer = L.heatLayer(
            state.organizations.filter(o => o.lat && o.lon).map(o => [o.lat, o.lon, 1]),
            { radius: 22, blur: 20, gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" } }
        ).addTo(map);
    }
    if (h.mode && h.mode.startsWith("pro")) renderApifyMarkers();
    else renderFilteredMarkers();
    showScores(state.scores);
    document.getElementById("actions-panel").style.display = "flex";
    document.getElementById("report-btn").style.display = "inline-flex";
    document.getElementById("quick-questions").style.display = "flex";
    closeProfile();
    addBotMessage("\u0417\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u043E \u0438\u0437 \u0438\u0441\u0442\u043E\u0440\u0438\u0438: " + new Date(h.date).toLocaleString("ru-RU"));
}

function clearHistory() {
    if (!confirm("\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0432\u0441\u044E \u0438\u0441\u0442\u043E\u0440\u0438\u044E?")) return;
    localStorage.removeItem(getHistoryKey());
    openProfile();
}

function deleteHistoryItem(idx, event) {
    if (event) event.stopPropagation();
    const key = getHistoryKey();
    let history = JSON.parse(localStorage.getItem(key) || "[]");
    if (!history[idx]) return;
    history.splice(idx, 1);
    localStorage.setItem(key, JSON.stringify(history));
    openProfile();
}

// ========== STATE ==========
let state = {
    bbox: null, organizations: [], scores: {}, categories: {}, orgText: "",
    // --- \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0445 (\xAB\u0437\u0430 \u0447\u0430\u0441 \u0432\u0441\u0451 \u043F\u043E\u043C\u0435\u043D\u044F\u043B\u043E\u0441\u044C\xBB) ---
    freshness: null, changes: null, alerts: [], gaps: [], brief: null, apify: null,
    areaName: "", dataSource: "", lastCategories: null,
    chatHistory: [], heatLayer: null, markersLayer: null, scrapedMarkersLayer: null,
    pieChart: null, barChart: null, radarChart: null,
    activeFilter: null, reportCache: null, chatBusy: false,
    scrapedData: [], scrapeRunId: null, scrapeEnriched: false, drawnLayer: null
};
let scrapingPollInterval = null;

// ========== RESIZER ==========
let isResizing = false;
const resizer = document.getElementById("resizer");
const sidebar = document.getElementById("sidebar");
if (resizer && sidebar) {
    resizer.addEventListener("mousedown", e => {
        isResizing = true;
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        e.preventDefault();
        resizer.classList.add("active");
    });
    document.addEventListener("mousemove", e => {
        if (!isResizing) return;
        const w = document.getElementById("app").offsetWidth;
        let nw = w - e.clientX;
        nw = Math.max(360, Math.min(760, nw));
        sidebar.style.width = nw + "px";
        if (window.map && window.map.invalidateSize) window.map.invalidateSize();
    });
    document.addEventListener("mouseup", () => {
        if (isResizing) {
            isResizing = false;
            document.body.style.cursor = "";
            document.body.style.userSelect = "";
            resizer.classList.remove("active");
            if (window.map && window.map.invalidateSize) window.map.invalidateSize();
        }
    });
}

// ========== MAP ==========

const savedPos = localStorage.getItem("qp_map_pos");
if (savedPos) {
    try {
        const p = JSON.parse(savedPos);
        map.setView([p.lat, p.lon], p.zoom);
        localStorage.removeItem("qp_map_pos");
    } catch (e) {}
}

L.drawLocal.draw.toolbar.buttons.polygon = "\u0412\u044B\u0431\u0440\u0430\u0442\u044C \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C";
L.drawLocal.draw.toolbar.buttons.rectangle = "\u0412\u044B\u0431\u0440\u0430\u0442\u044C \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C";
L.drawLocal.draw.handlers.polygon.tooltip.start = "\u041A\u043B\u0438\u043A\u0430\u0439\u0442\u0435, \u0447\u0442\u043E\u0431\u044B \u0440\u0438\u0441\u043E\u0432\u0430\u0442\u044C \u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A";
L.drawLocal.draw.handlers.polygon.tooltip.cont = "\u041A\u043B\u0438\u043A\u0430\u0439\u0442\u0435, \u0447\u0442\u043E\u0431\u044B \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C \u0440\u0438\u0441\u043E\u0432\u0430\u043D\u0438\u0435";
L.drawLocal.draw.handlers.polygon.tooltip.end = "\u041A\u043B\u0438\u043A\u043D\u0438\u0442\u0435 \u043F\u0435\u0440\u0432\u0443\u044E \u0442\u043E\u0447\u043A\u0443, \u0447\u0442\u043E\u0431\u044B \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C";
L.drawLocal.draw.handlers.rectangle.tooltip.start = "\u041A\u043B\u0438\u043A\u043D\u0438\u0442\u0435 \u0434\u0432\u0430\u0436\u0434\u044B: \u043F\u0435\u0440\u0432\u0430\u044F \u0438 \u0432\u0442\u043E\u0440\u0430\u044F \u0442\u043E\u0447\u043A\u0430";
L.drawLocal.edit.toolbar.buttons.edit = "\u0420\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043E\u0431\u043B\u0430\u0441\u0442\u044C";
L.drawLocal.edit.toolbar.buttons.editDisabled = "\u041D\u0435\u0442 \u043E\u0431\u043B\u0430\u0441\u0442\u0435\u0439 \u0434\u043B\u044F \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F";
L.drawLocal.edit.toolbar.buttons.remove = "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u043E\u0431\u043B\u0430\u0441\u0442\u044C";
L.drawLocal.edit.toolbar.buttons.removeDisabled = "\u041D\u0435\u0442 \u043E\u0431\u043B\u0430\u0441\u0442\u0435\u0439 \u0434\u043B\u044F \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u044F";
L.drawLocal.draw.toolbar.actions.title = "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0440\u0438\u0441\u043E\u0432\u0430\u043D\u0438\u0435";
L.drawLocal.draw.toolbar.actions.text = "\u041E\u0442\u043C\u0435\u043D\u0430";
L.drawLocal.draw.toolbar.finish.title = "\u0417\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u0440\u0438\u0441\u043E\u0432\u0430\u043D\u0438\u0435";
L.drawLocal.draw.toolbar.finish.text = "\u0413\u043E\u0442\u043E\u0432\u043E";
L.drawLocal.draw.toolbar.undo.title = "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u044E\u044E \u0442\u043E\u0447\u043A\u0443";
L.drawLocal.draw.toolbar.undo.text = "\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u044E\u044E \u0442\u043E\u0447\u043A\u0443";
const drawnItems = new L.FeatureGroup();
map.addLayer(drawnItems);
const drawControl = new L.Control.Draw({
    draw: {
        polyline: false, circle: false, circlemarker: false, marker: false,
        polygon: {
            shapeOptions: { color: "#b07a5a", fillOpacity: 0.15, weight: 2 },
            allowIntersection: true,
            showArea: false,
            drawError: {
                color: 'transparent',
                timeout: 1,
                message: ''
            }
        },
        rectangle: { shapeOptions: { color: "#b07a5a", fillOpacity: 0.15, weight: 2 } }
    },
    edit: { featureGroup: drawnItems }
});
map.addControl(drawControl);


// ==================== \u0414\u041E\u0420\u0410\u0411\u041E\u0422\u041A\u0410 \u0420\u0418\u0421\u041E\u0412\u0410\u041D\u0418\u042F (\u0424\u0418\u041D\u0410\u041B\u042C\u041D\u0410\u042F \u0418\u0421\u041F\u0420\u0410\u0412\u041B\u0415\u041D\u041D\u0410\u042F \u0412\u0415\u0420\u0421\u0418\u042F) ====================
const MAX_POINTS = 10;
let drawToolbar = null;
let analyzeToolbar = null;
let currentHandler = null;
let currentMode = "";
let pointCount = 0;
let uiUpdater = null;
let autoFinished = false;
let editMode = false;
let editBackupLatLngs = null;

function updatePointCount() {
    if (!currentHandler) { pointCount = 0; return; }

    if (currentMode === "polygon") {
        // \u0414\u043B\u044F \u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u0430: \u0441\u0447\u0438\u0442\u0430\u0435\u043C \u0438\u0437 _markers
        if (currentHandler._markers && Array.isArray(currentHandler._markers)) {
            pointCount = currentHandler._markers.length;
        } else if (currentHandler._markerLayer) {
            try {
                pointCount = currentHandler._markerLayer.getLayers().length;
            } catch (e) {
                pointCount = 0;
            }
        } else {
            pointCount = 0;
        }
    } else if (currentMode === "rectangle") {
        // \u0414\u043B\u044F \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u0430: \u0440\u043E\u0432\u043D\u043E 2 \u0442\u043E\u0447\u043A\u0438 \u043F\u043E\u0441\u043B\u0435 \u0432\u0442\u043E\u0440\u043E\u0433\u043E \u043A\u043B\u0438\u043A\u0430
        pointCount = (currentHandler._secondClickDone) ? 2 : (currentHandler._qpStart ? 1 : 0);
    } else {
        pointCount = 0;
    }

    if (pointCount > MAX_POINTS) pointCount = MAX_POINTS;
}

function updateToolbarUI() {
    if (currentMode === "edit") return; // \u041E\u0442\u043A\u043B\u044E\u0447\u0430\u0435\u043C \u0441\u0447\u0435\u0442\u0447\u0438\u043A \u0434\u043B\u044F \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F

    updatePointCount();

    const counter = document.getElementById("point-counter");
    if (counter) {
        const maxPts = (currentMode === "rectangle") ? 2 : MAX_POINTS;
        counter.textContent = pointCount + "/" + maxPts;
    }

    const finishBtn = document.getElementById("btn-finish");
    if (finishBtn) {
        const canFinish = pointCount >= (currentMode === "rectangle" ? 2 : 3);
        finishBtn.style.opacity = canFinish ? "1" : "0.5";
        finishBtn.style.pointerEvents = canFinish ? "auto" : "none";
        finishBtn.style.cursor = canFinish ? "pointer" : "not-allowed";
    }

    const undoBtn = document.getElementById("btn-undo");
    if (undoBtn) {
        undoBtn.style.display = (currentMode === "rectangle") ? "none" : "inline-flex";
    }

    // \u0410\u0432\u0442\u043E-\u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0438\u0435 \u043F\u043E\u043B\u0438\u0433\u043E\u043D\u0430 \u043F\u0440\u0438 \u043B\u0438\u043C\u0438\u0442\u0435
    if (currentMode === "polygon" && !autoFinished && pointCount >= MAX_POINTS) {
        if (currentHandler && typeof currentHandler.completeShape === "function") {
            autoFinished = true;
            setTimeout(function() {
                try {
                    if (currentHandler && typeof currentHandler.completeShape === "function") {
                        currentHandler.completeShape();
                    }
                } catch (e) {
                    console.warn("Auto-complete failed:", e);
                }
            }, 100);
        }
    }
}

function startUIUpdater() {
    if (uiUpdater) clearInterval(uiUpdater);
    uiUpdater = setInterval(updateToolbarUI, 100); // \u0423\u0432\u0435\u043B\u0438\u0447\u0438\u0432\u0430\u0435\u043C \u0447\u0430\u0441\u0442\u043E\u0442\u0443 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438
}

function stopUIUpdater() {
    if (uiUpdater) {
        clearInterval(uiUpdater);
        uiUpdater = null;
    }
}

function createToolbar() {
    const mapSection = document.getElementById("map-section");
    if (!mapSection) return;

    if (drawToolbar) {
        drawToolbar.remove();
        drawToolbar = null;
    }

    drawToolbar = document.createElement("div");
    drawToolbar.id = "custom-draw-toolbar";
    drawToolbar.className = "draw-toolbar";
    drawToolbar.addEventListener("click", e => e.stopPropagation());
    drawToolbar.addEventListener("mousedown", e => e.stopPropagation());

    // === \u041A\u041D\u041E\u041F\u041A\u0410 \u041E\u0422\u041C\u0415\u041D\u0410 ===
    const btnCancel = document.createElement("button");
    btnCancel.id = "btn-cancel";
    btnCancel.className = "btn-finish";
    btnCancel.style.background = "#333";
    btnCancel.style.color = "#fff";
    btnCancel.innerHTML = "\u041E\u0442\u043C\u0435\u043D\u0430";
    btnCancel.onclick = function(e) {
        e.stopPropagation();
        if (currentMode === "edit") {
            cancelEdit();
        } else {
            if (currentHandler) {
                try { currentHandler.disable(); } catch (ex) {}
            }
            killDrawing();
        }
    };
    drawToolbar.appendChild(btnCancel);

    // === \u041A\u041D\u041E\u041F\u041A\u0410 "\u0423\u0414\u0410\u041B\u0418\u0422\u042C \u0422\u041E\u0427\u041A\u0423". \u0442\u043E\u043B\u044C\u043A\u043E \u0434\u043B\u044F \u0440\u0438\u0441\u043E\u0432\u0430\u043D\u0438\u044F \u043F\u043E\u043B\u0438\u0433\u043E\u043D\u0430 ===
    if (currentMode === "polygon") {
        const btnUndo = document.createElement("button");
        btnUndo.id = "btn-undo";
        btnUndo.className = "btn-finish";
        btnUndo.style.background = "#333";
        btnUndo.style.color = "#fff";
        btnUndo.innerHTML = "\u0423\u0434\u0430\u043B\u0438\u0442\u044C";
        btnUndo.onclick = function(e) {
            e.stopPropagation();
            if (currentHandler && typeof currentHandler.deleteLastVertex === "function") {
                currentHandler.deleteLastVertex();
                updatePointCount();
                updateToolbarUI();
            }
        };
        drawToolbar.appendChild(btnUndo);
    }

    // === \u041A\u041D\u041E\u041F\u041A\u0410 "\u0413\u041E\u0422\u041E\u0412\u041E" ===
    const btnFinish = document.createElement("button");
    btnFinish.id = "btn-finish";
    btnFinish.className = "btn-finish";
    btnFinish.style.background = "var(--primary)";
    btnFinish.style.color = "#fff";

    if (currentMode === "edit") {
        btnFinish.innerHTML = "\u041F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u044C";
    } else {
        const maxPts = (currentMode === "rectangle") ? 2 : MAX_POINTS;
        btnFinish.innerHTML = "\u0413\u043E\u0442\u043E\u0432\u043E <span id='point-counter'>0/" + maxPts + "</span>";
    }

    btnFinish.onclick = function(e) {
        e.stopPropagation();
        if (currentMode === "edit") {
            acceptEdit();
            return;
        }
        updatePointCount();
        const minPts = (currentMode === "rectangle") ? 2 : 3;
        if (pointCount < minPts) return;

        if (currentMode === "rectangle" && currentHandler) {
            if (typeof currentHandler._completeFromClick === "function") {
                currentHandler._completeFromClick();
            } else {
                currentHandler.disable();
            }
        } else if (currentHandler) {
            if (typeof currentHandler.completeShape === "function") {
                currentHandler.completeShape();
            } else {
                currentHandler.disable();
            }
        }
    };
    drawToolbar.appendChild(btnFinish);

    mapSection.appendChild(drawToolbar);

    startUIUpdater();
    updateToolbarUI();
}

function killDrawing() {
    stopUIUpdater();
    if (drawToolbar) {
        drawToolbar.style.display = "none";
    }
    currentHandler = null;
    currentMode = "";
    pointCount = 0;
    autoFinished = false;
    editMode = false;
}

function showAnalyzeToolbar() {
    if (window.innerWidth > 920) return;
    console.log("showAnalyzeToolbar called, width =", window.innerWidth, "bbox =", state.bbox);

    hideAnalyzeToolbar();

    const mapSection = document.getElementById("map-section");
    if (!mapSection || !state.bbox) return;

    analyzeToolbar = document.createElement("div");
    analyzeToolbar.id = "custom-analyze-toolbar";
    analyzeToolbar.className = "analyze-toolbar";

    analyzeToolbar.innerHTML = \`
        <button class="btn-primary" onclick="openAnalyzeModal('free')">
            <span data-icon="activity"></span>
            \u0410\u043D\u0430\u043B\u0438\u0437
            <span class="btn-tag tag-free">FREE</span>
        </button>

        <button class="btn-outline" onclick="openAnalyzeModal('pro')">
            <span data-icon="chart"></span>
            \u041F\u0440\u0435\u043C\u0438\u0443\u043C
            <span class="btn-tag tag-pro">PRO</span>
        </button>

        <button class="btn-ghost analyze-close-btn" onclick="clearDrawnArea()" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C"><span data-icon="close"></span></button>
    \`;

    analyzeToolbar.addEventListener("click", function(e) { e.stopPropagation(); });
    analyzeToolbar.addEventListener("mousedown", function(e) { e.stopPropagation(); });

    mapSection.appendChild(analyzeToolbar);

    paintSvgIcons();
}

function hideAnalyzeToolbar() {
    if (analyzeToolbar) {
        analyzeToolbar.remove();
        analyzeToolbar = null;
    }
}

function clearDrawnArea() {
    drawnItems.clearLayers();
    state.bbox = null;
    state.drawnLayer = null;
    hideAnalyzeToolbar();
    document.getElementById("actions-panel").style.display = "none";
    addBotMessage("\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0443\u0434\u0430\u043B\u0435\u043D\u0430");
}
// ==================== \u041F\u0410\u0422\u0427 \u041F\u0420\u042F\u041C\u041E\u0423\u0413\u041E\u041B\u042C\u041D\u0418\u041A\u0410 (\u0418\u0421\u041F\u0420\u0410\u0412\u041B\u0415\u041D\u041D\u042B\u0419) ====================
function patchRectangleTool() {
    if (L.Draw.Rectangle.prototype._patched) return;
    L.Draw.Rectangle.prototype._patched = true;

    L.Draw.Rectangle.prototype.addHooks = function() {
        if (!this._map) return;

        this._map.dragging.disable();
        this._map.doubleClickZoom.disable();
        this._map.getContainer().style.cursor = "crosshair";

        this._qpStart = null;
        this._qpTempLayer = null;
        this._qpLast = null;
        this._secondClickDone = false;

        // \u041F\u0415\u0420\u0412\u042B\u0419 \u041A\u041B\u0418\u041A
        this._onClickFixed = function(e) {
            if (e.originalEvent && e.originalEvent.button !== 0) return;

            // \u0415\u0441\u043B\u0438 \u0443\u0436\u0435 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043E - \u0438\u0433\u043D\u043E\u0440\u0438\u0440\u0443\u0435\u043C \u043A\u043B\u0438\u043A\u0438
            if (this._secondClickDone) return;

            if (!this._qpStart) {
                // \u041F\u0435\u0440\u0432\u044B\u0439 \u043A\u043B\u0438\u043A
                this._qpStart = e.latlng;
                this._qpTempLayer = L.rectangle([e.latlng, e.latlng], this.options.shapeOptions).addTo(this._map);

                currentMode = "rectangle";
                currentHandler = this;
                pointCount = 1;
                autoFinished = false;

                createToolbar();
                updateToolbarUI();
                console.log("Rectangle: first click at", e.latlng);
                return;
            }

            // \u0412\u0422\u041E\u0420\u041E\u0419 \u041A\u041B\u0418\u041A - \u0436\u0451\u0441\u0442\u043A\u043E\u0435 \u0430\u0432\u0442\u043E\u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0438\u0435
            this._qpLast = e.latlng;
            this._secondClickDone = true;
            pointCount = 2;

            // \u0424\u0438\u043A\u0441\u0438\u0440\u0443\u0435\u043C \u0444\u0438\u043D\u0430\u043B\u044C\u043D\u044B\u0435 \u0433\u0440\u0430\u043D\u0438\u0446\u044B \u0421\u0420\u0410\u0417\u0423
            if (this._qpTempLayer) {
                this._qpTempLayer.setBounds(L.latLngBounds(this._qpStart, this._qpLast));
            }

            // \u041E\u0442\u043A\u043B\u044E\u0447\u0430\u0435\u043C mousemove, \u0447\u0442\u043E\u0431\u044B \u043D\u0435 \u0441\u044A\u0435\u0437\u0436\u0430\u043B\u043E
            if (this._onMoveFixed) {
                this._map.off("mousemove", this._onMoveFixed);
            }

            updateToolbarUI();
            console.log("Rectangle: second click at", e.latlng, "- auto completing");

            // \u041D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0430\u0435\u043C
            const self = this;
            setTimeout(function() {
                if (self._completeFromClick) {
                    self._completeFromClick();
                }
            }, 10);
        }.bind(this);

        // \u0414\u0412\u0418\u0416\u0415\u041D\u0418\u0415 \u041C\u042B\u0428\u0418 (\u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u043C \u0432\u0438\u0437\u0443\u0430\u043B, \u043D\u043E \u041D\u0415 \u0441\u0447\u0438\u0442\u0430\u0435\u043C \u043A\u0430\u043A \u0442\u043E\u0447\u043A\u0438)
        this._onMoveFixed = function(e) {
            if (this._qpStart && this._qpTempLayer) {
                this._qpTempLayer.setBounds(L.latLngBounds(this._qpStart, e.latlng));
            }
        }.bind(this);

        // \u0417\u0410\u0412\u0415\u0420\u0428\u0418\u0422\u042C \u0418\u0417 \u041A\u041B\u0418\u041A\u0410
        this._completeFromClick = function() {
            if (!this._qpTempLayer || !this._qpStart || !this._qpLast) {
                console.warn("Rectangle incomplete");
                return;
            }

            const bounds = L.latLngBounds(this._qpStart, this._qpLast);
            this._map.removeLayer(this._qpTempLayer);
            this._qpTempLayer = null;

            const finalRect = L.rectangle(bounds, this.options.shapeOptions);
            this._map.fire(L.Draw.Event.CREATED, { layer: finalRect, layerType: "rectangle" });
            this.disable();
        }.bind(this);

        this._map.on("click", this._onClickFixed);
        this._map.on("mousemove", this._onMoveFixed);
    };

    L.Draw.Rectangle.prototype.removeHooks = function() {
        if (!this._map) return;

        this._map.dragging.enable();
        this._map.doubleClickZoom.enable();
        this._map.off("click", this._onClickFixed);
        this._map.off("mousemove", this._onMoveFixed);

        if (this._qpTempLayer) {
            this._map.removeLayer(this._qpTempLayer);
        }

        this._map.getContainer().style.cursor = "";
        this._qpStart = null;
        this._qpTempLayer = null;
        this._qpLast = null;
        this._secondClickDone = false;
    };
}
patchRectangleTool();

// ==================== \u0421\u041E\u0411\u042B\u0422\u0418\u042F \u0420\u0418\u0421\u041E\u0412\u0410\u041D\u0418\u042F ====================
map.on('draw:drawstart', function(e) {
    
    console.log("DRAW:DRAWSTART", e.layerType);

    if (e.layerType !== "polygon" && e.layerType !== "rectangle") return;

    // \u0427\u0438\u0441\u0442\u0438\u043C \u0441\u0442\u0430\u0440\u044B\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u0438
    drawnItems.eachLayer(function(layer) {
        map.removeLayer(layer);
    });
    drawnItems.clearLayers();
    state.drawnLayer = null;
    state.bbox = null;
    document.getElementById("actions-panel").style.display = "none";

    autoFinished = false;
    currentMode = e.layerType;
    pointCount = 0;

    // \u041F\u043E\u043B\u0443\u0447\u0430\u0435\u043C handler \u0438\u0437 \u0441\u043E\u0431\u044B\u0442\u0438\u044F \u0438\u043B\u0438 \u0438\u0437 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u0430
    currentHandler = e.handler || null;
    if (!currentHandler) {
        try {
            const toolbar = drawControl._toolbars?.draw;
            if (toolbar && toolbar._modes) {
                const mode = toolbar._modes[e.layerType];
                currentHandler = mode?.handler || null;
            }
        } catch (err) {
            console.warn("Could not get handler:", err);
        }
    }

    createToolbar();
    updateToolbarUI();
    hideAnalyzeToolbar();
});


// ==================== \u0420\u0415\u0414\u0410\u041A\u0422\u0418\u0420\u041E\u0412\u0410\u041D\u0418\u0415 \u041E\u0411\u041B\u0410\u0421\u0422\u0418 ====================


map.on('draw:editstart', function(e) {
    editMode = true;
    currentMode = "edit";

    const layer = drawnItems.getLayers()[0];
    if (layer) {
        // \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u043C \u043E\u0440\u0438\u0433\u0438\u043D\u0430\u043B \u0414\u041E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F
        try {
            editBackupLatLngs = JSON.parse(JSON.stringify(layer.getLatLngs()));
        } catch (err) {
            editBackupLatLngs = null;
        }
        // \u0432\u0438\u0437\u0443\u0430\u043B\u044C\u043D\u043E \u043F\u043E\u043C\u0435\u0447\u0430\u0435\u043C \u0447\u0442\u043E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u0443\u0435\u0442\u0441\u044F
        layer.setStyle({ dashArray: '8,8' });
    }
    hideAnalyzeToolbar();
    createToolbar();
    updateToolbarUI();
});

function acceptEdit() {
    if (!editMode) return;

    try {
        const editHandler = drawControl._toolbars.edit._modes.edit.handler;
        if (editHandler) {
            editHandler.save();
            editHandler.disable();
        }
    } catch (err) {
        console.warn("acceptEdit save error:", err);
    }

    // \u0412\u043E\u0437\u0432\u0440\u0430\u0449\u0430\u0435\u043C \u0438\u0441\u0445\u043E\u0434\u043D\u044B\u0439 \u0441\u0442\u0438\u043B\u044C
    const layer = drawnItems.getLayers()[0];
    if (layer) {
        layer.setStyle({
            color: "#b07a5a",
            fillColor: "#b07a5a",
            fillOpacity: 0.15,
            weight: 2,
            dashArray: null
        });
        state.drawnLayer = layer;
        const b = layer.getBounds();
        state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();
    }

    document.getElementById("actions-panel").style.display = "flex";
    state.reportCache = null;

    cleanupEditMarkers();
    killDrawing();
    editMode = false;
    editBackupLatLngs = null;
    addBotMessage("\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0430");
}

function cancelEdit() {
    if (!editMode) return;

    try {
        const editHandler = drawControl._toolbars.edit._modes.edit.handler;
        if (editHandler) {
            editHandler.revertLayers();
            editHandler.disable();
        }
    } catch (err) {
        console.warn("cancelEdit revert error:", err);
    }

    const layer = drawnItems.getLayers()[0];
    if (layer && editBackupLatLngs) {
        try {
            layer.setLatLngs(editBackupLatLngs);
        } catch (err) {}
    }
    if (layer) {
        layer.setStyle({
            color: "#b07a5a",
            fillColor: "#b07a5a",
            fillOpacity: 0.15,
            weight: 2,
            dashArray: null
        });
    }

    cleanupEditMarkers();
    killDrawing();
    editMode = false;
    editBackupLatLngs = null;
    addBotMessage("\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043E\u0442\u043C\u0435\u043D\u0435\u043D\u044B");
}

function cleanupEditMarkers() {
    // \u0423\u0431\u0438\u0440\u0430\u0435\u043C \u043E\u0441\u0442\u0430\u0432\u0448\u0438\u0435\u0441\u044F handle-\u043C\u0430\u0440\u043A\u0435\u0440\u044B \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F, \u0435\u0441\u043B\u0438 \u043E\u043D\u0438 \u0437\u0430\u0432\u0438\u0441\u043B\u0438
    document.querySelectorAll('.leaflet-editing-icon').forEach(m => m.remove());
}

map.on('draw:edited', function(e) {
    console.log("DRAW:EDITED");
    const layers = e.layers ? e.layers.getLayers() : drawnItems.getLayers();
    if (layers.length === 0) return;

    const layer = layers[0];
    state.drawnLayer = layer;

    const b = layer.getBounds();
    state.bbox = \`\${b.getSouth()},\${b.getWest()},\${b.getNorth()},\${b.getEast()}\`;

    document.getElementById("actions-panel").style.display = "flex";
    state.reportCache = null;
});





// \u0421\u043E\u0431\u044B\u0442\u0438\u044F \u0434\u043B\u044F \u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u0430 (\u043F\u0440\u0438 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0438\u0438 \u0432\u0435\u0440\u0448\u0438\u043D\u044B)
map.on('draw:drawvertex', function(e) {
    console.log("DRAW:DRAWVERTEX");
    if (currentMode === "polygon") {
        updatePointCount();
        updateToolbarUI();
    }
});

map.on('draw:drawstop', function(e) {
    console.log("DRAW:DRAWSTOP");
    killDrawing();
});

map.on("draw:created", function(e) {
    drawnItems.clearLayers();
    drawnItems.addLayer(e.layer);
    state.drawnLayer = e.layer;
    var b = e.layer.getBounds();
    state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();
    state.reportCache = null;
    killDrawing();
    if (window.innerWidth <= 920) {
        showAnalyzeToolbar();
    } else {
        document.getElementById("actions-panel").style.display = "flex";
    }
});

map.on("draw:deleted", function(e) {
    console.log("DRAW:DELETED");
    drawnItems.eachLayer(function(layer) {
        map.removeLayer(layer);
    });
    drawnItems.clearLayers();
    state.bbox = null;
    state.drawnLayer = null;
    document.getElementById("actions-panel").style.display = "none";
    addBotMessage("\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0443\u0434\u0430\u043B\u0435\u043D\u0430. \u0422\u0435\u043F\u0435\u0440\u044C \u043C\u043E\u0436\u043D\u043E \u0432\u044B\u0431\u0440\u0430\u0442\u044C \u043D\u043E\u0432\u0443\u044E.");
    hideAnalyzeToolbar();
});

map.on("draw:edited", function(e) {
    console.log("DRAW:EDITED");
    const layers = e.layers && e.layers.getLayers ? e.layers.getLayers() : [];
    if (!layers.length) return;

    const layer = layers[0];
    state.drawnLayer = layer;

    const b = layer.getBounds();
    state.bbox = b.getSouth() + "," + b.getWest() + "," + b.getNorth() + "," + b.getEast();

    document.getElementById("actions-panel").style.display = "flex";
    state.reportCache = null;
});

// ========== CITY INIT ==========
function initCity() {
    const saved = localStorage.getItem("qp_city");
    if (saved) {
        const d = JSON.parse(saved);
        map.setView([d.lat, d.lon], 13);
        markCityChosen();
        document.getElementById("city-modal").style.display = "none";
        const msg = "\u041F\u0440\u0438\u0432\u0435\u0442! \u042F AI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\\n\\n\u0413\u043E\u0440\u043E\u0434: " + d.name + "\\n\\n\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0443\u044E\u0449\u0443\u044E \u0432\u0430\u0441 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u0441 \u043F\u043E\u043C\u043E\u0449\u044C\u044E:\\n\u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0438\u043B\u0438 \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0432 \u043B\u0435\u0432\u043E\u043C \u043D\u0438\u0436\u043D\u0435\u043C \u0443\u0433\u043B\u0443 \u043A\u0430\u0440\u0442\u044B\\n\u0437\u0430\u0442\u0435\u043C \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u0410\u043D\u0430\u043B\u0438\u0437\\n\\n\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u0447\u043A\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043D\u0435\u0443\u0434\u0430\u0447\u043D\u0443\u044E \u0447\u0435\u0440\u0435\u0437 \u043C\u0435\u043D\u044E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.";
        addBotMessage(msg);
        return;
    }

    if (cityAlreadyChosen()) {
        map.setView([detectedLat, detectedLon], 13);
        document.getElementById("city-modal").style.display = "none";
        addBotMessage("\u0421 \u0432\u043E\u0437\u0432\u0440\u0430\u0449\u0435\u043D\u0438\u0435\u043C. \u0413\u043E\u0440\u043E\u0434: " + detectedCity + ". \u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435 \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u0410\u043D\u0430\u043B\u0438\u0437.");
        return;
    }

    document.getElementById("city-modal").style.display = "flex";

    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                try {
                    const r = await fetch("https://nominatim.openstreetmap.org/reverse?lat=" + pos.coords.latitude + "&lon=" + pos.coords.longitude + "&format=json&accept-language=ru");
                    const d = await r.json();
                    const city = d.address?.city || d.address?.town || d.address?.village || "\u0412\u0430\u0448 \u0433\u043E\u0440\u043E\u0434";
                    showCityConfirm(city, pos.coords.latitude, pos.coords.longitude);
                } catch (e) {
                    skipToMoscow();
                }
            },
            () => {
                // \u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043E\u0442\u043A\u0430\u0437\u0430\u043B \u0432 \u0434\u043E\u0441\u0442\u0443\u043F\u0435 \u043A \u0433\u0435\u043E\u043B\u043E\u043A\u0430\u0446\u0438\u0438
                skipToMoscow();
            },
            { timeout: 7000, enableHighAccuracy: false }
        );
    } else {
        skipToMoscow();
    }
}

function skipToMoscow() {
    clearTimeout(cityInitTimeout);
    detectedCity = "\u041C\u043E\u0441\u043A\u0432\u0430";
    detectedLat = 55.7558;
    detectedLon = 37.6173;
    document.getElementById("city-detecting").style.display = "none";
    document.getElementById("city-confirm").style.display = "none";
    document.getElementById("city-input-block").style.display = "none";
    markCityChosen();
    map.setView([55.7558, 37.6173], 13);
    document.getElementById("city-modal").style.display = "none";
    addBotMessage("\u041F\u0440\u0438\u0432\u0435\u0442! \u042F AI-\u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\\n\\n\u0413\u043E\u0440\u043E\u0434: \u041C\u043E\u0441\u043A\u0432\u0430\\n\\n\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0443\u044E\u0449\u0443\u044E \u0432\u0430\u0441 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u0441 \u043F\u043E\u043C\u043E\u0449\u044C\u044E:\\n\u043C\u043D\u043E\u0433\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0438\u043B\u0438 \u043F\u0440\u044F\u043C\u043E\u0443\u0433\u043E\u043B\u044C\u043D\u0438\u043A\u043E\u043C \u0432 \u043B\u0435\u0432\u043E\u043C \u043D\u0438\u0436\u043D\u0435\u043C \u0443\u0433\u043B\u0443 \u043A\u0430\u0440\u0442\u044B\\n\u0437\u0430\u0442\u0435\u043C \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u0410\u043D\u0430\u043B\u0438\u0437\\n\\n\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u0447\u043A\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u043D\u0435\u0443\u0434\u0430\u0447\u043D\u0443\u044E \u0447\u0435\u0440\u0435\u0437 \u043C\u0435\u043D\u044E \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.");
}

function showCityConfirm(c, lat, lon) {
    detectedCity = c; detectedLat = lat; detectedLon = lon;
    document.getElementById("city-detecting").style.display = "none";
    document.getElementById("city-name-show").textContent = c;
    document.getElementById("city-confirm").style.display = "block";
}

// ========== SEARCH ==========
let searchTimeout;
document.getElementById("search-input").addEventListener("input", e => {
    clearTimeout(searchTimeout);
    const q = e.target.value.trim();
    const resultsContainer = document.getElementById("search-results");

    if (q.length < 2) {
        resultsContainer.innerHTML = "";
        return;
    }


    searchTimeout = setTimeout(async () => {
        try {
            const r = await fetch("/api/search?q=" + encodeURIComponent(q));
            if (!r.ok) return;
            const d = await r.json();

            resultsContainer.innerHTML = "";
            if (!d.results || !d.results.length) {
                resultsContainer.innerHTML = '<div class="search-item">\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E</div>';
                return;
            }

            d.results.forEach(item => {
                const div = document.createElement("div");
                div.className = "search-item";
                div.textContent = item.display_name.substring(0, 70);
                div.onclick = () => {
                    map.setView([item.lat, item.lon], 16);
                    resultsContainer.innerHTML = "";
                    document.getElementById("search-input").value = item.display_name.substring(0, 50);
                };
                resultsContainer.appendChild(div);
            });
        } catch (e) {
            console.error("\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u043E\u0438\u0441\u043A\u0430:", e);
        }
    }, 400);
});


    const searchBoxEl = document.querySelector(".search-box");
    const searchInputEl = document.getElementById("search-input");

    if (searchInputEl && searchBoxEl) {
        searchInputEl.addEventListener("focus", () => {
            if (isMobile()) {
                searchBoxEl.classList.add("search-open");
                searchInputEl.removeAttribute("readonly");
            }
        });

        document.addEventListener("click", (e) => {
            if (isMobile() && searchBoxEl.classList.contains("search-open")) {
                if (!e.target.closest(".search-box")) {
                    searchBoxEl.classList.remove("search-open");
                    document.getElementById("search-results").innerHTML = "";
                    if (!searchInputEl.value) searchInputEl.setAttribute("readonly", "readonly");
                }
            }
        });
    }





function processApifyResults(items, fromCache, freshness, changes, alerts) {
    const filtered = items.filter(o => o.lat && o.lon && isInsideDrawn(o.lat, o.lon));
    if (filtered.length === 0) {
        addBotMessage("\u0412 \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u043D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E");
        return;
    }
    state.organizations = filtered.map(x => ({
        name: x.name,
        amenity: mapApifyCategory(x.category),
        category_raw: x.category,
        rating: x.rating,
        reviews_count: x.reviews_count,
        lat: x.lat,
        lon: x.lon
    }));
    state.scrapedData = filtered;
    state.scores = calculateApifyScores(filtered);
    state.categories = countApifyCategories(filtered);
    state.orgText = filtered.slice(0, 30).map(x =>
        "- " + x.name + " [" + (x.category || "?") + "] " + (x.rating || "?")
    ).join("\\n");
    state.activeFilter = null;
    applyFreshness({ freshness: freshness || null, changes: changes || null, alerts: alerts || [], source: (freshness && freshness.source) || "apify" });
    if (state.heatLayer) map.removeLayer(state.heatLayer);
    state.heatLayer = L.heatLayer(filtered.map(o => [o.lat, o.lon, 1]), {
        radius: 22, blur: 18,
        gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" }
    }).addTo(map);
    renderApifyMarkers();
    showScores(state.scores);
    const topPlaces = filtered
        .filter(x => x.rating >= 4.5 && x.reviews_count >= 10 && x.status !== "CLOSED_PERMANENTLY")
        .sort((a, b) => (b.reviews_count || 0) - (a.reviews_count || 0))
        .slice(0, 3);
    let msg = (fromCache ? "\u0418\u0437 \u043A\u0435\u0448\u0430. " : "") + "\u0413\u043E\u0442\u043E\u0432\u043E. " + (SOURCE_LABELS[state.dataSource] || "\u043A\u0430\u0440\u0442\u044B") + "\\n\u0418\u043D\u0434\u0435\u043A\u0441: " + state.scores.overall + "/100\\n\u0417\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439: " + filtered.length;
    if (state.scores.avg_rating) msg += "\\n\u0421\u0440\u0435\u0434\u043D\u0438\u0439 \u0440\u0435\u0439\u0442\u0438\u043D\u0433: " + state.scores.avg_rating;
    if (topPlaces.length > 0) {
        msg += "\\n\\n\u0422\u043E\u043F \u043C\u0435\u0441\u0442:";
        topPlaces.forEach(p => { msg += "\\n- " + p.name + " (" + p.rating + ")"; });
    }
    addBotMessage(msg);
    document.getElementById("report-btn").style.display = "inline-flex";
    const scrapeBtn = document.getElementById("scrape-btn");
    if (scrapeBtn) scrapeBtn.style.display = "inline-flex";
    document.getElementById("quick-questions").style.display = "flex";
}

function renderApifyMarkers() {
    if (state.markersLayer) map.removeLayer(state.markersLayer);
    state.markersLayer = L.layerGroup();
    state.organizations.forEach(o => {
        if (!isInsideDrawn(o.lat, o.lon)) return;
        if (state.activeFilter && state.activeFilter !== "\u0420\u0430\u0437\u043D\u043E\u043E\u0431\u0440\u0430\u0437\u0438\u0435") {
            if (!(CAT_MAP[state.activeFilter] || []).includes(o.amenity)) return;
        }
        /* \u041E\u0434\u0438\u043D \u0442\u043E\u043D \u043D\u0430 \u0432\u0441\u0435 \u0442\u043E\u0447\u043A\u0438: \u0441\u043C\u044B\u0441\u043B \u043D\u0435\u0441\u0451\u0442 \u0437\u0430\u043B\u0438\u0432\u043A\u0430, \u0430 \u043D\u0435 \xAB\u0440\u0430\u0434\u0443\u0433\u0430 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u0432\xBB.
           \u0417\u0430\u043A\u0440\u044B\u0442\u044B\u0435 \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u0438 \u0442\u0435\u043A\u0443\u0449\u0430\u044F \u0442\u043E\u0447\u043A\u0430 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u043E\u0442\u043B\u0438\u0447\u0430\u044E\u0442\u0441\u044F \u0440\u0430\u043C\u043A\u043E\u0439. */
        let color = "#b07a5a";
        const isClosed = o.status === "CLOSED_PERMANENTLY" || o.status === "CLOSED_TEMPORARILY";
        if (isClosed) color = "#6f6a63";
        const radius = Math.min(11, 4 + Math.log10((o.reviews_count || 1) + 1) * 3);
        let tt = "<b>" + o.name + "</b>";
        if (o.rating) tt += "<br>\u0440\u0435\u0439\u0442\u0438\u043D\u0433 " + o.rating + " (" + (o.reviews_count || 0) + " \u043E\u0442\u0437.)";
        if (o.category_raw || o.category) tt += "<br><i>" + (o.category_raw || o.category) + "</i>";
        if (o.status === "CLOSED_PERMANENTLY") tt += "<br>\u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430";
        else if (o.status === "CLOSED_TEMPORARILY") tt += "<br>\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u043E";
        else if (o.open_now === true) tt += "<br>\u0441\u0435\u0439\u0447\u0430\u0441 \u043E\u0442\u043A\u0440\u044B\u0442\u043E";
        else if (o.open_now === false) tt += "<br>\u0441\u0435\u0439\u0447\u0430\u0441 \u0437\u0430\u043A\u0440\u044B\u0442\u043E";
        L.circleMarker([o.lat, o.lon], {
            radius: radius, color: "#fff", weight: 1.5,
            fillColor: color, fillOpacity: 0.85
        }).bindTooltip(tt, { direction: "top" }).addTo(state.markersLayer);
    });
    state.markersLayer.addTo(map);
}

function mapApifyCategory(yandexCat) {
    const c = (yandexCat || "").toLowerCase();
    if (c.includes("\u0440\u0435\u0441\u0442\u043E\u0440\u0430\u043D") || c.includes("\u043A\u0430\u0444\u0435") || c.includes("\u0431\u0430\u0440") || c.includes("\u043A\u043E\u0444\u0435\u0439\u043D")) return "cafe";
    if (c.includes("\u0430\u043F\u0442\u0435\u043A")) return "pharmacy";
    if (c.includes("\u043A\u043B\u0438\u043D\u0438\u043A") || c.includes("\u0431\u043E\u043B\u044C\u043D\u0438\u0446")) return "clinic";
    if (c.includes("\u0441\u0442\u043E\u043C\u0430\u0442")) return "dentist";
    if (c.includes("\u0441\u0443\u043F\u0435\u0440\u043C\u0430\u0440\u043A\u0435\u0442") || c.includes("\u043F\u0440\u043E\u0434\u0443\u043A\u0442")) return "supermarket";
    if (c.includes("\u043C\u0430\u0433\u0430\u0437") || c.includes("\u043E\u0434\u0435\u0436\u0434")) return "clothes";
    if (c.includes("\u0441\u0430\u043B\u043E\u043D") || c.includes("\u043F\u0430\u0440\u0438\u043A\u043C\u0430\u0445\u0435\u0440")) return "beauty";
    if (c.includes("\u0444\u0438\u0442\u043D\u0435\u0441") || c.includes("\u0441\u043F\u043E\u0440\u0442\u0437\u0430\u043B")) return "gym";
    if (c.includes("\u0448\u043A\u043E\u043B")) return "school";
    if (c.includes("\u0431\u0430\u043D\u043A")) return "bank";
    if (c.includes("\u0430\u0432\u0442\u043E\u0441\u0435\u0440\u0432") || c.includes("\u0430\u0432\u0442\u043E\u043C\u043E\u0439\u043A")) return "car_repair";
    if (c.includes("\u043A\u0438\u043D\u043E") || c.includes("\u0442\u0435\u0430\u0442\u0440")) return "cinema";
    if (c.includes("\u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442") || c.includes("\u043C\u0444\u0446") || c.includes("\u043F\u043E\u043B\u0438\u0446")) return "townhall";
    return "\u0434\u0440\u0443\u0433\u043E\u0435";
}

function countApifyCategories(items) {
    const result = {};
    items.forEach(x => {
        const a = mapApifyCategory(x.category);
        for (const [catName, list] of Object.entries(CAT_MAP)) {
            if (list.includes(a)) {
                result[catName] = (result[catName] || 0) + 1;
                break;
            }
        }
    });
    return result;
}

function calculateApifyScores(items) {
    // \u0417\u0430\u043A\u0440\u044B\u0442\u044B\u0435 \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430 \u043D\u0435 \u0440\u0430\u0437\u0434\u0443\u0432\u0430\u044E\u0442 \u043F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C \u0438 \u0438\u043D\u0434\u0435\u043A\u0441
    const aliveItems = items.filter(x => x.status !== "CLOSED_PERMANENTLY");
    const parts = state.bbox.split(",").map(parseFloat);
    const area = Math.max((parts[2]-parts[0])*111*(parts[3]-parts[1])*111*0.6, 0.01);
    const total = Math.max(aliveItems.length, 1);
    const cats = countApifyCategories(aliveItems);
    const ratings = items.filter(x => x.rating > 0).map(x => x.rating);
    const avgRating = ratings.length ? Math.round(ratings.reduce((a,b)=>a+b,0)/ratings.length * 10) / 10 : 0;
    const food = Math.min(100, Math.round((cats["\u0415\u0434\u0430"]||0)/total*280));
    const health = Math.min(100, Math.round((cats["\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435"]||0)/area/5*100));
    const sport = Math.min(100, Math.round((cats["\u0421\u043F\u043E\u0440\u0442"]||0)/area/3*100));
    const edu = Math.min(100, Math.round((cats["\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435"]||0)/area/2*100));
    const shop = Math.min(100, Math.round((cats["\u0428\u043E\u043F\u0438\u043D\u0433"]||0)/total*220));
    const fun = Math.min(100, Math.round((cats["\u0414\u043E\u0441\u0443\u0433"]||0)/area/3*100));
    const density = Math.min(100, Math.round(total/area/150*100));
    const div = Math.min(100, Math.round(Object.keys(cats).length/10*100));
    const ratingBonus = avgRating > 3 ? Math.round((avgRating - 3) * 5) : 0;
    const overall = Math.min(100, Math.round(density*0.15+food*0.15+health*0.15+sport*0.1+edu*0.1+shop*0.15+div*0.15+ratingBonus));
    return {
        overall, density, food, health, sport, education: edu,
        shopping: shop, entertainment: fun, diversity: div,
        area_km2: Math.round(area*1000)/1000,
        total_places: items.length,
        avg_rating: avgRating,
        poi_density: Math.round(items.length / area * 10) / 10,
        open_now: items.filter(x => x.open_now === true).length,
        closed_permanently: items.filter(x => x.status === "CLOSED_PERMANENTLY").length,
        closed_temporarily: items.filter(x => x.status === "CLOSED_TEMPORARILY").length
    };
}

// ========== FILTERS ==========
const CAT_MAP = {
    "\u0415\u0434\u0430": ["cafe", "restaurant", "fast_food", "bar", "pub", "ice_cream"],
    "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435": ["pharmacy", "clinic", "dentist", "hospital", "doctors", "veterinary", "optician"],
    "\u0428\u043E\u043F\u0438\u043D\u0433": ["clothes", "supermarket", "convenience", "electronics", "mobile_phone", "shoes", "books", "gift", "florist", "jewelry", "kiosk"],
    "\u041A\u0440\u0430\u0441\u043E\u0442\u0430": ["beauty", "hairdresser", "massage", "nail_salon"],
    "\u0421\u043F\u043E\u0440\u0442": ["gym", "fitness_centre", "sports_centre", "swimming_pool", "yoga"],
    "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435": ["school", "kindergarten", "university", "library", "language_school"],
    "\u0414\u043E\u0441\u0443\u0433": ["cinema", "theatre", "museum", "playground", "nightclub", "park"],
    "\u0410\u0432\u0442\u043E": ["car_repair", "car_wash", "fuel", "parking"],
    "\u0424\u0438\u043D\u0430\u043D\u0441\u044B": ["bank", "atm"],
    "\u0423\u0441\u043B\u0443\u0433\u0438": ["laundry", "dry_cleaning", "tailor", "post_office"]
};
/* \u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438 \u0440\u0430\u0437\u043B\u0438\u0447\u0430\u044E\u0442\u0441\u044F \u0441\u0432\u0435\u0442\u043B\u043E\u0442\u043E\u0439 \u043E\u0434\u043D\u043E\u0433\u043E \u0442\u0451\u043F\u043B\u043E\u0433\u043E \u0442\u043E\u043D\u0430, \u0430 \u043D\u0435 \u0446\u0432\u0435\u0442\u0430\u043C\u0438 \u0440\u0430\u0434\u0443\u0433\u0438.
   \u042D\u0442\u043E \u0447\u0438\u0442\u0430\u0435\u0442\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0435 \u0438 \u043D\u0435 \u0441\u043F\u043E\u0440\u0438\u0442 \u0441 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u043E\u043C. */
const CAT_TONES = {
    "\u0415\u0434\u0430": "#c08a63", "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435": "#a9795a", "\u0428\u043E\u043F\u0438\u043D\u0433": "#d3a17a",
    "\u041A\u0440\u0430\u0441\u043E\u0442\u0430": "#b98a6e", "\u0421\u043F\u043E\u0440\u0442": "#9d7156", "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435": "#c9a184",
    "\u0414\u043E\u0441\u0443\u0433": "#a67c5c", "\u0410\u0432\u0442\u043E": "#8f6a52", "\u0424\u0438\u043D\u0430\u043D\u0441\u044B": "#d0b39a",
    "\u0423\u0441\u043B\u0443\u0433\u0438": "#a89484", "\u0420\u0430\u0437\u043D\u043E\u043E\u0431\u0440\u0430\u0437\u0438\u0435": "#b07a5a"
};
const CAT_COLORS = CAT_TONES;

/* \u0413\u0440\u0430\u0444\u0438\u043A\u0438: \u0442\u0430 \u0436\u0435 \u0448\u043A\u0430\u043B\u0430, \u0447\u0442\u043E\u0431\u044B \u043E\u0442\u0447\u0451\u0442 \u043D\u0435 \u043F\u0435\u0441\u0442\u0440\u0435\u043B */
const CHART_TONES = ["#c08a63", "#a9795a", "#d3a17a", "#b98a6e", "#9d7156",
    "#c9a184", "#a67c5c", "#8f6a52", "#d0b39a", "#a89484"];

function toggleFilter(c) {
    state.activeFilter = state.activeFilter === c ? null : c;
    renderFilteredMarkers();
    showScores(state.scores);
}

function getAmenityCategoryName(amenity) {
    for (const [catName, list] of Object.entries(CAT_MAP)) {
        if (list.includes(amenity)) return catName;
    }
    return "\u0414\u0440\u0443\u0433\u043E\u0435";
}

function renderFilteredMarkers() {
    if (state.markersLayer) map.removeLayer(state.markersLayer);
    state.markersLayer = L.layerGroup();
    state.organizations.forEach(o => {
        if (!isInsideDrawn(o.lat, o.lon)) return;

        const poiCategory = getAmenityCategoryName(o.amenity);

        if (state.activeFilter && state.activeFilter !== "\u0420\u0430\u0437\u043D\u043E\u043E\u0431\u0440\u0430\u0437\u0438\u0435") {
            if (!(CAT_MAP[state.activeFilter] || []).includes(o.amenity)) return;
        }

        let name = o.name || o.amenity || "";
        if (!name || name === "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F" || name === "\u0414\u0440\u0443\u0433\u043E\u0435") {
            name = o.amenity ? o.amenity.charAt(0).toUpperCase() + o.amenity.slice(1) : "\u0422\u043E\u0447\u043A\u0430 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0430";
        }

        // \u041A\u0430\u0436\u0434\u0430\u044F \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F \u043E\u043A\u0440\u0430\u0448\u0438\u0432\u0430\u0435\u0442\u0441\u044F \u0432 \u0441\u0432\u043E\u0439 \u0446\u0432\u0435\u0442 \u0438\u0437 CAT_COLORS
        const color = CAT_COLORS[poiCategory] || "#b07a5a";

        L.circleMarker([o.lat, o.lon], {
            radius: 5,
            color: "#3a332e",
            fillColor: color,
            fillOpacity: 0.9,
            weight: 1
        }).bindTooltip("<b>" + (o.name || "\u0422\u043E\u0447\u043A\u0430 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0430") + "</b><br><span style='color:" + color + "'>\u0442\u043E\u0447\u043A\u0430</span> " + (poiCategory || "\u0414\u0440\u0443\u0433\u043E\u0435"), { direction: "top" }).addTo(state.markersLayer);
    });
    state.markersLayer.addTo(map);
}

function isInsideDrawn(lat, lon) {
    if (!state.drawnLayer) return true;
    const pt = L.latLng(lat, lon);
    if (state.drawnLayer instanceof L.Rectangle) {
        return state.drawnLayer.getBounds().contains(pt);
    }
    const raw = state.drawnLayer.getLatLngs();
    const latlngs = Array.isArray(raw[0]) ? raw[0] : raw;
    if (!latlngs || latlngs.length < 3) {
        return state.drawnLayer.getBounds().contains(pt);
    }
    let inside = false;
    for (let i = 0, j = latlngs.length - 1; i < latlngs.length; j = i++) {
        const xi = latlngs[i].lat, yi = latlngs[i].lng;
        const xj = latlngs[j].lat, yj = latlngs[j].lng;
        const intersect = ((yi > lon) !== (yj > lon)) &&
            (lat < (xj - xi) * (lon - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}

// ========== \u0410\u041A\u0422\u0423\u0410\u041B\u042C\u041D\u041E\u0421\u0422\u042C \u0414\u0410\u041D\u041D\u042B\u0425 ==========
// \u0421\u0435\u0440\u0432\u0435\u0440 \u0432\u0441\u0435\u0433\u0434\u0430 \u043E\u0442\u0434\u0430\u0451\u0442 \u0432\u043E\u0437\u0440\u0430\u0441\u0442 \u0434\u0430\u043D\u043D\u044B\u0445. \u041F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u043C \u0435\u0433\u043E \u043F\u0440\u044F\u043C\u043E, \u0431\u0435\u0437 \u0438\u043B\u043B\u044E\u0437\u0438\u0439
// \xAB\u0440\u0435\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u0432\u0440\u0435\u043C\u0435\u043D\u0438\xBB: \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0440\u0435\u0448\u0430\u0435\u0442, \u0432\u0435\u0440\u0438\u0442\u044C \u043A\u0430\u0440\u0442\u0438\u043D\u043A\u0435 \u0438\u043B\u0438 \u043E\u0431\u043D\u043E\u0432\u0438\u0442\u044C.
const SOURCE_LABELS = {
    apify: "\u0421\u043A\u0440\u0430\u043F\u0435\u0440 \u043A\u0430\u0440\u0442",
    ya: "\u042F\u043D\u0434\u0435\u043A\u0441.\u041A\u0430\u0440\u0442\u044B",
    google: "Google Places",
    google_places: "Google Places",
    osm: "OpenStreetMap"
};
const SOURCE_HINTS = {
    apify: "\u0434\u0430\u043D\u043D\u044B\u0435, \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u0432\u0438\u0434\u0438\u0442 \u0447\u0435\u043B\u043E\u0432\u0435\u043A \u0432 \u042F\u043D\u0434\u0435\u043A\u0441/Google \u043A\u0430\u0440\u0442\u0430\u0445",
    osm: "\u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0439 OSM: \u0431\u0435\u0437 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u0432 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u043E\u0432",
    google: "\u0440\u0435\u0437\u0435\u0440\u0432\u043D\u044B\u0439 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A Places API"
};

function applyFreshness(data) {
    if (!data) return;
    state.freshness = data.freshness || null;
    if ("apify" in data) state.apify = data.apify || null;
    state.changes = data.changes || null;
    state.alerts = data.alerts || [];
    state.gaps = data.gaps || [];
    state.brief = data.brief || null;
    state.dataSource = data.source || (data.freshness && data.freshness.source) || "";
    if (data.area && data.area.name) state.areaName = data.area.name;
    renderFreshnessChip();
    renderChangesBlock();
    if (Array.isArray(data.organizations) && data.organizations.length) renderAlertsInScores();
}

function renderFreshnessChip() {
    const el = document.getElementById("map-freshness");
    if (!el) return;
    const f = state.freshness;
    if (!f && !state.dataSource) { el.style.display = "none"; return; }
    const srcKey = (f && f.source) || state.dataSource;
    const src = SOURCE_LABELS[srcKey] || "\u0434\u0430\u043D\u043D\u044B\u0435";
    const hint = SOURCE_HINTS[srcKey] || "";
    const age = f ? f.age_label : "\u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445";
    const cls = f ? (f.stale ? "stale" : (f.cached ? "cached" : "live")) : "live";
    const ch = state.changes;
    let html = '<div class="freshness-top"><span class="freshness-dot ' + cls + '"></span>';
    html += '<span class="freshness-age">' + (f ? (f.cached ? "\u0421\u043B\u0435\u043F\u043E\u043A: " : "\u0414\u0430\u043D\u043D\u044B\u0435: ") + age : "\u0414\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043B\u0443\u0447\u0435\u043D\u044B") + '</span>';
    html += '<span class="freshness-src" title="' + hint + '">' + src + '</span></div>';
    if (state.apify) {
        html += '<div class="freshness-scraper">' + Math.round((state.apify.duration_ms || 0) / 1000) + ' \u0441 \xB7 ' +
            state.apify.items_raw + ' \u0441\u0442\u0440\u043E\u043A \u2192 ' + state.apify.items_used + ' \u043C\u0435\u0441\u0442' +
            (state.apify.cached ? " \xB7 \u043A\u0435\u0448" : "") + '</div>';
    }
    if (ch && ch.available) {
        html += '<div class="freshness-changes">' + ch.headline + '</div>';
    }
    const closed = state.scores && state.scores.closed_permanently;
    if (closed) html += '<div class="freshness-warn">\u0417\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430: ' + closed + '</div>';
    html += '<button class="freshness-refresh" onclick="refreshAnalysis()" title="\u0417\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u0441\u0432\u0435\u0436\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435">\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C</button>';
    el.innerHTML = html;
    el.style.display = "block";
}

function refreshAnalysis() {
    if (!state.bbox) { addBotMessage("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435"); return; }
    runFreeAnalysis(state.lastCategories || [], { refresh: true });
}

function changesTypeLabel(t) {
    if (t === "closed") return { icon: "minus", cls: "closed", text: "\u0437\u0430\u043A\u0440\u044B\u043B\u043E\u0441\u044C" };
    if (t === "new") return { icon: "plus", cls: "new", text: "\u043D\u043E\u0432\u043E\u0435 \u043C\u0435\u0441\u0442\u043E" };
    if (t === "reopened") return { icon: "refresh", cls: "new", text: "\u0441\u043D\u043E\u0432\u0430 \u043E\u0442\u043A\u0440\u044B\u043B\u043E\u0441\u044C" };
    if (t === "vanished") return { icon: "minus", cls: "vanished", text: "\u043F\u0440\u043E\u043F\u0430\u043B\u043E \u0438\u0437 \u043A\u0430\u0440\u0442" };
    return { icon: "\u2022", cls: "new", text: "" };
}

function changesHtml(changes) {
    if (!changes) return "";
    if (!changes.available) {
        return '<div class="changes-empty">' + (changes.headline || "\u041F\u0435\u0440\u0432\u044B\u0439 \u0441\u043B\u0435\u043F\u043E\u043A \u0437\u043E\u043D\u044B, \u0441\u0440\u0430\u0432\u043D\u0438\u0432\u0430\u0442\u044C \u043F\u043E\u043A\u0430 \u043D\u0435 \u0441 \u0447\u0435\u043C.") +
            '<div class="changes-hint">\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u0430\u043D\u0430\u043B\u0438\u0437 \u044D\u0442\u043E\u0439 \u0436\u0435 \u0437\u043E\u043D\u044B \u043F\u043E\u043A\u0430\u0436\u0435\u0442, \u0447\u0442\u043E \u043E\u0442\u043A\u0440\u044B\u043B\u043E\u0441\u044C \u0438 \u0437\u0430\u043A\u0440\u044B\u043B\u043E\u0441\u044C.</div></div>';
    }
    let html = '<div class="changes-head">';
    html += '<span class="changes-stat new">' + (changes.opened || 0) + ' \u043E\u0442\u043A\u0440\u044B\u043B\u043E\u0441\u044C</span>';
    html += '<span class="changes-stat closed">\u2212' + (changes.closed || 0) + ' \u0437\u0430\u043A\u0440\u044B\u043B\u043E\u0441\u044C</span>';
    if (changes.vanished) html += '<span class="changes-stat vanished">' + changes.vanished + ' \u043F\u0440\u043E\u043F\u0430\u043B\u043E</span>';
    html += '</div>';
    html += '<div class="changes-sub">\u0421\u043B\u0435\u043F\u043E\u043A \u043E\u0442 ' + (changes.baseline_age_days != null ? changes.baseline_age_days + " \u0434\u043D \u043D\u0430\u0437\u0430\u0434" : "\u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445") +
        ' \xB7 \u0431\u044B\u043B\u043E ' + (changes.total_before || 0) + ' \u043C\u0435\u0441\u0442, \u0441\u0442\u0430\u043B\u043E ' + (changes.total_after || 0) + '</div>';
    const items = (changes.items || []).slice(0, 8);
    if (items.length) {
        html += '<ul class="changes-list">';
        items.forEach(it => {
            const l = changesTypeLabel(it.type);
            html += '<li><span class="changes-icon ' + l.cls + '">' + (ICON_PATHS[l.icon] ? iconSvg(l.icon, 12) : l.icon) + '</span>' +
                '<span class="changes-name">' + (it.name || "\u0431\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F") + '</span>' +
                '<span class="changes-tag">' + l.text + '</span></li>';
        });
        html += '</ul>';
    }
    return html;
}

function renderChangesBlock() {
    const block = document.getElementById("report-changes");
    if (block) {
        const html = changesHtml(state.changes);
        block.innerHTML = html ? '<div class="changes-card">' + html + '</div>' : "";
    }
    const panel = document.getElementById("changes-modal-body");
    if (panel) panel.innerHTML = changesHtml(state.changes) || '<div class="changes-empty">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445. \u0441\u0434\u0435\u043B\u0430\u0439\u0442\u0435 \u0430\u043D\u0430\u043B\u0438\u0437 \u043E\u0431\u043B\u0430\u0441\u0442\u0438.</div>';
    if (Array.isArray(state.alerts) && state.alerts.length) {
        const alertsEl = document.getElementById("changes-modal-alerts");
        if (alertsEl) alertsEl.innerHTML = alertsHtml(state.alerts);
    }
}

function alertsHtml(alerts) {
    if (!alerts || !alerts.length) return "";
    let html = '<div class="alerts-grid">';
    alerts.forEach(a => {
        html += '<div class="alert-card alert-' + a.kind + '">';
        html += '<div class="alert-title">' + a.title + '</div>';
        html += '<div class="alert-detail">' + a.detail + '</div>';
        if (a.names && a.names.length) {
            html += '<div class="alert-names">' + a.names.map(n => '<span>' + n + '</span>').join("") + '</div>';
        }
        html += '</div>';
    });
    html += '</div>';
    return html;
}

// \u041F\u043B\u0430\u0448\u043A\u0430 \u0430\u043B\u0435\u0440\u0442\u043E\u0432 \u0432\u043D\u0443\u0442\u0440\u0438 \u043F\u0430\u043D\u0435\u043B\u0438 \u043C\u0435\u0442\u0440\u0438\u043A (\u0434\u0438\u0437\u0430\u0439\u043D \u0442\u043E\u0442 \u0436\u0435. score-card)
function renderAlertsInScores() {
    const panel = document.getElementById("scores-panel");
    if (!panel || !state.alerts || !state.alerts.length) return;
    const old = document.getElementById("score-alerts");
    if (old) old.remove();
    const div = document.createElement("div");
    div.id = "score-alerts";
    div.className = "score-card score-alerts";
    div.innerHTML = '<div class="score-label">\u0427\u0442\u043E \u0432\u0430\u0436\u043D\u043E \u0437\u043D\u0430\u0442\u044C</div>' + alertsHtml(state.alerts.slice(0, 3));
    panel.appendChild(div);
}

// ========== \u0427\u0422\u041E \u0418\u0417\u041C\u0415\u041D\u0418\u041B\u041E\u0421\u042C / \u041C\u041E\u0418 \u0417\u041E\u041D\u042B ==========
function openChanges() {
    openDrawer("changes-modal", "\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C",
        '<div id="changes-modal-body"></div>' +
        '<div class="drawer-section-title">\u041D\u0430 \u0447\u0442\u043E \u043E\u0431\u0440\u0430\u0442\u0438\u0442\u044C \u0432\u043D\u0438\u043C\u0430\u043D\u0438\u0435</div>' +
        '<div id="changes-modal-alerts"></div>' +
        '<div class="drawer-hint">\u0421\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u0435 \u0438\u0434\u0451\u0442 \u0441 \u043F\u0440\u043E\u0448\u043B\u044B\u043C \u0441\u043B\u0435\u043F\u043A\u043E\u043C \u044D\u0442\u043E\u0439 \u0436\u0435 \u0437\u043E\u043D\u044B. \u0414\u0435\u0448\u0435\u0432\u043B\u0435 \u0432\u0441\u0435\u0433\u043E. \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0434\u0430\u0439\u0434\u0436\u0435\u0441\u0442 \u043F\u043E \u0441\u0432\u043E\u0438\u043C \u0437\u043E\u043D\u0430\u043C \u0440\u0430\u0437 \u0432 \u043D\u0435\u0434\u0435\u043B\u044E.</div>');
    renderChangesBlock();
}

async function openWatchlist() {
    openDrawer("watch-modal", "\u041C\u043E\u0438 \u0437\u043E\u043D\u044B",
        '<div id="watch-body"><div class="changes-empty">\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u044E\u2026</div></div>' +
        '<div class="drawer-actions"><button class="btn-outline" onclick="loadDigest()">\u0414\u0430\u0439\u0434\u0436\u0435\u0441\u0442 \u0437\u0430 \u043D\u0435\u0434\u0435\u043B\u044E</button></div>');
    try {
        const r = await fetch("/api/watchlist");
        const d = await safeJson(r);
        const body = document.getElementById("watch-body");
        if (!body) return;
        const zones = d.zones || [];
        if (!zones.length) {
            body.innerHTML = '<div class="changes-empty">\u041F\u043E\u043A\u0430 \u043F\u0443\u0441\u0442\u043E. \u0421\u0434\u0435\u043B\u0430\u0439\u0442\u0435 \u0430\u043D\u0430\u043B\u0438\u0437 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430. \u0437\u043E\u043D\u0430 \u043F\u043E\u043F\u0430\u0434\u0451\u0442 \u0432 \u043D\u0430\u0431\u043B\u044E\u0434\u0435\u043D\u0438\u0435 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438.' +
                '<div class="changes-hint">\u0420\u0430\u0437 \u0432 \u043D\u0435\u0434\u0435\u043B\u044E \u0441\u0435\u0440\u0432\u0435\u0440 \u0441\u0430\u043C \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u0442 \u0441\u043B\u0435\u043F\u043E\u043A \u0438 \u0441\u0447\u0438\u0442\u0430\u0435\u0442, \u0447\u0442\u043E \u043E\u0442\u043A\u0440\u044B\u043B\u043E\u0441\u044C/\u0437\u0430\u043A\u0440\u044B\u043B\u043E\u0441\u044C.</div></div>';
            return;
        }
        let html = '<div class="watch-list">';
        zones.forEach(z => {
            const when = z.snapshot_as_of ? new Date(z.snapshot_as_of).toLocaleString("ru-RU") : "\u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445";
            html += '<div class="watch-item"><div class="watch-city">' + (z.city || z.key) + '</div>' +
                '<div class="watch-meta">' + (z.places || 0) + ' \u043C\u0435\u0441\u0442 \xB7 \u0441\u043B\u0435\u043F\u043E\u043A ' + when + '</div></div>';
        });
        html += '</div>';
        body.innerHTML = html;
    } catch (e) {
        const body = document.getElementById("watch-body");
        if (body) body.innerHTML = '<div class="changes-empty">\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C: ' + e.message + '</div>';
    }
}

async function loadDigest() {
    const body = document.getElementById("watch-body");
    if (body) body.innerHTML = '<div class="changes-empty">\u0421\u043E\u0431\u0438\u0440\u0430\u044E \u0434\u0430\u0439\u0434\u0436\u0435\u0441\u0442\u2026</div>';
    try {
        const r = await fetch("/api/digest?days=7");
        const d = await safeJson(r);
        if (!body) return;
        const items = d.items || [];
        if (!items.length) {
            body.innerHTML = '<div class="changes-empty">\u0417\u0430 \u043D\u0435\u0434\u0435\u043B\u044E \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439 \u043D\u0435\u0442 \u0438\u043B\u0438 \u0437\u043E\u043D\u044B \u0435\u0449\u0451 \u043D\u0435 \u043D\u0430\u0431\u043B\u044E\u0434\u0430\u043B\u0438\u0441\u044C.</div>';
            return;
        }
        let html = "";
        items.forEach(zone => {
            html += '<div class="digest-zone"><div class="watch-city">' + (zone.city || zone.key) + '</div>';
            (zone.history || []).slice(0, 4).forEach(h => {
                const dt = new Date(h.as_of).toLocaleDateString("ru-RU");
                html += '<div class="digest-row"><span class="digest-date">' + dt + '</span><span>' + (h.headline || "") + '</span></div>';
            });
            html += '</div>';
        });
        body.innerHTML = html;
    } catch (e) {
        if (body) body.innerHTML = '<div class="changes-empty">\u041E\u0448\u0438\u0431\u043A\u0430: ' + e.message + '</div>';
    }
}

// \u0423\u043D\u0438\u0432\u0435\u0440\u0441\u0430\u043B\u044C\u043D\u0430\u044F \u0448\u0442\u043E\u0440\u043A\u0430 \u0432 \u0441\u0442\u0438\u043B\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0445 \u043C\u043E\u0434\u0430\u043B\u043E\u043A
function openDrawer(id, title, bodyHtml) {
    let el = document.getElementById(id);
    if (!el) {
        el = document.createElement("div");
        el.id = id;
        el.className = "modal-overlay drawer-overlay";
        el.innerHTML = '<div class="modal-bg" onclick="closeDrawer(\\'' + id + '\\')"></div>' +
            '<div class="drawer"><div class="drawer-head"><h2>' + title + '</h2>' +
            '<button class="modal-close" onclick="closeDrawer(\\'' + id + '\\')">\xD7</button></div>' +
            '<div class="drawer-body"></div></div>';
        document.getElementById("app").appendChild(el);
    } else {
        el.querySelector(".drawer-head h2").textContent = title;
    }
    el.querySelector(".drawer-body").innerHTML = bodyHtml;
    el.style.display = "flex";
    paintSvgIcons();
}

function closeDrawer(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
}

// ========== SCORES ==========
function showScores(s) {
    const panel = document.getElementById("scores-panel");
    panel.style.display = "flex";

    const dLevel = (s.poi_density || 0);
    let dLabel = "\u041D\u0438\u0437\u043A\u0430\u044F";
    if (dLevel > 150) dLabel = "\u041E\u0447\u0435\u043D\u044C \u0432\u044B\u0441\u043E\u043A\u0430\u044F";
    else if (dLevel > 80) dLabel = "\u0412\u044B\u0441\u043E\u043A\u0430\u044F";
    else if (dLevel > 30) dLabel = "\u0421\u0440\u0435\u0434\u043D\u044F\u044F";

    let html = '<div class="score-card score-overall combined-card">';
    html += '<div class="combined-grid">';

    html += '<div class="combined-col">';
    html += '<div class="score-label">\u0418\u043D\u0434\u0435\u043A\u0441 \u0440\u0430\u0439\u043E\u043D\u0430</div>';
    html += '<div class="score-big">' + s.overall + '/100</div>';
    html += '<div class="score-sub">' + s.total_places + ' \u043C\u0435\u0441\u0442 \xB7 ' + s.area_km2 + ' \u043A\u043C\xB2</div>';
    html += '</div>';

    html += '<div class="combined-divider"></div>';

    html += '<div class="combined-col">';
    html += '<div class="score-label">\u041F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C POI</div>';
    html += '<div class="score-big" style="font-size:24px">' + dLevel + '</div>';
    html += '<div class="score-sub">\u043C\u0435\u0441\u0442/\u043A\u043C\xB2 \xB7 ' + dLabel + '</div>';
    html += '<button class="btn-density-details" onclick="toggleDensityDetails(event)">\u041F\u043E\u0434\u0440\u043E\u0431\u043D\u0435\u0435 \u25BE</button>';
    html += '<div id="density-details-popup" class="density-details-popup"></div>';
    html += '</div>';

    html += '</div></div>';

    if (s.avg_rating) {
        html += '<div class="score-card">';
        html += '<div class="score-label">\u0421\u0440\u0435\u0434\u043D\u0438\u0439 \u0440\u0435\u0439\u0442\u0438\u043D\u0433</div>';
        html += '<div class="score-big" style="font-size:24px">' + s.avg_rating + '</div>';
        html += '<div class="score-sub">' + (SOURCE_LABELS[state.dataSource] || "\u043F\u043E \u0434\u0430\u043D\u043D\u044B\u043C \u043A\u0430\u0440\u0442") + '</div>';
        html += '</div>';
    }
    if (s.closed_permanently || s.closed_temporarily || s.open_now) {
        html += '<div class="score-card score-status-card">';
        html += '<div class="score-label">\u0421\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439</div>';
        html += '<div class="status-row">' +
            '<span class="status-chip open">\u041E\u0442\u043A\u0440\u044B\u0442\u043E: ' + (s.open_now || 0) + '</span>' +
            '<span class="status-chip temp">\u23F8 \u0412\u0440\u0435\u043C\u0435\u043D\u043D\u043E: ' + (s.closed_temporarily || 0) + '</span>' +
            '<span class="status-chip closed">\u0417\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430: ' + (s.closed_permanently || 0) + '</span></div>';
        html += '<div class="score-sub">' + (state.freshness ? "\u041F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u043E: " + state.freshness.age_label : "") + '</div>';
        html += '</div>';
    }

    const metrics = [
        { label: "\u0415\u0434\u0430", value: s.food }, { label: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435", value: s.health },
        { label: "\u0428\u043E\u043F\u0438\u043D\u0433", value: s.shopping }, { label: "\u0421\u043F\u043E\u0440\u0442", value: s.sport },
        { label: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435", value: s.education }, { label: "\u0414\u043E\u0441\u0443\u0433", value: s.entertainment },
        { label: "\u0420\u0430\u0437\u043D\u043E\u043E\u0431\u0440\u0430\u0437\u0438\u0435", value: s.diversity }
    ];
    html += '<div class="score-card"><div class="score-label">\u041C\u0435\u0442\u0440\u0438\u043A\u0438</div><div class="metrics-grid">';
    metrics.forEach(m => {
        const color = m.value >= 60 ? "var(--success)" : m.value >= 30 ? "var(--warning)" : "var(--destructive)";
        const active = state.activeFilter === m.label ? "active" : "";
        html += '<div class="metric-row ' + active + '" onclick="toggleFilter(\\'' + m.label + '\\')">';
        html += '<span class="metric-dot" style="background:' + (CAT_COLORS[m.label] || "#b07a5a") + '"></span>';
        html += '<span class="metric-label">' + m.label + '</span>';
        html += '<div class="metric-bar-bg"><div class="metric-bar-fill" style="width:' + m.value + '%;background:' + color + '"></div></div>';
        html += '<span class="metric-value">' + m.value + '</span></div>';
    });
    html += '</div></div>';
    panel.innerHTML = html;
    renderAlertsInScores();
}

function toggleDensityDetails(event) {
    if (event) event.stopPropagation();
    const popup = document.getElementById("density-details-popup");
    if (!popup) return;

    if (popup.style.display === "block") {
        popup.style.display = "none";
        return;
    }

    const area = (state.scores && state.scores.area_km2) || 1;
    const cats = state.categories || {};
    const entries = Object.entries(cats).sort((a, b) => b[1] - a[1]);

    let html = '<div class="density-popup-title">\u041F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C \u043F\u043E \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F\u043C</div>';
    if (entries.length === 0) {
        html += '<div class="density-popup-empty">\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445</div>';
    } else {
        entries.forEach(([name, count]) => {
            const density = Math.round((count / area) * 10) / 10;
            html += '<div class="density-popup-row"><span>' + name + '</span>' +
                '<span class="density-popup-value">' + density + '/\u043A\u043C\xB2 <small>(' + count + ')</small></span></div>';
        });
    }
    popup.innerHTML = html;
    popup.style.display = "block";
}

document.addEventListener("click", (e) => {
    const popup = document.getElementById("density-details-popup");
    if (popup && popup.style.display === "block" &&
        !e.target.closest("#density-details-popup") && !e.target.closest(".btn-density-details")) {
        popup.style.display = "none";
    }
});

// ========== REPORT ==========
async function generateReport() {
    const btn = document.getElementById("report-btn");
    if (state.reportCache) {
        document.getElementById("report-text").innerHTML = markdownToHtml(state.reportCache);
        renderCharts();
        document.getElementById("report-modal").style.display = "flex";
        return;
    }
    btn.disabled = true;
    btn.innerHTML = '<span data-icon="refresh" class="spinning"></span> \u0413\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F...';
    paintSvgIcons();
    trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const r = await fetch("/api/report", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                org_text: state.orgText || "",
                scores: state.scores || {},
                scraped_data: state.scrapedData || [],
                city: state.areaName || "",
                categories: state.categories || {},
                changes: state.changes || null
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!r.ok) {
            const txt = await r.text();
            addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430 " + r.status + ": " + txt.substring(0, 200));
            return;
        }
        let data;
        try { data = await safeJson(r); }
        catch (jsonErr) { addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + jsonErr.message); return; }
        if (!data.report) { addBotMessage("\u041F\u0443\u0441\u0442\u043E\u0439 \u043E\u0442\u0432\u0435\u0442"); return; }
        state.reportCache = data.report;
        document.getElementById("report-text").innerHTML = markdownToHtml(data.report);
        renderCharts();
        document.getElementById("report-modal").style.display = "flex";
    } catch (e) {
        if (e.name === 'AbortError') {
            addBotMessage("\u041F\u0440\u0435\u0432\u044B\u0448\u0435\u043D\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F (>90 \u0441\u0435\u043A). AI \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0436\u0435\u043D, \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.");
        } else {
            addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + e.message);
        }
    }
    finally {
        btn.disabled = false;
        btn.innerHTML = '<span data-icon="pdf"></span> \u041F\u043E\u043B\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442';
        paintSvgIcons();
    }
}

function renderCharts() {
    const cats = state.categories, s = state.scores;
    const colors = CHART_TONES;
    if (state.pieChart) state.pieChart.destroy();
    state.pieChart = new Chart(document.getElementById("pieChart"), {
        type: "doughnut",
        data: { labels: Object.keys(cats), datasets: [{ data: Object.values(cats), backgroundColor: colors, borderWidth: 0 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "right", labels: { color: "#ccc", font: { size: 10 } } } } }
    });
    const bl = ["\u0415\u0434\u0430", "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435", "\u0428\u043E\u043F\u0438\u043D\u0433", "\u0421\u043F\u043E\u0440\u0442", "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435", "\u0414\u043E\u0441\u0443\u0433", "\u0420\u0430\u0437\u043D\u043E\u043E\u0431\u0440\u0430\u0437\u0438\u0435"];
    const bv = [s.food, s.health, s.shopping, s.sport, s.education, s.entertainment, s.diversity];
    if (state.barChart) state.barChart.destroy();
    state.barChart = new Chart(document.getElementById("barChart"), {
        type: "bar",
        data: { labels: bl, datasets: [{ data: bv, backgroundColor: colors, borderRadius: 4 }] },
        options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, scales: { x: { max: 100, ticks: { color: "#888" } }, y: { ticks: { color: "#ccc" } } }, plugins: { legend: { display: false } } }
    });
    if (state.radarChart) state.radarChart.destroy();
    state.radarChart = new Chart(document.getElementById("radarChart"), {
        type: "radar",
        data: { labels: bl, datasets: [{ label: "\u0420\u0430\u0439\u043E\u043D", data: bv, backgroundColor: "rgba(176,122,90,0.18)", borderColor: "#b07a5a", borderWidth: 2, pointBackgroundColor: "#b07a5a", pointRadius: 3 }] },
        options: { responsive: true, maintainAspectRatio: false, scales: { r: { min: 0, max: 100, ticks: { color: "#666", backdropColor: "transparent" } } }, plugins: { legend: { display: false } } }
    });
}

function closeReport() { document.getElementById("report-modal").style.display = "none"; }

// ========== PDF ==========
async function exportPDF() {
    const btn = document.getElementById("pdf-btn");
    btn.disabled = true; btn.innerHTML = "PDF...";
    try {
        const el = document.getElementById("report-export-area");
        el.style.maxHeight = "none"; el.style.overflow = "visible";
        await new Promise(r => setTimeout(r, 200));
        const canvas = await html2canvas(el, { scale: 1.5, backgroundColor: "#2b2724", useCORS: true });
        el.style.maxHeight = "88vh"; el.style.overflow = "auto";
        const pdf = new jspdf.jsPDF("p", "mm", "a4");
        const w = 210, m = 8, cw = w - m * 2;
        const px = canvas.width / cw, ph = (297 - m * 2) * px;
        const pages = Math.ceil(canvas.height / ph);
        for (let i = 0; i < pages; i++) {
            if (i > 0) pdf.addPage();
            const pc = document.createElement("canvas");
            pc.width = canvas.width;
            pc.height = Math.min(ph, canvas.height - i * ph);
            pc.getContext("2d").drawImage(canvas, 0, i * ph, canvas.width, pc.height, 0, 0, canvas.width, pc.height);
            pdf.addImage(pc.toDataURL("image/jpeg", 0.92), "JPEG", m, m, cw, pc.height / px);
        }
        pdf.save("quarter-report.pdf");
    } catch (e) { addBotMessage("PDF: " + e.message); }
    finally { btn.disabled = false; btn.innerHTML = '<span data-icon="download"></span> PDF'; paintSvgIcons(); }
}

// ========== \u0415\u0414\u0418\u041D\u041E\u0415 \u041E\u041A\u041D\u041E \u041D\u0410\u0421\u0422\u0420\u041E\u0415\u041A \u0410\u041D\u0410\u041B\u0418\u0417\u0410 ==========
function openAnalyzeModal(mode) {
    if (!state.bbox) {
        addBotMessage("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435");
        return;
    }
    const isPro = mode === 'pro';
    const cats = ["\u0415\u0434\u0430", "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435", "\u0428\u043E\u043F\u0438\u043D\u0433", "\u041A\u0440\u0430\u0441\u043E\u0442\u0430", "\u0421\u043F\u043E\u0440\u0442", "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435", "\u0414\u043E\u0441\u0443\u0433", "\u0410\u0432\u0442\u043E", "\u0424\u0438\u043D\u0430\u043D\u0441\u044B", "\u0423\u0441\u043B\u0443\u0433\u0438"];
    const container = document.getElementById("analyze-modal-content");
    container.innerHTML = "";
    const closeBtn = document.createElement("button");
    closeBtn.className = "modal-close";
    closeBtn.textContent = "\xD7";
    closeBtn.onclick = closeAnalyzeModal;
    container.appendChild(closeBtn);
    const h2 = document.createElement("h2");
    h2.textContent = isPro ? "\u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437" : "\u0411\u044B\u0441\u0442\u0440\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437";
    container.appendChild(h2);
    const p = document.createElement("p");
    p.textContent = isPro ? "\u0421\u0432\u0435\u0436\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0441 \u042F\u043D\u0434\u0435\u043A\u0441.\u041A\u0430\u0440\u0442" : "\u0414\u0430\u043D\u043D\u044B\u0435 \u0438\u0437 OpenStreetMap (\u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E)";
    container.appendChild(p);
    if (isPro) {
        const depthSection = document.createElement("div");
        depthSection.className = "opt-section";
        depthSection.innerHTML = '<h3>\u0413\u043B\u0443\u0431\u0438\u043D\u0430 \u0430\u043D\u0430\u043B\u0438\u0437\u0430</h3>';
        const toggle = document.createElement("div");
        toggle.className = "opt-toggle";
        const btnBasic = document.createElement("button");
        btnBasic.className = "opt-toggle-btn active";
        btnBasic.id = "depth-basic";
        btnBasic.innerHTML = '\u041E\u0431\u044B\u0447\u043D\u044B\u0439<span class="opt-desc">\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u044F + \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438 (1-3 \u043C\u0438\u043D)</span>';
        btnBasic.onclick = function() { selectDepth("basic"); };
        const btnAi = document.createElement("button");
        btnAi.className = "opt-toggle-btn";
        btnAi.id = "depth-ai";
        btnAi.innerHTML = 'AI-\u0430\u043D\u0430\u043B\u0438\u0437 \u043E\u0442\u0437\u044B\u0432\u043E\u0432<span class="opt-desc">\u0421\u0430\u043C\u043C\u0430\u0440\u0438 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 (5-10 \u043C\u0438\u043D)</span>';
        btnAi.onclick = function() { selectDepth("ai"); };
        toggle.appendChild(btnBasic);
        toggle.appendChild(btnAi);
        depthSection.appendChild(toggle);
        container.appendChild(depthSection);
    }
    const catSection = document.createElement("div");
    catSection.className = "opt-section";
    catSection.innerHTML = '<h3>\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438</h3>';
    const grid = document.createElement("div");
    grid.className = "opt-cat-grid";
    cats.forEach((c, i) => {
        const label = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.name = "cat-opt";
        cb.value = c;
        cb.checked = i < 5;
        label.appendChild(cb);
        label.appendChild(document.createTextNode(" " + c));
        grid.appendChild(label);
    });
    catSection.appendChild(grid);
    container.appendChild(catSection);
    const runBtn = document.createElement("button");
    runBtn.className = "btn-primary";
    runBtn.textContent = "\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437";
    runBtn.onclick = function() { runAnalysis(mode); };
    container.appendChild(runBtn);
    document.getElementById("analyze-modal").style.display = "flex";
    window._analyzeDepth = "basic";
}

function closeAnalyzeModal() {
    document.getElementById("analyze-modal").style.display = "none";
}

function selectDepth(d) {
    window._analyzeDepth = d;
    const basic = document.getElementById("depth-basic");
    const ai = document.getElementById("depth-ai");
    if (basic) basic.classList.toggle("active", d === "basic");
    if (ai) ai.classList.toggle("active", d === "ai");
}

async function runAnalysis(mode) {
    const checked = Array.from(document.querySelectorAll('input[name="cat-opt"]:checked')).map(x => x.value);
    if (checked.length === 0) { alert("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u043D\u0443 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044E"); return; }
    closeAnalyzeModal();
    state.reportCache = null;
    state.scrapedData = [];
    state.scrapeRunId = null;
    state.organizations = [];
    if (state.heatLayer) { map.removeLayer(state.heatLayer); state.heatLayer = null; }
    if (state.markersLayer) { map.removeLayer(state.markersLayer); state.markersLayer = null; }
    if (state.scrapedMarkersLayer) { map.removeLayer(state.scrapedMarkersLayer); state.scrapedMarkersLayer = null; }
    trackRequest();
    if (mode === 'free') {
        await runFreeAnalysis(checked);
    } else {
        await runProAnalysis(checked, window._analyzeDepth === 'ai');
    }
}

async function runFreeAnalysis(categories, opts) {
    const forceRefresh = !!(opts && opts.refresh);
    const btn = document.getElementById("analyze-btn");
    const runBtn = document.getElementById("analyze-pro-btn");
    state.lastCategories = categories && categories.length ? categories : state.lastCategories;
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span data-icon="clock" class="spinning"></span> \u0410\u043D\u0430\u043B\u0438\u0437...';
        paintSvgIcons();
    }
    if (runBtn) runBtn.disabled = true;
    addBotMessage(forceRefresh ? "\u0417\u0430\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u044E \u0441\u0432\u0435\u0436\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435..." : "\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u044E \u0434\u0430\u043D\u043D\u044B\u0435 \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445...");
    addLoading();
    try {
        const r = await fetch("/api/analyze" + (forceRefresh ? "?refresh=1" : ""), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bbox: state.bbox, categories: state.lastCategories || [] })
        });
        let data;
        try { data = await safeJson(r); }
        catch (jsonErr) { removeLoading(); addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + jsonErr.message); return; }
        removeLoading();
        if (!r.ok) { addBotMessage((data.error || data.detail || ("\u041E\u0448\u0438\u0431\u043A\u0430 " + r.status))); return; }
        if (data.error) { addBotMessage(data.error); return; }
        state.organizations = data.organizations;
        state.scores = data.scores;
        state.categories = data.categories;
        state.orgText = data.org_text;
        state.activeFilter = null;
        applyFreshness(data);
        if (state.heatLayer) map.removeLayer(state.heatLayer);
        const filtered = data.organizations.filter(o => isInsideDrawn(o.lat, o.lon));
        if (filtered.length > 0) {
            state.heatLayer = L.heatLayer(filtered.map(o => [o.lat, o.lon, 1]), {
                radius: 22, blur: 18,
                gradient: { 0.2: "rgba(120,86,66,0.18)", 0.6: "rgba(150,96,62,0.26)", 1: "rgba(168,106,62,0.34)" }
            }).addTo(map);
        }
        renderFilteredMarkers();
        showScores(data.scores);
        const namedCount = data.organizations.length;
        const hiddenCount = data.scores.total_places - namedCount;
        let msg = (state.areaName ? state.areaName + " \xB7 " : "") + "\u0418\u043D\u0434\u0435\u043A\u0441: " + data.scores.overall + "/100\\n\u041C\u0435\u0441\u0442: " + namedCount;
        if (hiddenCount > 0) msg += " (\u0441\u043A\u0440\u044B\u0442\u043E " + hiddenCount + " \u0431\u0435\u0437\u044B\u043C\u044F\u043D\u043D\u044B\u0445)";
        if (state.scores.closed_permanently) msg += "\\n\u0417\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430: " + state.scores.closed_permanently;
        if (state.freshness) msg += "\\n\u23F1 \u0414\u0430\u043D\u043D\u044B\u0435: " + state.freshness.age_label;
        if (data.apify) msg += "\\n\u0421\u043A\u0440\u0430\u043F\u0435\u0440: " + Math.round((data.apify.duration_ms || 0) / 1000) + " \u0441, " +
            data.apify.items_raw + " \u0441\u0442\u0440\u043E\u043A \u2192 " + data.apify.items_used + " \u043C\u0435\u0441\u0442" + (data.apify.cached ? " (\u043A\u0435\u0448)" : "");
        if (state.changes && state.changes.available) msg += "\\n" + state.changes.headline;
    if (state.brief && state.brief.recommendation) msg += "\\n" + state.brief.recommendation;
    else if (state.gaps && state.gaps.length) msg += "\\n\u041D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442: " + state.gaps.slice(0, 3).map(g => g.category.toLowerCase()).join(", ");
        msg += "\\n\\n\u041A\u043B\u0438\u043A\u0430\u0439\u0442\u0435 \u043F\u043E \u043C\u0435\u0442\u0440\u0438\u043A\u0430\u043C \u0441\u043B\u0435\u0432\u0430 \u0434\u043B\u044F \u0444\u0438\u043B\u044C\u0442\u0440\u0430";
        addBotMessage(msg);
        saveToHistory("free", filtered.length, data.scores.overall);
        document.getElementById("report-btn").style.display = "inline-flex";
        document.getElementById("quick-questions").style.display = "flex";
    } catch (e) { removeLoading(); addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + e.message); }
    finally {
        removeLoading();
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span data-icon="activity"></span> \u0410\u043D\u0430\u043B\u0438\u0437 <span class="btn-tag tag-free">FREE</span>';
        }
        if (runBtn) runBtn.disabled = false;
        paintSvgIcons();
    }
}

async function runProAnalysis(categories, enrichData) {
    const isPro = currentUser && (localStorage.getItem("is_pro_" + currentUser.id) === "1");
    if (!isPro && !currentUser) {
        addBotMessage("\u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u043F\u043E\u0441\u043B\u0435 \u0432\u0445\u043E\u0434\u0430.");
        toggleAuth();
        return;
    }
    if (!isPro) {
        const ok = confirm("\u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437 (\u043E\u043A\u043E\u043B\u043E $0.4-1 \u0437\u0430 \u0437\u0430\u043F\u0440\u043E\u0441).\\n\u041D\u0430 \u044D\u0442\u0430\u043F\u0435 \u0442\u0435\u0441\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E.\\n\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C?");
        if (!ok) return;
    }
    const btn = document.getElementById("analyze-pro-btn");
    state.lastCategories = categories && categories.length ? categories : state.lastCategories;
    btn.disabled = true;
    btn.innerHTML = '<span data-icon="clock" class="spinning"></span> \u0421\u043E\u0431\u0438\u0440\u0430\u044E...';
    paintSvgIcons();
    const msg = enrichData ? "\u0413\u043B\u0443\u0431\u043E\u043A\u0438\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u0432 \u0438 \u043E\u0442\u0437\u044B\u0432\u043E\u0432..." : "\u0421\u043E\u0431\u0438\u0440\u0430\u044E \u0436\u0438\u0432\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439...";
    addBotMessage(msg);
    try {
        const r = await fetch("/api/scrape/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                bbox: state.bbox,
                categories: categories,
                max_results: enrichData ? 60 : 100,
                enrich_data: enrichData
            })
        });
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + jsonErr.message); return; }
        if (!d.run_id) { addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + (d.detail || "unknown")); return; }
        if (d.from_cache) addBotMessage("\u0418\u0437 \u043A\u0435\u0448\u0430 (" + (d.cache_age_min || 0) + " \u043C\u0438\u043D)");
        applyFreshness(d);
        if (d.status === "SUCCEEDED" && d.freshness && d.freshness.age_label) addBotMessage("\u23F1 \u0414\u0430\u043D\u043D\u044B\u0435: " + d.freshness.age_label);
        state.scrapeRunId = d.run_id;
        state.scrapeEnriched = enrichData;
        pollProAnalyze(d.run_id);
    } catch (e) { addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + e.message); }
    finally {
        setTimeout(() => {
            btn.disabled = false;
            btn.innerHTML = '<span data-icon="chart"></span> \u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437 <span class="btn-tag tag-pro">PRO</span>';
            paintSvgIcons();
        }, 2000);
    }
}

function pollProAnalyze(runId) {
    let attempts = 0;
    const max = state.scrapeEnriched ? 80 : 36;
    if (scrapingPollInterval) clearInterval(scrapingPollInterval);
    const interval = runId.startsWith("cached_") ? 100 : 10000;
    // \u0412\u043E\u0440\u043A\u0435\u0440 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u0441\u0440\u0430\u0437\u0443 (\u0431\u0435\u0437 \u0432\u043D\u0435\u0448\u043D\u0435\u0439 \u043E\u0447\u0435\u0440\u0435\u0434\u0438), \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u043F\u0435\u0440\u0432\u044B\u0439 \u0437\u0430\u043F\u0440\u043E\u0441
    // \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u0434\u0435\u043B\u0430\u0435\u043C \u043D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E, \u0430 \u043D\u0435 \u0447\u0435\u0440\u0435\u0437 10 \u0441\u0435\u043A\u0443\u043D\u0434.
    const pollOnce = async () => {
        attempts++;
        if (attempts > max) { clearInterval(scrapingPollInterval); addBotMessage("\u0422\u0430\u0439\u043C\u0430\u0443\u0442"); return; }
        try {
            const r = await fetch("/api/scrape/status/" + runId);
            let d;
            try { d = await safeJson(r); }
            catch (jsonErr) { clearInterval(scrapingPollInterval); addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + jsonErr.message); return; }
            if (d.status === "SUCCEEDED") {
                clearInterval(scrapingPollInterval);
                processApifyResults(d.data || [], d.from_cache, d.freshness, d.changes, d.alerts);
                saveToHistory(state.scrapeEnriched ? "pro+ai" : "pro", (d.data || []).length, state.scores.overall);
            } else if (["FAILED", "ABORTED", "TIMED-OUT"].includes(d.status)) {
                clearInterval(scrapingPollInterval);
                addBotMessage("\u041F\u0430\u0440\u0441\u0438\u043D\u0433 \u043D\u0435 \u0443\u0434\u0430\u043B\u0441\u044F");
            } else {
                if (attempts === 3) addBotMessage("\u23F3 \u041F\u0430\u0440\u0441\u0438\u043C...");
                if (attempts === 12) addBotMessage("\u23F3 \u0415\u0449\u0451 \u043F\u0430\u0440\u0441\u0438\u043C...");
                if (attempts === 30) addBotMessage("\u23F3 AI \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u0435\u0442...");
            }
        } catch (e) {}
    };
    scrapingPollInterval = setInterval(pollOnce, interval);
    pollOnce();
}

function renderScrapedMarkers() {
    if (state.scrapedMarkersLayer) map.removeLayer(state.scrapedMarkersLayer);
    state.scrapedMarkersLayer = L.layerGroup();
    state.scrapedData.forEach(o => {
        if (!o.lat || !o.lon) return;
        if (!isInsideDrawn(o.lat, o.lon)) return;
        let color = "#888";
        /* \u0422\u043E\u043D \u043E\u0434\u0438\u043D: \u0432\u044B\u0441\u043E\u043A\u0438\u0439 \u0440\u0435\u0439\u0442\u0438\u043D\u0433 \u0447\u0443\u0442\u044C \u0442\u0435\u043C\u043D\u0435\u0435, \u043D\u0438\u0437\u043A\u0438\u0439 \u0441\u0432\u0435\u0442\u043B\u0435\u0435. */
        if (o.rating >= 4.5) color = "#c08a63";
        else if (o.rating >= 4.0) color = "#b07a5a";
        else if (o.rating >= 3.5) color = "#9d7050";
        else if (o.rating > 0) color = "#86604a";
        const radius = Math.min(12, 4 + Math.log10((o.reviews_count || 1) + 1) * 3);
        let tt = "<b>" + o.name + "</b>";
        if (o.rating) tt += "<br>\u0440\u0435\u0439\u0442\u0438\u043D\u0433 " + o.rating + " (" + (o.reviews_count || 0) + " \u043E\u0442\u0437.)";
        L.circleMarker([o.lat, o.lon], { radius, color: "#fff", weight: 2, fillColor: color, fillOpacity: 0.85 })
            .bindTooltip(tt, { direction: "top" }).addTo(state.scrapedMarkersLayer);
    });
    state.scrapedMarkersLayer.addTo(map);
}

// ========== CHAT ==========
/* \u041F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0431\u043B\u043E\u043A \u0432 \u0447\u0430\u0442\u0435: \u0441\u0440\u0430\u0437\u0443 \u0432\u0438\u0434\u043D\u043E, \u0447\u0442\u043E \u044D\u0442\u043E \u0437\u0430 \u0441\u0435\u0440\u0432\u0438\u0441 \u0438 \u043E\u0442\u043A\u0443\u0434\u0430 \u0434\u0430\u043D\u043D\u044B\u0435. */
function ensureChatIntro() {
    const box = document.getElementById("chat-messages");
    if (!box || box.querySelector(".chat-intro")) return;
    const intro = document.createElement("div");
    intro.className = "chat-intro";
    intro.innerHTML =
        '<div class="chat-intro-mark">Atlas</div>' +
        '<p>\u0410\u043D\u0430\u043B\u0438\u0437 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u044B \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u043A\u0430\u0440\u0442\u044B. ' +
        '\u0414\u0430\u043D\u043D\u044B\u0435 \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445 \u0441\u043E\u0431\u0438\u0440\u0430\u044E\u0442\u0441\u044F \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u0430\u043C\u0438 \u043A\u0430\u0440\u0442 \u0438 OpenStreetMap, ' +
        '\u0443 \u043A\u0430\u0436\u0434\u043E\u0439 \u0441\u0432\u043E\u0434\u043A\u0438 \u0443\u043A\u0430\u0437\u0430\u043D \u0432\u043E\u0437\u0440\u0430\u0441\u0442.</p>';
    box.insertBefore(intro, box.firstChild || null);
}

function addBotMessage(t) {
    state.chatHistory.push({ role: "assistant", content: t });
    const c = document.getElementById("chat-messages");
    ensureChatIntro();
    const d = document.createElement("div");
    const isError = /^(\u041E\u0448\u0438\u0431\u043A\u0430|\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C|\u0422\u0430\u0439\u043C\u0430\u0443\u0442|\u041F\u0440\u0435\u0432\u044B\u0448\u0435\u043D\u043E)/.test(t.trim());
    d.className = "message msg-assistant" + (isError ? " msg-error" : "");
    d.innerHTML = markdownToHtml(t);
    c.appendChild(d);
    c.scrollTop = c.scrollHeight;
}

function addUserMessage(t) {
    state.chatHistory.push({ role: "user", content: t });
    const c = document.getElementById("chat-messages");
    const d = document.createElement("div");
    d.className = "message msg-user";
    d.textContent = t;
    c.appendChild(d);
    c.scrollTop = c.scrollHeight;
}

function addLoading() {
    removeLoading();
    const c = document.getElementById("chat-messages");
    const d = document.createElement("div");
    d.className = "message msg-loading"; d.id = "loading-msg";
    d.textContent = "\u0421\u043E\u0431\u0438\u0440\u0430\u044E \u0434\u0430\u043D\u043D\u044B\u0435";
    c.appendChild(d); c.scrollTop = c.scrollHeight;
}

function removeLoading() { const el = document.getElementById("loading-msg"); if (el) el.remove(); }


function setChatBusy(b) {
    state.chatBusy = b;
    document.querySelectorAll(".btn-chip").forEach(x => { x.disabled = b; x.style.opacity = b ? "0.4" : "1"; });
    const s = document.getElementById("send-btn"); if (s) s.disabled = b;
}


function checkGuestActionAllowed() {
    if (currentUser) return true; // \u0410\u0432\u0442\u043E\u0440\u0438\u0437\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u043F\u0440\u043E\u0445\u043E\u0434\u044F\u0442 \u043B\u0438\u043C\u0438\u0442 \u0430\u043D\u043E\u043D\u0438\u043C\u0430

    let guestRequests = parseInt(localStorage.getItem("qp_guest_requests") || "0");
    if (guestRequests >= 3) {
        addBotMessage("\u0411\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0438 \u0437\u0430\u043A\u043E\u043D\u0447\u0438\u043B\u0438\u0441\u044C. \u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0438\u043B\u0438 \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u0443\u0439\u0442\u0435\u0441\u044C, \u0447\u0442\u043E\u0431\u044B \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C.");
        toggleAuth();
        return false;
    }
    guestRequests++;
    localStorage.setItem("qp_guest_requests", guestRequests.toString());
    return true;
}



async function submitNewPassword() {
    const pw = document.getElementById("new-password-input").value;
    const confirmPw = document.getElementById("confirm-password-input").value;
    const errorEl = document.getElementById("reset-password-error");

    if (!pw || pw.length < 6) {
        errorEl.textContent = "\u041C\u0438\u043D\u0438\u043C\u0443\u043C 6 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432";
        return;
    }
    if (pw !== confirmPw) {
        errorEl.textContent = "\u041F\u0430\u0440\u043E\u043B\u0438 \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0442";
        return;
    }

    errorEl.textContent = "\u0421\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u043C...";
    const { error } = await supabaseClient.auth.updateUser({ password: pw });

    if (error) {
        errorEl.textContent = "\u041E\u0448\u0438\u0431\u043A\u0430: " + error.message;
    } else {
        errorEl.textContent = "";
        document.getElementById("reset-password-modal").style.display = "none";
        addBotMessage("\u041F\u0430\u0440\u043E\u043B\u044C \u0438\u0437\u043C\u0435\u043D\u0451\u043D. \u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0441 \u043D\u043E\u0432\u044B\u043C \u043F\u0430\u0440\u043E\u043B\u0435\u043C.");
        toggleAuth(); // \u041E\u0442\u043A\u0440\u044B\u0432\u0430\u0435\u043C \u043E\u043A\u043D\u043E \u0432\u0445\u043E\u0434\u0430
    }
}




async function sendMessage() {
    if (state.chatBusy) return;

    if (!currentUser && !checkGuestActionAllowed()) return;

    if (currentUser && !isUserPro()) {
        addBotMessage("\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0439 \u0432\u0432\u043E\u0434 \u0432\u043E\u043F\u0440\u043E\u0441\u043E\u0432 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0432 PRO. \u041C\u043E\u0436\u043D\u043E \u043D\u0430\u0436\u0438\u043C\u0430\u0442\u044C \u0431\u044B\u0441\u0442\u0440\u044B\u0435 \u043A\u043D\u043E\u043F\u043A\u0438 \u0432\u044B\u0448\u0435!");
        return;
    }

    const i = document.getElementById("chat-input"), t = i.value.trim();
    if (!t) return;
    // ... \u0434\u0430\u043B\u0435\u0435 \u0442\u0435\u043A\u0443\u0449\u0438\u0439 \u043A\u043E\u0434 sendMessage() \u0431\u0435\u0437 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439
    i.value = ""; setChatBusy(true); addUserMessage(t); addLoading(); trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const r = await fetch("/api/chat", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                question: t,
                org_text: state.orgText || "",
                scores: state.scores || {},
                history: state.chatHistory.slice(-6)
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { removeLoading(); addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + jsonErr.message); return; }
        removeLoading();
        addBotMessage(d.answer || "\u041F\u0443\u0441\u0442\u043E\u0439 \u043E\u0442\u0432\u0435\u0442");
    } catch (e) {
        removeLoading();
        if (e.name === 'AbortError') addBotMessage("\u23F1 \u0422\u0430\u0439\u043C\u0430\u0443\u0442 AI");
        else addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + e.message);
    }
    finally { setChatBusy(false); }
}

async function askQuick(q) {
    if (!q || state.chatBusy) return;
    if (!checkGuestActionAllowed()) return;
    setChatBusy(true); addUserMessage(q); addLoading(); trackRequest();
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 75000);
        const r = await fetch("/api/chat", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                question: q,
                org_text: state.orgText || "",
                scores: state.scores || {},
                history: state.chatHistory.slice(-6)
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        let d;
        try { d = await safeJson(r); }
        catch (jsonErr) { removeLoading(); addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + jsonErr.message); return; }
        removeLoading();
        addBotMessage(d.answer || "\u041F\u0443\u0441\u0442\u043E\u0439 \u043E\u0442\u0432\u0435\u0442");
    } catch (e) {
        removeLoading();
        if (e.name === 'AbortError') addBotMessage("\u23F1 \u0422\u0430\u0439\u043C\u0430\u0443\u0442 AI");
        else addBotMessage("\u041E\u0448\u0438\u0431\u043A\u0430: " + e.message);
    }
    finally { setChatBusy(false); }
}

document.getElementById("chat-input").addEventListener("keypress", e => { if (e.key === "Enter" && !state.chatBusy) sendMessage(); });
document.addEventListener("click", e => { if (!e.target.closest(".search-box")) document.getElementById("search-results").innerHTML = ""; });

function toggleHelp() {
    const p = document.getElementById("help-popup");
    if (p) p.style.display = p.style.display === "none" ? "flex" : "none";
}



function markdownToHtml(t) {
    if (!t) return "";
    return t.replace(/^## (.+)$/gm, "<h2>$1</h2>")
            .replace(/\\*\\*(.*?)\\*\\*/g, "<strong>$1</strong>")
            .replace(/\\*(.*?)\\*/g, "<em>$1</em>")
            .replace(/\\n/g, "<br>");
}

// ==================== MOBILE PANEL ====================
const mobileHandle = document.getElementById("mobile-handle");
const mobileOverlay = document.getElementById("mobile-overlay");
const mobileClose = document.getElementById("mobile-close");
const mobileBody = document.getElementById("mobile-body");
const mobileContent = document.getElementById("mobile-content");

function isMobile() {
    return window.innerWidth <= 920 || ('ontouchstart' in window && window.innerWidth < 1024);
}

function moveChatToMobile() {
    const chat = document.getElementById("chat-section");
    const quick = document.getElementById("quick-questions");

    if (!mobileBody || !chat) return;

    mobileBody.innerHTML = "";

    if (quick) {
        quick.style.display = quick.style.display === "none" ? "none" : "flex";
        mobileBody.appendChild(quick);
    }

    mobileBody.appendChild(chat);
}

function moveChatBackToSidebar() {
    const chat = document.getElementById("chat-section");
    const quick = document.getElementById("quick-questions");
    const sidebarEl = document.getElementById("sidebar");

    if (!sidebarEl || !chat) return;

    if (quick && mobileBody && mobileBody.contains(quick)) {
        sidebarEl.appendChild(quick);
    }

    if (mobileBody && mobileBody.contains(chat)) {
        sidebarEl.appendChild(chat);
    }
}

function openMobileChat() {
    moveChatToMobile();
    if (mobileOverlay) mobileOverlay.classList.add("active");
    document.body.style.overflow = "hidden";
    setTimeout(() => {
        const chatMessages = document.getElementById("chat-messages");
        if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
    }, 100);
    paintSvgIcons();
}

function closeMobileChat() {
    if (mobileOverlay) mobileOverlay.classList.remove("active");
    document.body.style.overflow = "";
    setTimeout(moveChatBackToSidebar, 250);
}

if (mobileHandle) {
    mobileHandle.addEventListener("click", openMobileChat);
    mobileHandle.addEventListener("touchend", function(e) {
        e.preventDefault();
        openMobileChat();
    }, { passive: false });
}

if (mobileClose) {
    mobileClose.addEventListener("click", closeMobileChat);
}

if (mobileOverlay) {
    mobileOverlay.addEventListener("click", (e) => {
        if (e.target === mobileOverlay) closeMobileChat();
    });
}

let touchStartY = 0;
if (mobileContent) {
    mobileContent.addEventListener("touchstart", (e) => {
        touchStartY = e.touches[0].clientY;
    }, { passive: true });

    mobileContent.addEventListener("touchmove", (e) => {
        const msgBox = document.getElementById("chat-messages");
        if (msgBox && msgBox.scrollTop > 0) return;
        if (e.touches[0].clientY - touchStartY > 90) closeMobileChat();
    }, { passive: true });
}

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mobileOverlay?.classList.contains("active")) {
        closeMobileChat();
    }
});

window.addEventListener("resize", () => {
    if (!isMobile() && mobileOverlay?.classList.contains("active")) {
        closeMobileChat();
    }
});


// \u0418\u043A\u043E\u043D\u043A\u0438 \u0432 \u0441\u0442\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u043E\u0439 \u0440\u0430\u0437\u043C\u0435\u0442\u043A\u0435 (\u043F\u0435\u0440\u0432\u0430\u044F \u043E\u0442\u0440\u0438\u0441\u043E\u0432\u043A\u0430)
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", paintSvgIcons);
} else {
    paintSvgIcons();
}

// \u0417\u0430\u043F\u0443\u0441\u043A \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u0438 \u0433\u043E\u0440\u043E\u0434\u0430
setTimeout(() => {
    initCity();
    paintSvgIcons();
    // OAuth callback \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u0435\u043C \u0422\u041E\u041B\u042C\u041A\u041E \u043F\u043E\u0441\u043B\u0435 \u0442\u043E\u0433\u043E, \u043A\u0430\u043A \u043A\u0430\u0440\u0442\u0430 \u0441\u043E\u0437\u0434\u0430\u043D\u0430
    try { processOAuthCallback(); } catch(e) { console.warn(e); }
}, 100);


function togglePasswordVisibility() {
    var pw = document.getElementById("auth-password");
    var btn = document.querySelector("#auth-modal .btn-toggle-pw");
    if (!pw) return;
    if (pw.type === "password") {
        pw.type = "text";
        if (btn) btn.innerHTML = '<span data-icon="eye"></span>';
    } else {
        pw.type = "password";
        if (btn) btn.innerHTML = '<span data-icon="eye"></span>';
    }
}

function toggleNewPasswordVisibility() {
    var pw = document.getElementById("new-password-input");
    var btn = document.querySelector("#reset-password-modal .btn-toggle-pw");
    if (!pw) return;
    if (pw.type === "password") {
        pw.type = "text";
        if (btn) btn.innerHTML = '<span data-icon="eye-off"></span>';
    } else {
        pw.type = "password";
        if (btn) btn.innerHTML = '<span data-icon="eye"></span>';
    }
}

document.addEventListener('DOMContentLoaded', function() {
    document.querySelectorAll('input').forEach(function(input) {
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('autocapitalize', 'none');
        input.setAttribute('spellcheck', 'false');
    });
});


async function forgotPassword() {
    const email = document.getElementById("auth-email").value.trim();
    if (!email) {
        showAuthError("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 email, \u0437\u0430\u0442\u0435\u043C \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u0417\u0430\u0431\u044B\u043B\u0438 \u043F\u0430\u0440\u043E\u043B\u044C?\xBB");
        return;
    }

    const btn = document.querySelector('[onclick="forgotPassword()"]');
    if (btn) {
        btn.disabled = true;
        btn.textContent = "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u043C...";
    }

    try {
        const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin + "?reset=1"
        });

        if (error) {
            if (error.message.includes("rate limit") || error.status === 429) {
                showAuthError("\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 15 \u043C\u0438\u043D\u0443\u0442.");
            } else {
                showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430: " + translateError(error.message));
            }
        } else {
            showAuthError("\u0421\u0441\u044B\u043B\u043A\u0430 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430 \u043D\u0430 \u043F\u043E\u0447\u0442\u0443, \u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0430\u043F\u043A\u0443 \xAB\u0421\u043F\u0430\u043C\xBB.");
            localStorage.setItem("qp_recovery_pending", "1");
        }
    } catch (e) {
        showAuthError("\u041E\u0448\u0438\u0431\u043A\u0430 \u0441\u0435\u0442\u0438. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u043F\u043E\u0437\u0436\u0435.");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "\u0417\u0430\u0431\u044B\u043B\u0438 \u043F\u0430\u0440\u043E\u043B\u044C?";
        }
    }
}


`,
    "type": "text/javascript; charset=utf-8",
    "encoding": "utf8"
  },
  "privacy.html": {
    "body": '<!DOCTYPE html>\n<html lang="ru">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438. Atlas</title>\n    <link rel="icon" type="image/png" href="/favicon.png">\n    <link rel="stylesheet" href="/css/style.css?v=22">\n</head>\n<body class="doc-page">\n<script>\n    (function () {\n        var t = localStorage.getItem("qp_theme") || "dark";\n        document.body.setAttribute("data-theme", t);\n    })();\n<\/script>\n<div class="doc-wrap">\n    <div class="doc-head">\n        <span class="brand">Atlas</span>\n        <a href="/">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0443</a>\n    </div>\n\n    <h1>\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</h1>\n    <p class="meta">\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u044F \u043E\u0442 7 \u0434\u0435\u043A\u0430\u0431\u0440\u044F 2026 \u0433\u043E\u0434\u0430</p>\n\n    <p>\u0417\u0434\u0435\u0441\u044C \u043E\u043F\u0438\u0441\u0430\u043D\u043E, \u043A\u0430\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 Atlas \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u0442, \u0437\u0430\u0447\u0435\u043C \u043E\u043D\u0438 \u043D\u0443\u0436\u043D\u044B, \u0433\u0434\u0435 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F\n    \u0438 \u043A\u0430\u043A \u0438\u0445 \u0443\u0434\u0430\u043B\u0438\u0442\u044C. \u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0441\u044F \u043A \u0441\u0430\u0439\u0442\u0443 portrait.tgmg.workers.dev \u0438\n    \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u043C \u0441 \u043D\u0438\u043C \u0434\u043E\u043C\u0435\u043D\u0430\u043C.</p>\n\n    <h2>1. \u041A\u0430\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u043C\u044B \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u043C</h2>\n    <ul>\n        <li><b>\u0423\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.</b> Email \u0438 \u043F\u0430\u0440\u043E\u043B\u044C \u043F\u0440\u0438 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 (\u043F\u0430\u0440\u043E\u043B\u044C \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F\n        \u0432 \u0432\u0438\u0434\u0435 \u0445\u0435\u0448\u0430 \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438), \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u043F\u0440\u0438\n        \u0432\u0445\u043E\u0434\u0435 \u0447\u0435\u0440\u0435\u0437 \u042F\u043D\u0434\u0435\u043A\u0441 \u0438\u043B\u0438 Mail.ru.</li>\n        <li><b>\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437\u0430.</b> \u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438 \u0441\u043F\u0438\u0441\u043E\u043A \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439.\n        \u042D\u0442\u043E \u043D\u0443\u0436\u043D\u043E, \u0447\u0442\u043E\u0431\u044B \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043B\u0435\u043F\u043E\u043A \u0440\u0430\u0439\u043E\u043D\u0430.</li>\n        <li><b>\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432.</b> \u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u0438, \u043E\u0446\u0435\u043D\u043A\u0438 \u0438 \u043C\u0435\u0442\u043A\u0438 \u0432\u0440\u0435\u043C\u0435\u043D\u0438,\n        \u0447\u0442\u043E\u0431\u044B \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C \xAB\u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB \u043F\u0440\u0438 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u043C \u0437\u0430\u043F\u0440\u043E\u0441\u0435.</li>\n        <li><b>\u0422\u0435\u0445\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.</b> \u041E\u0431\u0435\u0437\u043B\u0438\u0447\u0435\u043D\u043D\u044B\u0435 \u0436\u0443\u0440\u043D\u0430\u043B\u044B \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432 \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435\n        \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430: \u043A\u043E\u0434 \u043E\u0442\u0432\u0435\u0442\u0430, \u0432\u0440\u0435\u043C\u044F, \u0440\u0435\u0433\u0438\u043E\u043D. \u041E\u043D\u0438 \u043D\u0443\u0436\u043D\u044B \u0434\u043B\u044F \u043E\u0442\u043B\u0430\u0434\u043A\u0438 \u0438 \u0437\u0430\u0449\u0438\u0442\u044B \u043E\u0442\n        \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0437\u043A\u0438.</li>\n    </ul>\n    <p>\u041C\u044B \u043D\u0435 \u0437\u0430\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u0435\u043C \u043F\u0430\u0441\u043F\u043E\u0440\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435, \u043F\u043B\u0430\u0442\u0451\u0436\u043D\u044B\u0435 \u0440\u0435\u043A\u0432\u0438\u0437\u0438\u0442\u044B \u0438 \u043D\u0435 \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u043C\n    \u0434\u0430\u043D\u043D\u044B\u0435 \u043E \u0437\u0434\u043E\u0440\u043E\u0432\u044C\u0435 \u0438\u043B\u0438 \u043F\u043E\u043B\u0438\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0445 \u0432\u0437\u0433\u043B\u044F\u0434\u0430\u0445.</p>\n\n    <h2>2. \u0413\u0435\u043E\u043B\u043E\u043A\u0430\u0446\u0438\u044F</h2>\n    <p>\u041F\u0440\u0438 \u043F\u0435\u0440\u0432\u043E\u043C \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0438 \u0431\u0440\u0430\u0443\u0437\u0435\u0440 \u043C\u043E\u0436\u0435\u0442 \u0441\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0430 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u0438\u0435\n    \u0433\u043E\u0440\u043E\u0434\u0430. \u0420\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E: \u043C\u043E\u0436\u043D\u043E \u0443\u043A\u0430\u0437\u0430\u0442\u044C \u0433\u043E\u0440\u043E\u0434 \u0432\u0440\u0443\u0447\u043D\u0443\u044E \u0438\u043B\u0438 \u043F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C\n    \u0448\u0430\u0433. \u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430 \u0432 \u044D\u0442\u043E\u043C \u0441\u043B\u0443\u0447\u0430\u0435 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E\n    \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u043E\u0440\u043E\u0434\u0430 \u0434\u043B\u044F \u0441\u0442\u0430\u0440\u0442\u043E\u0432\u043E\u0439 \u0442\u043E\u0447\u043A\u0438 \u043A\u0430\u0440\u0442\u044B.</p>\n\n    <h2>3. \u0417\u0430\u0447\u0435\u043C \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u0434\u0430\u043D\u043D\u044B\u0435</h2>\n    <ul>\n        <li>\u043F\u043E\u0441\u0442\u0440\u043E\u0438\u0442\u044C \u043E\u0442\u0447\u0451\u0442 \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438;</li>\n        <li>\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0440\u0430\u0439\u043E\u043D\u0430;</li>\n        <li>\u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u0442\u044C \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0438 \u0438 \u043D\u0435 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0437\u043A\u0443;</li>\n        <li>\u0438\u0441\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043E\u0448\u0438\u0431\u043A\u0438 \u0432 \u0440\u0430\u0431\u043E\u0442\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u0430.</li>\n    </ul>\n    <p>\u041C\u044B \u043D\u0435 \u043F\u0440\u043E\u0434\u0430\u0451\u043C \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u043C \u0438\u0445 \u0434\u043B\u044F \u0440\u0435\u043A\u043B\u0430\u043C\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.</p>\n\n    <h2>4. \u041A\u0442\u043E \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0435</h2>\n    <ul>\n        <li><b>Cloudflare</b> (Workers, KV) \u0445\u0440\u0430\u043D\u0438\u0442 \u043A\u043E\u0434, \u0441\u043D\u0430\u043F\u0448\u043E\u0442\u044B \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0438 \u0436\u0443\u0440\u043D\u0430\u043B\u044B.</li>\n        <li><b>Supabase</b> \u0445\u0440\u0430\u043D\u0438\u0442 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u0438 \u0441\u0435\u0441\u0441\u0438\u0438.</li>\n        <li><b>Apify</b> \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439\n        \u0434\u043B\u044F \u0441\u0431\u043E\u0440\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0445 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043E\u0431 \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445. \u0414\u0430\u043D\u043D\u044B\u0435 \u0432\u0430\u0448\u0435\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0442\u0443\u0434\u0430\n        \u043D\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u044E\u0442\u0441\u044F.</li>\n        <li><b>OpenStreetMap</b> \u043E\u0442\u0434\u0430\u0451\u0442 \u043A\u0430\u0440\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0443\u044E \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u0443; \u0437\u0430\u043F\u0440\u043E\u0441 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442\n        \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0442\u0430\u043D\u0434\u0430\u0440\u0442\u043D\u044B\u0435 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0442\u0430\u0439\u043B\u043E\u0432.</li>\n    </ul>\n\n    <h2>5. \u0427\u0442\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u0442\u0441\u044F \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435</h2>\n    <p>\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u043D\u0430 \u0432\u0430\u0448\u0435\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F: \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u0430\u044F \u0442\u0435\u043C\u0430, \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0433\u043E\u0440\u043E\u0434,\n    \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432 \u0438 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u044B\u0435 \u0444\u043B\u0430\u0433\u0438. \u042D\u0442\u043E \u043D\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u0451\u0442\u0441\u044F \u0442\u0440\u0435\u0442\u044C\u0438\u043C \u043B\u0438\u0446\u0430\u043C \u0438\n    \u043E\u0447\u0438\u0449\u0430\u0435\u0442\u0441\u044F \u043A\u043D\u043E\u043F\u043A\u043E\u0439 \xAB\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0432\u0441\u0451\xBB \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435 \u0438\u043B\u0438 \u043E\u0447\u0438\u0441\u0442\u043A\u043E\u0439 \u0434\u0430\u043D\u043D\u044B\u0445 \u0441\u0430\u0439\u0442\u0430 \u0432\n    \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435.</p>\n\n    <h2>6. \u0421\u0440\u043E\u043A\u0438 \u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F</h2>\n    <p>\u0421\u043D\u0430\u043F\u0448\u043E\u0442\u044B \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u043D\u0435 \u0434\u043E\u043B\u044C\u0448\u0435 30 \u0434\u043D\u0435\u0439 \u0438 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E\u0431\n    \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445, \u0430 \u043D\u0435 \u043E \u043B\u044E\u0434\u044F\u0445. \u0423\u0447\u0451\u0442\u043D\u0430\u044F \u0437\u0430\u043F\u0438\u0441\u044C \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F, \u043F\u043E\u043A\u0430 \u0432\u044B \u0435\u044E \u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0435\u0441\u044C.\n    \u0416\u0443\u0440\u043D\u0430\u043B\u044B \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435 \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430.</p>\n\n    <h2>7. \u0412\u0430\u0448\u0438 \u043F\u0440\u0430\u0432\u0430</h2>\n    <p>\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043A\u043E\u043F\u0438\u044E \u0441\u0432\u043E\u0438\u0445 \u0434\u0430\u043D\u043D\u044B\u0445, \u0438\u0441\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430,\n    \u043D\u0430\u043F\u0438\u0441\u0430\u0432 \u043D\u0430 <a href="mailto:tech@tim2030.by">tech@tim2030.by</a>. \u0423\u0434\u0430\u043B\u0435\u043D\u0438\u0435\n    \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0443\u0434\u0430\u043B\u044F\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u0443\u044E \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432. \u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E\n    \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u043C\u043E\u0436\u043D\u043E \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u0441\u0430\u043C\u043E\u0441\u0442\u043E\u044F\u0442\u0435\u043B\u044C\u043D\u043E \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435.</p>\n\n    <h2>8. \u0414\u0435\u0442\u0438</h2>\n    <p>\u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u043F\u0440\u0435\u0434\u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D \u0434\u043B\u044F \u0434\u0435\u0442\u0435\u0439 \u043C\u043B\u0430\u0434\u0448\u0435 14 \u043B\u0435\u0442, \u0438 \u043C\u044B \u0441\u043E\u0437\u043D\u0430\u0442\u0435\u043B\u044C\u043D\u043E \u043D\u0435\n    \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u043C \u0438\u0445 \u0434\u0430\u043D\u043D\u044B\u0435.</p>\n\n    <h2>9. \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u0438</h2>\n    <p>\u041F\u0440\u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0438 \u043F\u0440\u0430\u043A\u0442\u0438\u043A \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u044D\u0442\u043E\u0442 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0438 \u0434\u0430\u0442\u0430\n    \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438. \u0421\u0443\u0449\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u043E\u0442\u043C\u0435\u0447\u0430\u044E\u0442\u0441\u044F \u0432 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0435.</p>\n\n    <div class="doc-footer">\n        <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>\n        <a href="/privacy.html">\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</a>\n        <a href="/">\u041A\u0430\u0440\u0442\u0430</a>\n    </div>\n</div>\n</body>\n</html>\n',
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "terms.html": {
    "body": '<!DOCTYPE html>\n<html lang="ru">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F. Atlas</title>\n    <link rel="icon" type="image/png" href="/favicon.png">\n    <link rel="stylesheet" href="/css/style.css?v=22">\n</head>\n<body class="doc-page">\n<script>\n    (function () {\n        var t = localStorage.getItem("qp_theme") || "dark";\n        document.body.setAttribute("data-theme", t);\n    })();\n<\/script>\n<div class="doc-wrap">\n    <div class="doc-head">\n        <span class="brand">Atlas</span>\n        <a href="/">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0443</a>\n    </div>\n\n    <h1>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</h1>\n    <p class="meta">\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u044F \u043E\u0442 7 \u0434\u0435\u043A\u0430\u0431\u0440\u044F 2026 \u0433\u043E\u0434\u0430</p>\n\n    <p>\u042D\u0442\u043E\u0442 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u043E\u043F\u0438\u0441\u044B\u0432\u0430\u0435\u0442 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u0440\u0430\u0431\u043E\u0442\u044B \u0441 \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C Atlas (\u0434\u0430\u043B\u0435\u0435 \xAB\u0441\u0435\u0440\u0432\u0438\u0441\xBB),\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u043C \u043F\u043E \u0430\u0434\u0440\u0435\u0441\u0443 portrait.tgmg.workers.dev \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u043C \u0441 \u043D\u0438\u043C \u0434\u043E\u043C\u0435\u043D\u0430\u043C.\n    \u041E\u0442\u043A\u0440\u044B\u0432\u0430\u044F \u0441\u0430\u0439\u0442 \u0438\u043B\u0438 \u043D\u0430\u0436\u0438\u043C\u0430\u044F \xAB\u0410\u043D\u0430\u043B\u0438\u0437\xBB, \u0432\u044B \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442\u0435 \u044D\u0442\u0438 \u0443\u0441\u043B\u043E\u0432\u0438\u044F.</p>\n\n    <h2>1. \u0427\u0442\u043E \u0434\u0435\u043B\u0430\u0435\u0442 \u0441\u0435\u0440\u0432\u0438\u0441</h2>\n    <p>Atlas \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u0442 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0435 (\u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0438,\n    \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F, \u0442\u043E\u0447\u043A\u0438 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0430) \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u0432\u0430\u043C\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u043A\u0430\u0440\u0442\u044B \u0438 \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442\n    \u0441\u0432\u043E\u0434\u043A\u0443: \u043F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432, \u0441\u043E\u0441\u0442\u0430\u0432 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439, \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438, \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B,\n    \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u043F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0435\u0433\u043E \u043D\u0430\u0431\u043B\u044E\u0434\u0435\u043D\u0438\u044F \u0442\u043E\u0433\u043E \u0436\u0435 \u0440\u0430\u0439\u043E\u043D\u0430.</p>\n    <p>\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u0434\u0430\u043D\u043D\u044B\u0445: \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u044B \u043A\u0430\u0440\u0442 (\u0441\u0435\u0440\u0432\u0438\u0441 Apify) \u0438 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435\n    OpenStreetMap. \u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u043A\u0430\u0440\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u043C \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C, \u043D\u0435 \u0437\u0430\u043C\u0435\u043D\u044F\u0435\u0442\n    \u043E\u0444\u0438\u0446\u0438\u0430\u043B\u044C\u043D\u044B\u0435 \u0441\u043F\u0440\u0430\u0432\u043E\u0447\u043D\u0438\u043A\u0438 \u0438 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442 \u044E\u0440\u0438\u0434\u0438\u0447\u0435\u0441\u043A\u0438 \u0437\u043D\u0430\u0447\u0438\u043C\u044B\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F\n    \u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0439.</p>\n\n    <h2>2. \u0410\u043A\u043A\u0430\u0443\u043D\u0442</h2>\n    <p>\u0427\u0430\u0441\u0442\u044C \u0444\u0443\u043D\u043A\u0446\u0438\u0439 (\u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u0430, \u043F\u0440\u0435\u043C\u0438\u0443\u043C-\u0440\u0430\u0437\u0431\u043E\u0440, \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u043E\u0431 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F\u0445)\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u043F\u043E\u0441\u043B\u0435 \u0432\u0445\u043E\u0434\u0430 \u043F\u043E email \u0438\u043B\u0438 \u0447\u0435\u0440\u0435\u0437 \u0432\u043D\u0435\u0448\u043D\u0438\u0439 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438.\n    \u0412\u044B \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442\u0435 \u0437\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u043D\u043E\u0441\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044F \u0438 \u0437\u0430 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F, \u0441\u043E\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u044B\u0435 \u043F\u043E\u0434 \u0432\u0430\u0448\u0438\u043C\n    \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u043C. \u041E\u0434\u0438\u043D \u0447\u0435\u043B\u043E\u0432\u0435\u043A \u043C\u043E\u0436\u0435\u0442 \u0438\u043C\u0435\u0442\u044C \u043E\u0434\u0438\u043D \u0430\u043A\u043A\u0430\u0443\u043D\u0442; \u043F\u0435\u0440\u0435\u0434\u0430\u0432\u0430\u0442\u044C \u0435\u0433\u043E \u0442\u0440\u0435\u0442\u044C\u0438\u043C\n    \u043B\u0438\u0446\u0430\u043C \u043D\u0435\u043B\u044C\u0437\u044F.</p>\n\n    <h2>3. \u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u043E\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435</h2>\n    <ul>\n        <li>\u0410\u043D\u0430\u043B\u0438\u0437 \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0434\u043B\u044F \u043B\u0438\u0447\u043D\u044B\u0445 \u0437\u0430\u0434\u0430\u0447, \u0438\u0441\u0441\u043B\u0435\u0434\u043E\u0432\u0430\u043D\u0438\u0439, \u043E\u0446\u0435\u043D\u043A\u0438 \u043B\u043E\u043A\u0430\u0446\u0438\u0438 \u0434\u043B\u044F \u0431\u0438\u0437\u043D\u0435\u0441\u0430.</li>\n        <li>\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u044B\u0433\u0440\u0443\u0437\u043E\u043A \u0438 \u043E\u0442\u0447\u0451\u0442\u043E\u0432 \u0441\u043E \u0441\u0441\u044B\u043B\u043A\u043E\u0439 \u043D\u0430 \u0441\u0435\u0440\u0432\u0438\u0441.</li>\n    </ul>\n    <p>\u0417\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E: \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E \u0432\u044B\u0433\u0440\u0443\u0436\u0430\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435 \u0432 \u043E\u0431\u0445\u043E\u0434 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430,\n    \u0441\u043E\u0437\u0434\u0430\u0432\u0430\u0442\u044C \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0445 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u0432 \u0434\u043B\u044F \u043E\u0431\u0445\u043E\u0434\u0430 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0439, \u043F\u0435\u0440\u0435\u043F\u0440\u043E\u0434\u0430\u0432\u0430\u0442\u044C\n    \u0434\u043E\u0441\u0442\u0443\u043F, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u0441\u0435\u0440\u0432\u0438\u0441 \u0434\u043B\u044F \u043C\u0430\u0441\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u0431\u043E\u0440\u0430 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u043B\u044C\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445,\n    \u043F\u044B\u0442\u0430\u0442\u044C\u0441\u044F \u043D\u0430\u0440\u0443\u0448\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u0438\u043B\u0438 \u043E\u0431\u043E\u0439\u0442\u0438 \u043B\u0438\u043C\u0438\u0442\u044B.</p>\n\n    <h2>4. \u041B\u0438\u043C\u0438\u0442\u044B \u0438 \u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u0444\u0443\u043D\u043A\u0446\u0438\u0438</h2>\n    <p>\u0411\u0435\u0437 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u043D\u043E\u0435 \u0447\u0438\u0441\u043B\u043E \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432. \u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437\n    \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0435\u0442 \u043F\u043E\u043B\u043D\u043E\u0446\u0435\u043D\u043D\u044B\u0439 \u0441\u0431\u043E\u0440 \u0434\u0430\u043D\u043D\u044B\u0445 \u0438 \u043C\u043E\u0436\u0435\u0442 \u0442\u0430\u0440\u0438\u0444\u0438\u0446\u0438\u0440\u043E\u0432\u0430\u0442\u044C\u0441\u044F \u043D\u0430 \u044D\u0442\u0430\u043F\u0435\n    \u043A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u043E\u0433\u043E \u0437\u0430\u043F\u0443\u0441\u043A\u0430; \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u044B\u0435 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u0432 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0435 \u0434\u043E\n    \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0437\u0430\u043F\u0443\u0441\u043A\u0430. \u041B\u0438\u043C\u0438\u0442\u044B \u043C\u043E\u0433\u0443\u0442 \u043C\u0435\u043D\u044F\u0442\u044C\u0441\u044F, \u0447\u0442\u043E\u0431\u044B \u0441\u0435\u0440\u0432\u0438\u0441 \u043E\u0441\u0442\u0430\u0432\u0430\u043B\u0441\u044F\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u043C.</p>\n\n    <h2>5. \u0422\u043E\u0447\u043D\u043E\u0441\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0445</h2>\n    <p>\u0421\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445 \u043C\u0435\u043D\u044F\u044E\u0442\u0441\u044F \u043F\u043E\u0441\u0442\u043E\u044F\u043D\u043D\u043E: \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0438 \u043E\u0442\u043A\u0440\u044B\u0432\u0430\u044E\u0442\u0441\u044F,\n    \u0437\u0430\u043A\u0440\u044B\u0432\u0430\u044E\u0442\u0441\u044F, \u043C\u0435\u043D\u044F\u044E\u0442 \u0447\u0430\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B. \u0414\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043C\u0435\u0447\u0435\u043D\u044B \u0432\u043E\u0437\u0440\u0430\u0441\u0442\u043E\u043C (\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0432\u0440\u0435\u043C\u0435\u043D\u0438\n    \u043F\u0440\u043E\u0448\u043B\u043E \u0441 \u043C\u043E\u043C\u0435\u043D\u0442\u0430 \u0441\u0431\u043E\u0440\u0430), \u043D\u043E \u043D\u0435 \u0433\u0430\u0440\u0430\u043D\u0442\u0438\u0440\u0443\u0435\u0442\u0441\u044F \u0438\u0445 \u043F\u043E\u043B\u043D\u043E\u0442\u0430 \u0438 \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C.\n    \u0420\u0435\u0448\u0435\u043D\u0438\u044F, \u0432\u043B\u0438\u044F\u044E\u0449\u0438\u0435 \u043D\u0430 \u0434\u0435\u043D\u044C\u0433\u0438, \u0437\u0434\u043E\u0440\u043E\u0432\u044C\u0435 \u0438\u043B\u0438 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u044C, \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0439\u0442\u0435 \u043D\u0430\n    \u043E\u0441\u043D\u043E\u0432\u0430\u043D\u0438\u0438 \u043F\u0435\u0440\u0432\u0438\u0447\u043D\u044B\u0445 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432.</p>\n\n    <h2>6. \u0418\u043D\u0442\u0435\u043B\u043B\u0435\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u0430\u044F \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u044C</h2>\n    <p>\u0418\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441, \u0442\u0435\u043A\u0441\u0442\u044B \u0438 \u043A\u043E\u0434 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u043F\u0440\u0438\u043D\u0430\u0434\u043B\u0435\u0436\u0430\u0442 \u0435\u0433\u043E \u0430\u0432\u0442\u043E\u0440\u0443. \u0414\u0430\u043D\u043D\u044B\u0435 \u043E\u0431\n    \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F \u0443 \u0438\u0445 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u0438 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u044E\u0442\u0441\u044F \u0432 \u0440\u0430\u043C\u043A\u0430\u0445 \u0438\u0445 \u0443\u0441\u043B\u043E\u0432\u0438\u0439.\n    \u041E\u0442\u0447\u0451\u0442\u044B, \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u0432\u044B \u0441\u0444\u043E\u0440\u043C\u0438\u0440\u043E\u0432\u0430\u043B\u0438, \u0432\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u043E.</p>\n\n    <h2>7. \u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u0438</h2>\n    <p>\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0440\u0435\u0434\u043E\u0441\u0442\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \xAB\u043A\u0430\u043A \u0435\u0441\u0442\u044C\xBB. \u0412 \u043F\u0440\u0435\u0434\u0435\u043B\u0430\u0445, \u0434\u043E\u043F\u0443\u0441\u043A\u0430\u0435\u043C\u044B\u0445 \u0437\u0430\u043A\u043E\u043D\u043E\u043C,\n    \u0430\u0432\u0442\u043E\u0440 \u043D\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u0437\u0430 \u0443\u043F\u0443\u0449\u0435\u043D\u043D\u0443\u044E \u0432\u044B\u0433\u043E\u0434\u0443, \u0443\u0431\u044B\u0442\u043A\u0438 \u0438\u043B\u0438 \u0440\u0435\u0448\u0435\u043D\u0438\u044F, \u043F\u0440\u0438\u043D\u044F\u0442\u044B\u0435 \u043D\u0430\n    \u043E\u0441\u043D\u043E\u0432\u0430\u043D\u0438\u0438 \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445, \u0430 \u0442\u0430\u043A\u0436\u0435 \u0437\u0430 \u043F\u0435\u0440\u0435\u0440\u044B\u0432\u044B \u0432 \u0440\u0430\u0431\u043E\u0442\u0435 \u0438\u0437-\u0437\u0430 \u0441\u0431\u043E\u0435\u0432\n    \u0443 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u0434\u0430\u043D\u043D\u044B\u0445, \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430 \u0438\u043B\u0438 \u0441\u0435\u0442\u0438.</p>\n\n    <h2>8. \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0443\u0441\u043B\u043E\u0432\u0438\u0439</h2>\n    <p>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u043C\u043E\u0433\u0443\u0442 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0442\u044C\u0441\u044F. \u0414\u0430\u0442\u0430 \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0432 \u043D\u0430\u0447\u0430\u043B\u0435 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430.\n    \u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C \u043F\u043E\u0441\u043B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439, \u0432\u044B \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442\u0435 \u043D\u043E\u0432\u0443\u044E\n    \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u044E.</p>\n\n    <h2>9. \u041A\u043E\u043D\u0442\u0430\u043A\u0442\u044B</h2>\n    <p>\u0412\u043E\u043F\u0440\u043E\u0441\u044B \u043F\u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u0438 \u043F\u043E \u044D\u0442\u0438\u043C \u0443\u0441\u043B\u043E\u0432\u0438\u044F\u043C: <a href="mailto:tech@tim2030.by">tech@tim2030.by</a>.</p>\n\n    <div class="doc-footer">\n        <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>\n        <a href="/privacy.html">\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</a>\n        <a href="/">\u041A\u0430\u0440\u0442\u0430</a>\n    </div>\n</div>\n</body>\n</html>\n',
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  }
};

// worker/standalone.ts
var TYPES = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  png: "image/png",
  svg: "image/svg+xml",
  json: "application/json; charset=utf-8",
  ico: "image/x-icon",
  txt: "text/plain; charset=utf-8"
};
function decode(asset) {
  if (asset.encoding === "utf8") return new TextEncoder().encode(asset.body);
  const bin = atob(asset.body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function inlineAssets() {
  return {
    async fetch(req) {
      const url = new URL(req.url);
      let path = decodeURIComponent(url.pathname);
      if (path === "/" || path === "") path = "/index.html";
      const key = path.replace(/^\//, "");
      const asset = INLINE_ASSETS[key] || INLINE_ASSETS[path];
      if (asset) {
        return new Response(decode(asset), {
          headers: { "content-type": asset.type || TYPES[key.split(".").pop() || "html"] || "application/octet-stream" }
        });
      }
      const index = INLINE_ASSETS["index.html"];
      if (index) {
        return new Response(decode(index), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" }
        });
      }
      return new Response("assets not found", { status: 404 });
    }
  };
}
var standalone_default = {
  async fetch(request, env, ctx) {
    const e = env.ASSETS ? env : { ...env, ASSETS: inlineAssets() };
    return index_default.fetch(request, e, ctx);
  },
  async scheduled(controller, env, ctx) {
    const e = env.ASSETS ? env : { ...env, ASSETS: inlineAssets() };
    return index_default.scheduled(controller, e, ctx);
  }
};
export {
  standalone_default as default
};
