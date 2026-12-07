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
    const sig = b64urlDecode(parts[2]);
    const sigBuffer = sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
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

// worker/districts.ts
var CELL_DEG = 25e-4;
var MAX_CELLS = 36;
var MIN_PLACES = 3;
function cellLabel(lat, lon, bbox) {
  const midLat = (bbox.north + bbox.south) / 2;
  const midLon = (bbox.east + bbox.west) / 2;
  const dLat = (lat - midLat) / Math.max(1e-4, (bbox.north - bbox.south) / 2);
  const dLon = (lon - midLon) / Math.max(1e-4, (bbox.east - bbox.west) / 2);
  const edge = Math.max(Math.abs(dLat), Math.abs(dLon));
  if (edge < 0.3) return "\u0446\u0435\u043D\u0442\u0440 \u043E\u0431\u043B\u0430\u0441\u0442\u0438";
  if (edge < 0.7) return "\u0431\u043B\u0438\u0436\u0435 \u043A \u0446\u0435\u043D\u0442\u0440\u0443";
  const vertical = dLat > 0 ? "\u0441\u0435\u0432\u0435\u0440\u043D\u0430\u044F \u043E\u043A\u0440\u0430\u0438\u043D\u0430" : "\u044E\u0436\u043D\u0430\u044F \u043E\u043A\u0440\u0430\u0438\u043D\u0430";
  const horizontal = dLon > 0 ? "\u0432\u043E\u0441\u0442\u043E\u0447\u043D\u0430\u044F \u043E\u043A\u0440\u0430\u0438\u043D\u0430" : "\u0437\u0430\u043F\u0430\u0434\u043D\u0430\u044F \u043E\u043A\u0440\u0430\u0438\u043D\u0430";
  if (Math.abs(dLat) - Math.abs(dLon) > 0.35) return vertical;
  if (Math.abs(dLon) - Math.abs(dLat) > 0.35) return horizontal;
  return "\u0443\u0433\u043E\u043B \u043E\u0431\u043B\u0430\u0441\u0442\u0438";
}
function cellPriority(label) {
  if (label === "\u0446\u0435\u043D\u0442\u0440 \u043E\u0431\u043B\u0430\u0441\u0442\u0438") return 0;
  if (label === "\u0431\u043B\u0438\u0436\u0435 \u043A \u0446\u0435\u043D\u0442\u0440\u0443") return 1;
  if (label === "\u0443\u0433\u043E\u043B \u043E\u0431\u043B\u0430\u0441\u0442\u0438") return 3;
  return 2;
}
function placesInCell(places, cell) {
  return places.filter(
    (p) => p.lat >= cell.south && p.lat <= cell.north && p.lon >= cell.west && p.lon <= cell.east
  );
}
async function buildDistrictReport(env, bbox) {
  const key = snapshotKey(bbox);
  const snap = await readSnapshot(env, key);
  const base = {
    bbox: bboxToString(bbox),
    city: snap?.city || "",
    source: snap?.source || "\u043D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445",
    as_of: snap?.as_of || 0,
    age_min: snap ? Math.max(0, Math.round((Date.now() - snap.as_of) / 6e4)) : 0,
    total_places: 0,
    cells: [],
    summary: { best: null, quietest: null, count: 0, area_name: snap?.city || "" },
    hints: [],
    note: ""
  };
  if (!snap) {
    base.note = "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u0435 \u0430\u043D\u0430\u043B\u0438\u0437 \u043E\u0431\u043B\u0430\u0441\u0442\u0438: \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0441\u0447\u0438\u0442\u0430\u044E\u0442\u0441\u044F \u043F\u043E \u0443\u0436\u0435 \u0441\u043E\u0431\u0440\u0430\u043D\u043D\u044B\u043C \u0434\u0430\u043D\u043D\u044B\u043C, \u0431\u0435\u0437 \u043D\u043E\u0432\u043E\u0433\u043E \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u0430.";
    return base;
  }
  const places = snap.places.map((p) => ({
    id: p.id,
    name: p.name || "",
    lat: p.lat,
    lon: p.lon,
    category: p.category,
    types: p.types || [],
    rating: p.rating || 0,
    reviews_count: p.reviews || 0,
    status: p.status || "OPERATIONAL",
    open_now: p.open_now ?? null,
    price_level: null,
    address: "",
    source: snap.source === "google" || snap.source === "osm" ? snap.source : "apify",
    fetched_at: snap.as_of
  }));
  base.total_places = places.length;
  const width = Math.max(1, Math.round((bbox.east - bbox.west) / CELL_DEG));
  const height = Math.max(1, Math.round((bbox.north - bbox.south) / CELL_DEG));
  let cols = Math.min(width, MAX_CELLS);
  let rows = Math.min(height, Math.max(1, Math.floor(MAX_CELLS / Math.max(cols, 1))));
  if (cols * rows > MAX_CELLS) rows = Math.max(1, Math.floor(MAX_CELLS / cols));
  cols = Math.max(1, Math.min(cols, MAX_CELLS));
  rows = Math.max(1, Math.min(rows, MAX_CELLS));
  const stepLon = (bbox.east - bbox.west) / cols;
  const stepLat = (bbox.north - bbox.south) / rows;
  const wholeArea = calculateScores(places, bbox, snap.source === "google");
  const areaCategoryAvg = {};
  const areaCats = countCategories(places);
  const areaTotal = Math.max(1, places.filter((p) => p.status !== "CLOSED_PERMANENTLY").length);
  Object.entries(areaCats).forEach(([name, n]) => {
    areaCategoryAvg[name] = n / areaTotal * 100;
  });
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = {
        south: bbox.south + r * stepLat,
        north: bbox.south + (r + 1) * stepLat,
        west: bbox.west + c * stepLon,
        east: bbox.west + (c + 1) * stepLon
      };
      const inside = placesInCell(places, cell);
      if (inside.length < MIN_PLACES) continue;
      const scores = calculateScores(inside, cell, snap.source === "google");
      const cats = countCategories(inside.filter((p) => p.status !== "CLOSED_PERMANENTLY"));
      const closed = inside.filter((p) => p.status === "CLOSED_PERMANENTLY").length;
      const totalAlive = Math.max(1, inside.filter((p) => p.status !== "CLOSED_PERMANENTLY").length);
      const gaps = Object.entries(areaCategoryAvg).filter(([name, share]) => share >= 8 && !(cats[name] || 0)).map(([name]) => name).slice(0, 3);
      const strong = Object.entries(cats).map(([name, n]) => ({ name, share: n / totalAlive * 100 })).filter((x) => areaCategoryAvg[x.name] && x.share >= areaCategoryAvg[x.name] * 1.5).sort((a, b) => b.share - a.share).slice(0, 2).map((x) => x.name);
      const centerLat = (cell.south + cell.north) / 2;
      const centerLon = (cell.west + cell.east) / 2;
      let verdict = "\u043E\u0431\u044B\u0447\u043D\u044B\u0439 \u043A\u0432\u0430\u0440\u0442\u0430\u043B, \u043F\u043E\u0445\u043E\u0436 \u043D\u0430 \u0441\u043E\u0441\u0435\u0434\u043D\u0438\u0435";
      if (scores.overall >= wholeArea.overall + 8) verdict = "\u0437\u0430\u043C\u0435\u0442\u043D\u043E \u0436\u0438\u0432\u0435\u0435 \u0441\u0440\u0435\u0434\u043D\u0435\u0433\u043E \u043F\u043E \u043E\u0431\u043B\u0430\u0441\u0442\u0438";
      else if (scores.overall <= wholeArea.overall - 8) verdict = "\u0441\u043F\u043E\u043A\u043E\u0439\u043D\u0435\u0435 \u0441\u0440\u0435\u0434\u043D\u0435\u0433\u043E, \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u044B \u043C\u0435\u043D\u044C\u0448\u0435";
      if (closed >= Math.max(2, totalAlive * 0.3)) verdict = "\u043C\u043D\u043E\u0433\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u044B\u0445 \u0442\u043E\u0447\u0435\u043A, \u0441\u0442\u043E\u0438\u0442 \u043F\u0440\u0438\u0441\u043C\u043E\u0442\u0440\u0435\u0442\u044C\u0441\u044F";
      cells.push({
        id: `${r}-${c}`,
        label: cellLabel(centerLat, centerLon, bbox),
        bbox: bboxToString(cell),
        center: { lat: centerLat, lon: centerLon },
        area_km2: Math.round(bboxAreaKm2(cell) * 1e3) / 1e3,
        places: inside.length,
        poi_density: scores.poi_density,
        avg_rating: scores.avg_rating,
        closed_permanently: closed,
        index: scores.overall,
        categories: cats,
        gaps,
        strong,
        verdict
      });
    }
  }
  cells.sort((a, b) => {
    const p = cellPriority(a.label) - cellPriority(b.label);
    return p !== 0 ? p : b.index - a.index;
  });
  const best = cells[0]?.label || null;
  const quietest = cells.length ? [...cells].sort((a, b) => a.index - b.index)[0].label : null;
  base.cells = cells;
  base.summary = {
    best,
    quietest,
    count: cells.length,
    area_name: snap.city || ""
  };
  base.hints = [];
  if (cells.length) {
    base.hints.push(
      cells.length < 4 ? "\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u043C\u0430\u043B\u0435\u043D\u044C\u043A\u0430\u044F: \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u0441\u043E\u0441\u0435\u0434\u043D\u0438\u0435 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044B, \u0432\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0442\u0435\u0440\u0440\u0438\u0442\u043E\u0440\u0438\u044E \u043F\u043E\u0448\u0438\u0440\u0435." : "\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0441\u0447\u0438\u0442\u0430\u044E\u0442\u0441\u044F \u043F\u043E \u0441\u0435\u0442\u043A\u0435 \u043E\u043A\u043E\u043B\u043E 250 \u043C: \u044D\u0442\u043E 2\u20133 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u0438\u0445 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430 \u0432 \u043A\u043B\u0435\u0442\u043A\u0435."
    );
    base.hints.push("\u0421\u0440\u0430\u0432\u043D\u0438\u0442\u044C \u0434\u0432\u0430 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430 \u0438 \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u0430\u0441\u043F\u043E\u0440\u0442 \u0440\u0430\u0439\u043E\u043D\u0430 \u043C\u043E\u0436\u043D\u043E \u0432 \u043E\u0442\u0447\u0451\u0442\u0435.");
    if (cells.some((c) => c.closed_permanently > 0)) {
      base.hints.push("\u0412 \u043A\u043B\u0435\u0442\u043A\u0430\u0445, \u0433\u0434\u0435 \u043C\u043D\u043E\u0433\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u044B\u0445 \u0442\u043E\u0447\u0435\u043A, \u0441\u043C\u043E\u0442\u0440\u0438\u0442\u0435 \u0440\u0430\u0437\u0434\u0435\u043B \xAB\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB.");
    }
  } else {
    base.note = "\u0412 \u044D\u0442\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u0430\u043B\u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439, \u0447\u0442\u043E\u0431\u044B \u0434\u0435\u043B\u0438\u0442\u044C \u0435\u0451 \u043D\u0430 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044B. \u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0440\u0430\u0439\u043E\u043D \u0448\u0438\u0440\u0435.";
  }
  return base;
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
  if (path === "/api/districts") {
    const bbox = parseBbox(url.searchParams.get("bbox") || "");
    if (!bbox) return fail(400, "bbox \u043D\u0435 \u0440\u0430\u0437\u043E\u0431\u0440\u0430\u043D: \u043D\u0443\u0436\u0435\u043D \u0444\u043E\u0440\u043C\u0430\u0442 south,west,north,east");
    try {
      const report = await buildDistrictReport(env, bbox);
      return json(report);
    } catch (e) {
      return fail(500, `\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u043D\u0435 \u043F\u043E\u0441\u0447\u0438\u0442\u0430\u043B\u0438\u0441\u044C: ${String(e?.message || e)}`);
    }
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
    "body": "H4sIAAAAAAACA819a28j13nwd/2K82YReGWQNEmREkUhL7pvkyIBEruo86Fp0Q9DciTOu8MZdmYo7cYQsJfENrBu1w5aoHBgt3UvKJB+4F7k1UorLdBfcOYvvL/kxfOcy5zbDIeS7NaJvUvyzJlzee7Xd8lHZOYlB0E0JO09MvcmkyA6wL+P4nvNNPg1fhzFycRPmqP43h453tgYJnGckY82CCHkvXcJ/Tx/RM/pMn84JPmj/Av6lp7nT+hrQl/kD+gy/w09zR8Rekros/wxfUOX9AVdtgj9mr6kp/SC0CU9yz+mJ/Qif0Ru0xf0HL6my80GoRf0lJ7BAHpJXxOYjr7MH9MX9LRF3n0PV9Bsjrzx3YMkXkSTIYnvhuPp7Xar2+uTdqvdHpCd/uYeH7gfJ745cHdLDBy05cAguluM2OoMYER3m/T66ojm/oEyTR+n6aizjL1EXdGAvWhXXREMaU7jQz+x3tdRx83juT6ou+uYbZ4EMy+5X4za7sKg3QHpdc1BzsPo7OKbu2S7bY1P4/3MOTN5j7RbnZ58IPXHcTTR1rHluo3ZIvMndcZoB73T7vM1Kiftjcd+pKxuq2+d4MRPs2QxzoJDX9kFrHyrT7qDYvWL8dhPU3OnO6TTL9535CURYoZcVQ+Pg+wUEzGkKYb0etaagmi+UFbd61ojEv0t7CUKGKbBxB95KlxsW3ABKPqP+YP8KX2TP6EnBPHnPH8y5PhET/PH+UNCLwU+nhL6ll7mn+SP4K8X+WN6Tk/oc0RBiXSJNwkW6ZB05vf2No43Nkbx5P5fTrzMa2ZTf+b/6AdhcDDNfvBXCp34okD/IaD2CaHP6AmSjqcNQpeSesAX1eitYG23Er27Alp2SrCbo+V1sXu3j0jb3lYX5MLu3Y6YqluO3bt40+2+NshE7h4M6pBeuxZq725bO3BjtpyW4XW3Cq937UswsLpshHa8vV37kkyUHgwk3ndLcWwg5hmU4diOY4iOZH22/W45ju1ySrXDlnK8sXFrFo+C0G/OvcgPm6MsIh+RSZDOQ+/+kERx5APfFIOmXjQJ/aoRAAyhd9815I9m/iTwyO2Zd695FEyy6ZDsdtvze5scz8pfsh/6yL6PNzY2ABv/mZ7lD/In9Dld0hP6huS/AcSjL8gHH/6CeFmWBKNFFsQRIGIr9L390M+ayvfN/dA7aBQ/jeMoS+JQHULSwwO+Lm0j5H8Fs3mcZF6U4fHBcv6VntLz/LP8ESyKANPPH+SPyP978Hckf0jf5E/pi/wTEBLoKRAOEAguYDDIHfkjugSylT/NH8Av+M0pLBxm/ib/gr4BgSJ/ioSNvqTn9JJ+C+8AiQWe/ZbNie+kSzgCFD4uCYoiz+kJ/nCaP6CXeGAXfL7bSMFeEfo8f0Qv8ecX8NRbOfI1fQlP0+WmdpCZABd+PvtBmAEkB9Ghn2S3O5tkuvCbSZx5mX+7M2hP/INNMkqApkZ+mgIUdjcJnrmXZogfmyT1skUCD7RbfQTMUqK8ch3KVDvae3Z7m/LOPsfbeEOX+cf0lJ9u/pQ+R35xgV/lj5B9PIOjBQr/gJ7mD+UhnjI635ok3lEzi+Nw5CV8IfM4DQCGhsQbpXG4yHyGj6M4y+LZkGx1gfHAN6EP5Kvf/iH7mCVelO7HyWzI/hp6mf/nt5v99g85Rv+6GUQT/96QdLrt9p4OnYgk+NWBNx+STlu8RIrG8BXp9MT3KnM69JLbjOhvirUy8tSZ3yNpHAYTPoR9rw2S/JSNYJ/YSRvHM1pkWRyJUxLLGsCqtuWqKuesvzRrc8U3fMg4DuNE/FrwHf7rfhxloEX4Q9LZEovDL498gES4Nn4F40WSwkzzOIgyPym9Fy8MDqJmkPmzdEiARYixeGHbXBpxnllrlEXN/SAK0ik/PnuDnCe6dseEAv3WtAHFs6U0FkkVvaAvOam5QEUpf0y/BTomPio4Q37OEJX8OPGONAqCG/TGgCNpHSILtEAgOdzAvjcLwvtD8s5P/fDQz4KxR973F/47DSK/aJA7SeCFDZJ6UdpM/STYvyHAAA63H8ZHQzINJhM/Yt9OOVB02u3DqQ1BEumaR/7obpA12Y+zOM6miARelAVeGHipP2Fs2ZvPbRaov4VwLgqfjlC9hYv7ii7pc3oKoqqgbd/SU/o8/wJU2eck/5Qu6Vt6Rk+GppJacAv88jz/DBgJ/AC85xy50xPgaUyoXqIi25r6HsBT5B2ad8kW7QJ7BvKSDjJFvsnIYWcwv7cnvkrYhr1FFmvQy4eWkABBXMSwLsOtVuQdMhEHp+LHh+RYHi37JGgMk11UmEHCPPcSH2DTghYhIG7uVROyOjTDfXD/d5Fmwf59lFlQyhSEpNhey0NdkXzkAHYmm8ICyoCcKOfUCsbkIwlmO+o5sU/HG61R4kWT5sxL7urH2u2pw9mnMtJdQbrkT9c7HRMh8ZY1cr7Tbu+R0M8yP2mmc2/MrEmtvkb7BeVZBM1ZHMUwzm+Qd/44XiSBn5D3/aN3GkT+wgVsLwChGlY9JB1rH/Df5iRI/DGTGcZxuJhFe2QWREJMbiNy32KIxk9ZHGyfHexqXt4U4kcl36xxyDr3biPvhj9wIbibdJqgotpGqOT0AVDRpmjlxIFdUfF8FmShr3IBhbTqN7ntuslOS1KbzL+XNRVZazGf+8nYS/0KrFA2MvImB74pxHTn98igAPFK+aWMc6M2a6Kmjho2AkndD7TDbod0d3ZQ++065Ji286iuA93iTJBMX+V2N1qp7yXjKVhoyUeK6Jz4oQdUTHK57gCXX4jA7Xa7gwDCZwjGhWxpS+BEYQUki+dM7HaK3L9SRW5B/DRqxj6VUP6N441bYkmgwetksdOG10pu06sJMytk3muJNRoydxGZt7Y1sqfIwSReZGEQ+Zw3mpsd7sfjRQqsp0rKJMVTiZ8uwiytuDi8rB5ePrvD9h7hYkG7FKOYWWpz7wYUGQIGi0I8wIUIIbB5X5VNNNhkxE+IvExP1UaoUi5RhmbxvFFouYxqq4927UfFDWQ+jHQofJa8Yd9rTS6BnAhV8mYWHxxIkiyEKQ1PtiqUTQs+b0DlrJDH6mpqa0td+mGg2Uji+rZGNLYZydMfaAHZaoYm/RRGs1IziGuWCQph15zEWsoojMd38d43Nm4tUj9pBtF+7JT1a6i5SGBU8AWd5e+Z/Z653i7zR6Bs5o/pWwIGL9BgnucP6Un+W9A3jtVF/G/yLl+I9AVak/8LfYbmL6bHgosu/1TY4t6gcedb9vIGQcfBJX2WP4HFMifDM1gQaEMk/wQsQDCCr8OBBrrawvWOW/Mk3gdrVZYEBwdShNO0HlMX4jMIq0DJFOVYdx1BpEQGsXXha4vkFkI6DqsGSm3cOoqTuyiVVEjaIFGLJ9vMaO3NwTeABl/lOZcUoojjW+22esB8KeX0El6j7EATANinauqoMgc4RS+IAACqnzJYBNtr6B/40aSC10rqv12wW/Z3yX567fYN2A9rgKeLjXE4afqHfpSlQgZBswwI+tl9UNl2+5z1wmZL9YYKYbhCQahQEMsMARyhxdFyjBbLQ2yxJWdFSFYX3eE6kfZwOveidWTvvj7JBCIiBHQOVPRyKTQoNWsPt6bBwdQJjkF0d9McPAsmzrHcL22ND+Mj53jlgAG6Ex9OyCCLJaqxhEFBfcZx2GQT7BmYUeC/Q7Hl75QOq2oJFg+uhsEflY8GsVWQLfVq+m333gyBp1qwVXCmz7gMdxgax8jonUoBt9k3hSdvZ7tdT9Sraf7QTK1SylZoAhIlhiUlhoeNW+k4TvyUuTZtBCkzvOjWB5wDKVup4Z2RvZvQNPTtVXrBtHWhHo1fwJF5YVi6VkRJjUIzIdHtLjg2p+UfQ2+EJ8qf0jzm4KdHC8RgUzlAY4JRcFA8rr+0eIa/xaLcnf9myq1uQVnXVolNsVzvNpfU7GhAly5G+hvYzlesFomNtK7M/CwJxmnzIEG6uw4KDPhi2BTNBAjxevZ9hw8SnX3tevKpQzhUFlNl5TYMasVzV+B1BmFRJhNYIOVGS6euNLLzWUZe0hwpEi4jrWJZJSxMBrSsdDRY7irj1fsBUAtTHq2cspjg0AsXLtmq67bJVjvWpHSNFjpAZISsITP27F3dAM89jVfiAxwJbv31Ihjfbf71wk+519I5y1ECz8B/9wqnLuIh+G85VDaI+qmZzlZ7dGuqY4bXan0HlJuoyp0GEVj+mldQ9jQXt7p921y1bcq8iAKa8qRPgSdYzLItlQULIvXnhpMg9UahD3RRk4Tk2UQxwGAYH/mT4ha5/dNxaaprcAWs36R6tOvc8JbL6vedXCc7loNpnGZrHYpTVL2ZI+nDkXSdMOBgKmwD42kwN70623Ke78REr+jLZUy9/voFQqWHB5zCCEjVDSgORwYQyfHUywpbyHcu6a6hBUj2qtpvDDt8EYxxvNFSt9LUnKYFqelKpLlh72jBNmpyxSvKrSAlzr3kLnd71fZTqT6Y1qGfpHBIqktTs0oyrcsym1ThsbkVxoysXeyVBFPpAT4f/gn5RRzFNk/HO575aeod+MJ5JAGlSm+Udta1tME2P3L+Rsw9KaJYOU+apQdNL02DFIxupThUW3QzIBYAk1F1i8wjGZd3Drp8YYdP/XB/yIXYzEsyto30oAlG9BuWPFartXITbt+itWQ/mlSqwQYcmBsr1WphXBh7sKpaF2XIKN1S9C73CXO6hF5S5u22rZwSIlCJW4cUqQz5VvEiEzNW2GZu0oQx0A6qXBOq4WAu9rOOezma1Iz1WhFJuZZUXQtbLGfsdV2QcrP1WH2Q3W/O4gmER97yFtlUfhCuF/F5HEf7QTKTnxMfXAr8I95LdOCn8ucjLxvzySxr6H5wD6RoBOy2y5MvfQ9tpzPdPKNS0dTpfgSUh2Whpl1tp621OBVmkoORd7vdwP+1djbVlxVY7rAoFxvc+/58KQDypDswrLc9Jk0p/Kxg5VwJt08yvkemXd1A1W27TWAOQ9oK2wi+Il2MGkR53dwwh23VMIfpHi05NZealNl6PSXsVD7V1Z4ah3G60tDPEC1RsM42b0gK1F5PubDjUeuGdVrsalCiTfCtyvBsJ6fBh0tR0JpEBP7rSqsGdExOAzaJFIk9kZZHGRgGRtX4OeDCmjaRlnsg+KFLxNK02jQeB5KYaTYIl9XCAJ5BuUfEFgKvxXTrcVcJilfiP4VbBHUPPBg15m5l2G+txWuZCjcT8atRIot8OPx6k+AwmBhRGkMe5rpXO0J2DdFQvHE4HPlwew1SfOPtZ+jsl/v7wQ/2FHmuhrhIlC1xV7ER8IdDEFtKAxZdzvj64H7TQmZ9KtdzSpTKZutLlPiMnyRxYrqulARtl8lGtVtoyQ3i5HqqlTgMorsOnUSVPp1OuxWhbjbkI3ef+OM48RgfW0QTP4GD0n1JAue54LgOiPyPAAcHmNoQsdESsm+pn8uiNGiOaI787MgXaUCa9tOuH1RpZZsdFwsynK2u8IcWF8z50m5O6Fyp5XUHBQeW4uRgWxMnuz/UY2gHA0heskNoj619gHxZlRIiaTMet9vqti1h3Wlf43mYLhubw1ZXLFHYFVdCibRjKJJTiWwq9Kvx1Euy0qCg7dIZLB8UM4Ymqr1Bs6bqofWSaVfFctT3PBo2N3Utzf1FGFbFxXd77ZWOz7UMT92yQ9sojh2AxNAweg7z2na17rIxHIokv3ScxCFLDJbeXXbTjjEAnuO7hjtb856UPDZdzEbuaMBa+qHIG/yaPsNsP5ECzRM6IS8dauKckT/5s5/8hDQhCvYkf0TP6CkE657a+ezsQcgMBHaWeQcuw/LAigwAxXSNLGDllnad6bk710ptKacKAMiZd9DcT3y/1HZom3xUiLFC39XgRcdWBpz0wGvnSbxeBvAtnopwy4u88P6vfZhBMYzpYo9arqUzILJuTGVe1MSPUpAMagRJsUileRBFheXVi4IZl0DgF9JJEeO8hAQRpDxnyKD/6K5/fz/xZn7KRnFqlmBuhELZed0BrDoAsI12jNg5ZmtbjmI48CP4h9x5/87Pf/UXPyG/+ODHd37Ov3v3veL8vgv7Vn+vlsSxwsZlLNGyQqkWn0FbS4fjVh5YNt5pPF/tDVyLFpf533QdC7OPrAVMt0piTFb4zqqweFWqSJly45QJYLFjL+NRVvpVwnfcZJEEk2bmz+YQ5tlkDiYoQ7SfwL+KWaPHyYw2rRoNt07WheYULzUBlNc8qBPIUF4CQt8D1x2MHIeBUH9grJZN4djn95dIJA9OHlpxOQ4IUS+NbUKhsiUGJ92ZpCl3lYEUK6H3CsF19Ype6B5rF9Uo9i4j9NYvWOF0ndiHi58nfjo24YXlLDlj/u09yYwGhQ0PbLOiUIMlo/jpzz785Qd/9quCRbSmQZrFyf1mGMhYGAcIVwU7FH48QbD1iAd3XHSpCVQsiGUGrkXHbw5/DDBfO2XMtZnStI4VYLuWqaBrHrhe8wNRoPjJD8NgngYpN/dPg8xHroNWBtTHrE3M/MwrCXBeieKOY1xloTBfP/HDFRFbJfCwFi1SDcNa6YLimxsgV5JB69raWiC3wphsWIoNitHXztefzTNRs8blRtNVn3adC3fYiDYKamT8Q37xwf/52c9/Qu78+M6f/vLOL3/2wfvuYe++t7IuGwRfNMg0mwlgcWGEVrJHDFKCiieiKo6u8h8esW+PN1gJOKx6c4XnV5FVPr9dq8YhdVt6qlFNZiAzT9picpxbFpcpKhZoVhUu5uA+ZZ5NeeEjMVRmNlUOZWO1YDezTIekZlr5kG31WxeIm7qKPFBnQYzKOk76+vRAOXWlbeGC00qHMAqtVkVxoqXyXBmP6DhslrvyIAzKncy80EVZWp0y/UIIClppC1sMVF5eSHyqN9TIax6Y9FMp0oDztrXCDUatOGM9jqIZPNuzY03Q5dlUpTUtipfaS1MKM6sUzuYgLgK/ssCcXntiOA+9sT+Nw4kZAaa9Tj8K8dd47kclWj03IqjgalixFE3GvEaLMsrUjq5+fQUQqKUe7LvTFryq0kjJGx0VPwb1FD5xT8DUVlbfqL3yiqtzhtKtmFMvKsIKiAxcQvU2VmtTSAYvZGNja7ld30HMalEpq5aCKuzqxQUadfL/dQTsqcBlvplFRmSRM969XUIIhQirLtwK/desDU5/jKi6rKbsO3Rk23e1IbLYdbtUWbVNbolTsLWt4WpbL8ppWeXKquPWYHNGIdsVNEVmA+sLq1uZaKtt3v2gwvXqCm2skrvXUdYqpWd5sLu7uxUUvzwYJIsX4ymPKFL8tvphDzWTQ8URknTshT6rReu6tKL8r6CmFvvtDAqDAP2a18dUaia+gUoirDQw94n88Ycfktu8QvIm4cV+l/Q51A7mVXzpGfQaeALVRh5guc0TeoLWZ7O+cjlQBVHqZ1WRioT/HwrvmlDfsZK+CrakXbwanm2uTjf8GCCkDNfd1RbbUgk1OJHrVp0AEwjKjBKwCwVLGYHo5hiypsXGlYJSQJM7+6Qnot+uWZ+vltZfibOmp7zCdOJgJMdEGsPol/Rr+hX9e/rvpFyhlDon6gLhvIyiosNnVblwY4KS03FySTenrGlerm0iq0dhV6n9paSy8l5X0uMyde/YONwa1XcYCfypH87JPJ4v5kivcAL2scRVJumUVTftBlxhSJT/kV4iTX1Fl/mj/LP38oesqDF8gJq2Syx1fp5/hsbbuZemR3EywQiKuZ+UR9GUkSvbY3TsmNaOtDOebGsyuvCS9LpK9iy3gc+PVghBIgq5cPZpEsdKGaOWXbDgENesvXYN8UJ31lintA47R9D5Erk4lEk+JdBhBIvvA/wgOMF/37Ay/fiiowBvVEryZTCzznYt+LJSqIu3uoObjzda8CuWEs+CuaE6/A+4qzXCPdz6gHt/a1y2cwIZdMvPiW8BukPcZklobLy1NDfudSS2rYd7worYLami0a2Q8qUCXteDe21vj9O+ZljMeuLAVhfxYp8PgzQYBSF+pXpeXAxDE1pUs50zIZVV2h/Hs1EQ+RMeumKWFzpWRrgLqGgIkGaJn42nWpyeOsU4Dq9QB1pWSnfGc6rzy7h1CfdmDB0qAN1+vyH+bbc6/U0971LuQgQki/CeiZ95QZjqPEtaxUrTTZ1KiL2GElh0jO72q1oc2PVyVNagcMI1y2PAaRgnoYk3RtHN8uwgjHPUVX31LLeVyFkWBfl9lLgt89VKROtX129RosDwUCpN7460jLVjeHprpH4JWq+v8Kpx3u4gJM3uVT/w27msYeilEAQchJMiL0HMJGq6Go/xSjyriu5o2f+uGdIZVg+rrkehBk7YE3HXZ+0EGJd/1AqkR1+nRbAripxZZndVWrV+dJESw6xnvLuoAtYo+QmyF0t+wlgu+0c3tYWtq9oCOBXG8Wwe+hn0A9znjU3Y1wnwD/Nbbx5kXog3IX9I534Yjqf++O6Q7HthyrMgyvv1rI4buaaccXz91jfV9+oIKjJNt0z6bzabhH7JAprRdHcCxrpP6Sl9hgoBdFHBPl0QKg39UJb0NTbfggcxVFSmCmHSdIoFwLkayDOINozA5CCa+kmAy3aEs7gqPLiaC2ILxW6XdPtqC7zyrgHG+C4bbwYDD1g0MGe8bl6xSkIUfkyGzxtEy4oS7k7L6IgnNkp87+6Q4B9N+IbFusozHkZxdnuIZGez5LzVIXj2ZqSYNOPqt/wJWA6YBVYv74GfiqssA24tM6zmnXFUELG86/UWK5SFq/cW61X0FqsRqVUZ4vjd9xyzDk6rvVbys17Uy3LC27W2yuPOnF6zskAFazHiC8w0d7nodjUhVqvJWu6Ed8VEOZazyuRaApPKkY29cHwbRFzSxPAuxYapTLpVBJ/Xt1OyvCb1QEVQT/WFlw/RL91yQa5c2jHnGOVRWFf6B+Y+7Lba2ECSfk6/pN/Qf6Gf09/T/6Rf0a/pP9Nv6H8S+nf0c/oV/Yr+gf4bPEG/AS6FzSDfYtfGE/pG5vGcvKf2y82fvIfMC2xass812LREAXxsSPm4cFBxD1b+26LR5CV2tDxrwatvbOfoGUAX737ip1PoFrmy2EJFofJ+2wq02dpq3wgpukb4a7VYbGhVGy15EqAerlPlW5RvLSbQip9qzbx21ih+qs3XCstKsPJm1JuOZ8beeOpPqgq3up5KMy/0V5cOLx5idbpshchVFrJ4Kk3GN1QI7Sp5Z+srwiJbuNgBr8rjsNNsO8vJl6llpvGub7wHjr3I5aj7Aj1XXpsw8fHvZQYmyyD+PTXS6q9nQelrDHp13WqnqQl7jmOv3zPo4/uK03LWQ/g1uU2fsz4pn0BXR6D5TFz9lLfyPaMnrGevqND0vdcv75UVRRFJt3Jp4CKvqjJjJTW7igkp86WZl9UuGq4URprfw0TSm2hAa6ymFflHpkmlII9OlYBrXJ1eoceVZGqaQwFczeNooTQ5qS5bUVOdLFuGoUi6VnHogRJvr0OrZVA8cqXq51qVB2U2lpFD4I9mmt0PRemHtazw265Jw2BtruziQGJOo5zntlkMW8xm21CNSaqhzhxcB0LMZ9a7z8ibac15lJ8wR7w2c1WfXNvWaBlS1NmmQZStz9GU2bUEMiJbjZ+ztrr5E6TJXugn2bUq8uMM1TT9hgtMuYRZuRBu669TAd7A0i1tQ8zkuQ7S2yJKMVuEueI167T3FU6F976jrSzieedeVNZISCtjsHPV/ls1OXG1I4aZmBmUXQ3AWANwUP2gDRs2fQaBQ9X9zlj3tBOs+3BKzxCyud0787JFKuzd7AM6W9YomS+shT2MTRd0V8xcVOr+b+TwymJaLHfgWhx+09xhCzLFzUkLVcc1KTPUbpOd0jlvShAoyob8hxQ5l+Q2mO/9ZJNZLqAJ+av8cREUS3DoI2alyJ/SV1BWRNoc8sdqwQIAJzZbEfJq5kWg6wnH1Ct4pPU06pkdjHa70ERd64NRogbegBhds/y53CCTks1ym0qvhJodZ4oJIatPZccrei3xwmVrFc3mZc3EG0VF9vqu4e1q1/BVSjsUy6lR4FI5fiYZXJUx9Vk0BauPy0XRqzB+NkHdZO7vkPGzhYCs4yrJal+ifIRlPF+rqVFrEhz4adb8dYwtdeuWWBPhlHJg26WdtvV3OPmWW5CvvY2+o6ZUT33pxMt8k0QXhrErmZVsO57g8RgCC8SbRTku0VAsGDuLcmRhs3TJDctLIO0X+WPG+uGhc7rMP+WhkvQ5PQECzxykSMcV49o48eZm/1OWnmUe53djXitP1rymBR9N8L/TOR4roAWW+BdwRMyGkz8id7LQS+GB5jX+wRd+zfrmEsgbyT/m09/G153SC7rcbBD6Nn+QP6Vv0IudP4bfoNMt3tolBrRiI9xXsGh6Sp/DFw1Cn9ET+goYNjM7vUY/Cv9WBsM+F5XA8C3wxwWks9AT+pKbqoqpMJnlFBvufsxKh50h6L1hHvTz/DFADa9B9oJewvvyh/QtbuSCAV6xLvRm4CPML8EcFUxahRpmLUJ/lz/MvyikC8ymyT/LP4X3PYBGvljrbMmOIf8M34fbzT/L/5agb/+UMP8InjIeLiy4wcYhMuSf4QXnn0J3Yexb/JRwvDljWUCnWkNjeP7aPhN0kwyTOBZ2rqak3iK5juXsswCKBiu700BO6iW+1yCpH/pjzUomO2781A8P/SwYe+R9f+G/0yDyiwa5kwRQ5z31orSZ+kmwr0TaC2i6HAIUnKqgw794gKHTbyD8np7mT/nXwluV/xaACu4EtveurD0AZMubQHqNM3AHGOAkiefQxyxzhvccb7w7nIJ0oyaFBUUWmTWlUo/MMZnSmxRqk8u2cg1ieVrcnVPxvL7Jv6BvAFsAXh6hr2455IiFZt9vkSYLlQsUMMCD58yQAO2s88cC4BCZL/O/YdAJfjs2zVsEckGT80dY1w9DGax2GtA4HJpKWl2GGzgWoydc/Tc2iasx8eo6TWbYDRzJP7BCgkBOhkVRwcf5g4YEHdg97k7+Dj5IhlvIaYKxs3E5WzrYrP5K/f0a/a+OlfwldfZWMG4YfcHtn81UXnuEzM81flqViaM1grKm1Zze7l9ZKm/5W50dJYr2E2s+qBUhMBeklyioM5ta2X9Vd/SirALm6Hd6ZhGuerYX3al0zTYe6gb0/WqFRDoD5bKLFBf9ib72RF+x6yiZLUOCLPg5F1WEqEAvUU645Hr7KSrpDAXP6Wn+CUoMSG1gwBmgoyo+XCrVP9duechaRpdnAZddD+trW7Mx4LHRyW/1petPNJS8d/53sK7wv5YU8DZKUJg95+rpauVlNZWapCvqkZbXIiVqjdH1LgcenYde5C4GwyktJ8iFTilspdV92WUlV1t63y7seSuO7ordQ9mmDuGaVlSIL4+zximucqauF4qe6kx/oyfI1c+4iMBY/3n+dFhIoaiuveEK2aWQy06Z+MVSzpnELQSFT9iA/KmQ6vPfgIqIojWKD0rd/EKoFJ+ZaCmq6rOsHr3Yul111qSlUOiYzYNlHtwWyS40m94dkF4XTZJb/U2FxKmGaiBzKrFSTqYwWgMeNYjWOhC6MKD1p0EUw0uDKO4XEU6YBqmgAEWDYrV1TYO4S7RfG+vX6Pq9kqo6AG1DAtqSvqYv6TM42SFTzC4ZrRd6LgDJhQFVr4UEi7DDNCojggzjpYtyWFrzdalaMPPC0jYv0JeoVzIlEMskqMFjqkx+QwfORdULVAnPMDr4EoVS5KTPEBvfFBmjUpbnTBHXN0/iUShNeK7QNjWeTQlzS1RpT0vNcaYg2aY720XnCPKptG5fLcZfD4OWxqeHUOiC2Q8u4Hb/Fn1JL1HGOClsEy8Z+RH2E+5GDf0DL0Rm6+4SpBqhTU+TI0Cvy/7dcycy1mrLd6wvyqvwi1u9N2RajzaDUFwrLPpVXTw0Kx/aX/KPgU8YB4pK9+3MT2ZpC8r8Ncg8CQ698X38xAKJJvG4OfeKJqFqS5M2FFFa1eajGnBs78PKKvwsHA3WBVeqd+Tc6bZtIV/NBBzwAhxkIA2+8ZiHIq0U5Ude6rMDrlN6Q0kGvbKpuqzmcFemtonVt0aJF01cRnlTeOqwHLoK94rTjC/f5K3KElPJTDm8F/NdG9gLYJh2jL502w4I6rpDyUp3zWZ2uuAEoHW3ZR+SFfOAqCA/YAhR+a5LfRTi+UVY6DncUSmVRDmoxV0vte/MhLWuOaNX7qTgw/bjOHOa+zE1QS5ZaZt3rf6ndu94xbqPBmFmhD3n1ukTNccHjE5MQv4bEQMPllsklC9BipaiBj0prNqmNANPnXJL1iUPi+DtSzPZuUELFum6spJr1QIqKUBevK4585K7ZZ5Wmx7U6ZRT5ZSqavmo58xcQQ9TDnFudGZrr5Zr+v3K1rwAHr9HP80JinZLJpDI2z1BkZc5O5YYkAvg8Dx/zF0PzInWqHCQCNmPWY8xEtERiMZty8hnuHNeC5BJ4qOmLELvtCV/im66M74D+lKBUJDGL4Q8dQ6uEyZRM7sNVshh/ouHBLM+XnOnVbH4tNDIFDQt3InGERYBysshyT9mp0F+RLjcDGMv0RXzlMcvY3UeMD0BgrFvUJ9F18Iy/y379hV4l8BlI5AryeSxlgZXuMKMHA0omizgqLNW2F/R2ogvQ73H9QzOZpipPWeKqqhu4NxVjX27WpyGZnmpqrEgGthiuLvaq4lpxVrfpmtErslmQ2cYEcRBADQl6f9Qq+w0CIPkE4K6Faicp9xmeUaXLUL/FSgtYRWe0I1ykT8FMENFlBsmseYT+vqEi46eIdQDmX6D0F20RCZKo2C7id6xcyjU97Xz20i5VxlMFL+jn9N/ot9gYtcfCP0dHMoX9Pf0c0zw+ofSct2tSZCCiSErC51fGVZnBUkXMyrq8pVDr8sUS/1NV4iC6dQx9qlvKa/xoJgZ7KqGrHCJnW/iUqivqShrPcVrMX2r74a706OSUG4cSM3qEuIJNDIolaXUKBLNv6IuDA0V1+y+ZfUqtsX3UvNhsXze023tWjtaBV/tQEQce62gJ/nUunFPJfFBfLZDP5kE48wVc12NdxBqn97YOkTEvCXeazHR6le1xXtbXLXkpXJurLu5luS//kC/RBHnAU9nffJf5wQNc6eCLTAf+kMs6IByPvNnvUK29FJqBWgnR+FesKULFoXCjMm3Ei8Im/J4yEd6gwhs8aiNwKYBie9hLKYci9kR/x/mXXeG4bYAAA==",
    "type": "text/css; charset=utf-8",
    "encoding": "base64",
    "inflated": true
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
    <link rel="shortcut icon" type="image/png" href="/favicon.png">
    <link rel="stylesheet" href="/css/style.css?v=24">
    <!-- \u0411\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0438 \u043B\u0435\u0436\u0430\u0442 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E (frontend/vendor), \u0430 \u043D\u0435 \u043D\u0430 unpkg/cdnjs.
         \u0412\u043D\u0435\u0448\u043D\u0438\u0435 CDN \u0447\u0430\u0441\u0442\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B (\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0449\u0438\u043A\u0438, \u043A\u043E\u0440\u043F\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u044B\u0435 \u0441\u0435\u0442\u0438), \u0438 \u0442\u043E\u0433\u0434\u0430
         \u043E\u0434\u0438\u043D \u043D\u0435\u043F\u0440\u043E\u0433\u0440\u0443\u0437\u0438\u0432\u0448\u0438\u0439\u0441\u044F \u0441\u043A\u0440\u0438\u043F\u0442 \u043E\u0441\u0442\u0430\u043D\u0430\u0432\u043B\u0438\u0432\u0430\u0435\u0442 \u0432\u0435\u0441\u044C \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441. -->
    <link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
    <link rel="stylesheet" href="/vendor/leaflet/leaflet.draw.css">
    <script src="/vendor/leaflet/leaflet.js"><\/script>
    <script src="/vendor/leaflet/leaflet.draw.js"><\/script>
    <script src="/vendor/leaflet/leaflet-heat.js"><\/script>
    <script src="/vendor/chart.umd.js"><\/script>
    <script src="/vendor/supabase.js"><\/script>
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
                <!-- \u0422\u043E\u043B\u044C\u043A\u043E \u0442\u043E, \u0447\u0442\u043E \u0440\u0435\u0430\u043B\u044C\u043D\u043E \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442. \u0420\u0430\u043D\u044C\u0448\u0435 \u0437\u0434\u0435\u0441\u044C \u0432\u0438\u0441\u0435\u043B\u0438 \u0447\u0435\u0442\u044B\u0440\u0435
                     \u0438\u043A\u043E\u043D\u043A\u0438 \u0431\u0435\u0437 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A\u043E\u0432: \u043E\u043D\u0438 \u0432\u044B\u0433\u043B\u044F\u0434\u0435\u043B\u0438 \u043A\u0430\u043A \u0440\u0430\u0437\u0434\u0435\u043B\u044B, \u043D\u043E
                     \u043D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u0434\u0435\u043B\u0430\u043B\u0438. \xAB\u0420\u0430\u0439\u043E\u043D\u044B\xBB \u0432\u0435\u0440\u043D\u0451\u0442\u0441\u044F, \u043A\u043E\u0433\u0434\u0430 \u043F\u043E\u044F\u0432\u0438\u0442\u0441\u044F \u0440\u0430\u0437\u0431\u043E\u0440
                     \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u043E\u0432 \u043F\u043E \u0433\u0440\u0430\u043D\u0438\u0446\u0430\u043C. -->
                <button class="nav-btn" id="rail-districts" title="\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0432 \u043E\u0431\u043B\u0430\u0441\u0442\u0438" data-icon="layers" aria-label="\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0432 \u043E\u0431\u043B\u0430\u0441\u0442\u0438" onclick="openDistricts()"></button>
                <button class="nav-btn" id="rail-changes" title="\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C \u0432 \u0440\u0430\u0439\u043E\u043D\u0435" data-icon="clock" aria-label="\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C" onclick="openChanges()"></button>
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
    <div id="city-modal" style="display:none;">
        <div class="modal-bg" onclick="closeCityModal()"></div>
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
            <div id="chart-legend" class="chart-legend"></div>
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
<script src="/js/app.js?v=24"><\/script>
<script>paintSvgIcons();<\/script>
</body>
</html>
`,
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "js/app.js": {
    "body": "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",
    "type": "text/javascript; charset=utf-8",
    "encoding": "base64",
    "inflated": true
  },
  "privacy.html": {
    "body": '<!DOCTYPE html>\n<html lang="ru">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438. Atlas</title>\n    <link rel="icon" type="image/png" href="/favicon.png">\n    <link rel="stylesheet" href="/css/style.css?v=24">\n</head>\n<body class="doc-page">\n<script>\n    (function () {\n        var t = localStorage.getItem("qp_theme") || "dark";\n        document.body.setAttribute("data-theme", t);\n    })();\n<\/script>\n<div class="doc-wrap">\n    <div class="doc-head">\n        <span class="brand">Atlas</span>\n        <a href="/">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0443</a>\n    </div>\n\n    <h1>\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</h1>\n    <p class="meta">\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u044F \u043E\u0442 7 \u0434\u0435\u043A\u0430\u0431\u0440\u044F 2026 \u0433\u043E\u0434\u0430</p>\n\n    <p>\u0417\u0434\u0435\u0441\u044C \u043E\u043F\u0438\u0441\u0430\u043D\u043E, \u043A\u0430\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 Atlas \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u0442, \u0437\u0430\u0447\u0435\u043C \u043E\u043D\u0438 \u043D\u0443\u0436\u043D\u044B, \u0433\u0434\u0435 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F\n    \u0438 \u043A\u0430\u043A \u0438\u0445 \u0443\u0434\u0430\u043B\u0438\u0442\u044C. \u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0441\u044F \u043A \u0441\u0430\u0439\u0442\u0443 portrait.tgmg.workers.dev \u0438\n    \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u043C \u0441 \u043D\u0438\u043C \u0434\u043E\u043C\u0435\u043D\u0430\u043C.</p>\n\n    <h2>1. \u041A\u0430\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u043C\u044B \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u043C</h2>\n    <ul>\n        <li><b>\u0423\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.</b> Email \u0438 \u043F\u0430\u0440\u043E\u043B\u044C \u043F\u0440\u0438 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 (\u043F\u0430\u0440\u043E\u043B\u044C \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F\n        \u0432 \u0432\u0438\u0434\u0435 \u0445\u0435\u0448\u0430 \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438), \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u043F\u0440\u0438\n        \u0432\u0445\u043E\u0434\u0435 \u0447\u0435\u0440\u0435\u0437 \u042F\u043D\u0434\u0435\u043A\u0441 \u0438\u043B\u0438 Mail.ru.</li>\n        <li><b>\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437\u0430.</b> \u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438 \u0441\u043F\u0438\u0441\u043E\u043A \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439.\n        \u042D\u0442\u043E \u043D\u0443\u0436\u043D\u043E, \u0447\u0442\u043E\u0431\u044B \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043B\u0435\u043F\u043E\u043A \u0440\u0430\u0439\u043E\u043D\u0430.</li>\n        <li><b>\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432.</b> \u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u0438, \u043E\u0446\u0435\u043D\u043A\u0438 \u0438 \u043C\u0435\u0442\u043A\u0438 \u0432\u0440\u0435\u043C\u0435\u043D\u0438,\n        \u0447\u0442\u043E\u0431\u044B \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C \xAB\u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB \u043F\u0440\u0438 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u043C \u0437\u0430\u043F\u0440\u043E\u0441\u0435.</li>\n        <li><b>\u0422\u0435\u0445\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.</b> \u041E\u0431\u0435\u0437\u043B\u0438\u0447\u0435\u043D\u043D\u044B\u0435 \u0436\u0443\u0440\u043D\u0430\u043B\u044B \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432 \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435\n        \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430: \u043A\u043E\u0434 \u043E\u0442\u0432\u0435\u0442\u0430, \u0432\u0440\u0435\u043C\u044F, \u0440\u0435\u0433\u0438\u043E\u043D. \u041E\u043D\u0438 \u043D\u0443\u0436\u043D\u044B \u0434\u043B\u044F \u043E\u0442\u043B\u0430\u0434\u043A\u0438 \u0438 \u0437\u0430\u0449\u0438\u0442\u044B \u043E\u0442\n        \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0437\u043A\u0438.</li>\n    </ul>\n    <p>\u041C\u044B \u043D\u0435 \u0437\u0430\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u0435\u043C \u043F\u0430\u0441\u043F\u043E\u0440\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435, \u043F\u043B\u0430\u0442\u0451\u0436\u043D\u044B\u0435 \u0440\u0435\u043A\u0432\u0438\u0437\u0438\u0442\u044B \u0438 \u043D\u0435 \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u043C\n    \u0434\u0430\u043D\u043D\u044B\u0435 \u043E \u0437\u0434\u043E\u0440\u043E\u0432\u044C\u0435 \u0438\u043B\u0438 \u043F\u043E\u043B\u0438\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0445 \u0432\u0437\u0433\u043B\u044F\u0434\u0430\u0445.</p>\n\n    <h2>2. \u0413\u0435\u043E\u043B\u043E\u043A\u0430\u0446\u0438\u044F</h2>\n    <p>\u041F\u0440\u0438 \u043F\u0435\u0440\u0432\u043E\u043C \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0438 \u0431\u0440\u0430\u0443\u0437\u0435\u0440 \u043C\u043E\u0436\u0435\u0442 \u0441\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0430 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u0438\u0435\n    \u0433\u043E\u0440\u043E\u0434\u0430. \u0420\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E: \u043C\u043E\u0436\u043D\u043E \u0443\u043A\u0430\u0437\u0430\u0442\u044C \u0433\u043E\u0440\u043E\u0434 \u0432\u0440\u0443\u0447\u043D\u0443\u044E \u0438\u043B\u0438 \u043F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C\n    \u0448\u0430\u0433. \u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430 \u0432 \u044D\u0442\u043E\u043C \u0441\u043B\u0443\u0447\u0430\u0435 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E\n    \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u043E\u0440\u043E\u0434\u0430 \u0434\u043B\u044F \u0441\u0442\u0430\u0440\u0442\u043E\u0432\u043E\u0439 \u0442\u043E\u0447\u043A\u0438 \u043A\u0430\u0440\u0442\u044B.</p>\n\n    <h2>3. \u0417\u0430\u0447\u0435\u043C \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u0434\u0430\u043D\u043D\u044B\u0435</h2>\n    <ul>\n        <li>\u043F\u043E\u0441\u0442\u0440\u043E\u0438\u0442\u044C \u043E\u0442\u0447\u0451\u0442 \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438;</li>\n        <li>\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0440\u0430\u0439\u043E\u043D\u0430;</li>\n        <li>\u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u0442\u044C \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0438 \u0438 \u043D\u0435 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0437\u043A\u0443;</li>\n        <li>\u0438\u0441\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043E\u0448\u0438\u0431\u043A\u0438 \u0432 \u0440\u0430\u0431\u043E\u0442\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u0430.</li>\n    </ul>\n    <p>\u041C\u044B \u043D\u0435 \u043F\u0440\u043E\u0434\u0430\u0451\u043C \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u043C \u0438\u0445 \u0434\u043B\u044F \u0440\u0435\u043A\u043B\u0430\u043C\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.</p>\n\n    <h2>4. \u041A\u0442\u043E \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0435</h2>\n    <ul>\n        <li><b>Cloudflare</b> (Workers, KV) \u0445\u0440\u0430\u043D\u0438\u0442 \u043A\u043E\u0434, \u0441\u043D\u0430\u043F\u0448\u043E\u0442\u044B \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0438 \u0436\u0443\u0440\u043D\u0430\u043B\u044B.</li>\n        <li><b>Supabase</b> \u0445\u0440\u0430\u043D\u0438\u0442 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u0438 \u0441\u0435\u0441\u0441\u0438\u0438.</li>\n        <li><b>Apify</b> \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439\n        \u0434\u043B\u044F \u0441\u0431\u043E\u0440\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0445 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043E\u0431 \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445. \u0414\u0430\u043D\u043D\u044B\u0435 \u0432\u0430\u0448\u0435\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0442\u0443\u0434\u0430\n        \u043D\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u044E\u0442\u0441\u044F.</li>\n        <li><b>OpenStreetMap</b> \u043E\u0442\u0434\u0430\u0451\u0442 \u043A\u0430\u0440\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0443\u044E \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u0443; \u0437\u0430\u043F\u0440\u043E\u0441 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442\n        \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0442\u0430\u043D\u0434\u0430\u0440\u0442\u043D\u044B\u0435 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0442\u0430\u0439\u043B\u043E\u0432.</li>\n    </ul>\n\n    <h2>5. \u0427\u0442\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u0442\u0441\u044F \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435</h2>\n    <p>\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u043D\u0430 \u0432\u0430\u0448\u0435\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F: \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u0430\u044F \u0442\u0435\u043C\u0430, \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0433\u043E\u0440\u043E\u0434,\n    \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432 \u0438 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u044B\u0435 \u0444\u043B\u0430\u0433\u0438. \u042D\u0442\u043E \u043D\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u0451\u0442\u0441\u044F \u0442\u0440\u0435\u0442\u044C\u0438\u043C \u043B\u0438\u0446\u0430\u043C \u0438\n    \u043E\u0447\u0438\u0449\u0430\u0435\u0442\u0441\u044F \u043A\u043D\u043E\u043F\u043A\u043E\u0439 \xAB\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0432\u0441\u0451\xBB \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435 \u0438\u043B\u0438 \u043E\u0447\u0438\u0441\u0442\u043A\u043E\u0439 \u0434\u0430\u043D\u043D\u044B\u0445 \u0441\u0430\u0439\u0442\u0430 \u0432\n    \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435.</p>\n\n    <h2>6. \u0421\u0440\u043E\u043A\u0438 \u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F</h2>\n    <p>\u0421\u043D\u0430\u043F\u0448\u043E\u0442\u044B \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u043D\u0435 \u0434\u043E\u043B\u044C\u0448\u0435 30 \u0434\u043D\u0435\u0439 \u0438 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E\u0431\n    \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445, \u0430 \u043D\u0435 \u043E \u043B\u044E\u0434\u044F\u0445. \u0423\u0447\u0451\u0442\u043D\u0430\u044F \u0437\u0430\u043F\u0438\u0441\u044C \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F, \u043F\u043E\u043A\u0430 \u0432\u044B \u0435\u044E \u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0435\u0441\u044C.\n    \u0416\u0443\u0440\u043D\u0430\u043B\u044B \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435 \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430.</p>\n\n    <h2>7. \u0412\u0430\u0448\u0438 \u043F\u0440\u0430\u0432\u0430</h2>\n    <p>\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043A\u043E\u043F\u0438\u044E \u0441\u0432\u043E\u0438\u0445 \u0434\u0430\u043D\u043D\u044B\u0445, \u0438\u0441\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430,\n    \u043D\u0430\u043F\u0438\u0441\u0430\u0432 \u0432 Telegram: <a href="https://t.me/olekksiy" target="_blank" rel="noopener">@olekksiy</a>.\n    \u0423\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0443\u0434\u0430\u043B\u044F\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u0443\u044E \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432.\n    \u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u043C\u043E\u0436\u043D\u043E \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u0441\u0430\u043C\u043E\u0441\u0442\u043E\u044F\u0442\u0435\u043B\u044C\u043D\u043E \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435.</p>\n\n    <h2>8. \u0414\u0435\u0442\u0438</h2>\n    <p>\u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u043F\u0440\u0435\u0434\u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D \u0434\u043B\u044F \u0434\u0435\u0442\u0435\u0439 \u043C\u043B\u0430\u0434\u0448\u0435 14 \u043B\u0435\u0442, \u0438 \u043C\u044B \u0441\u043E\u0437\u043D\u0430\u0442\u0435\u043B\u044C\u043D\u043E \u043D\u0435\n    \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u043C \u0438\u0445 \u0434\u0430\u043D\u043D\u044B\u0435.</p>\n\n    <h2>9. \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u0438</h2>\n    <p>\u041F\u0440\u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0438 \u043F\u0440\u0430\u043A\u0442\u0438\u043A \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u044D\u0442\u043E\u0442 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0438 \u0434\u0430\u0442\u0430\n    \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438. \u0421\u0443\u0449\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u043E\u0442\u043C\u0435\u0447\u0430\u044E\u0442\u0441\u044F \u0432 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0435.</p>\n\n    <div class="doc-footer">\n        <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>\n        <a href="/privacy.html">\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</a>\n        <a href="/">\u041A\u0430\u0440\u0442\u0430</a>\n    </div>\n</div>\n</body>\n</html>\n',
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "terms.html": {
    "body": '<!DOCTYPE html>\n<html lang="ru">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F. Atlas</title>\n    <link rel="icon" type="image/png" href="/favicon.png">\n    <link rel="stylesheet" href="/css/style.css?v=24">\n</head>\n<body class="doc-page">\n<script>\n    (function () {\n        var t = localStorage.getItem("qp_theme") || "dark";\n        document.body.setAttribute("data-theme", t);\n    })();\n<\/script>\n<div class="doc-wrap">\n    <div class="doc-head">\n        <span class="brand">Atlas</span>\n        <a href="/">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0443</a>\n    </div>\n\n    <h1>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</h1>\n    <p class="meta">\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u044F \u043E\u0442 7 \u0434\u0435\u043A\u0430\u0431\u0440\u044F 2026 \u0433\u043E\u0434\u0430</p>\n\n    <p>\u042D\u0442\u043E\u0442 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u043E\u043F\u0438\u0441\u044B\u0432\u0430\u0435\u0442 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u0440\u0430\u0431\u043E\u0442\u044B \u0441 \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C Atlas (\u0434\u0430\u043B\u0435\u0435 \xAB\u0441\u0435\u0440\u0432\u0438\u0441\xBB),\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u043C \u043F\u043E \u0430\u0434\u0440\u0435\u0441\u0443 portrait.tgmg.workers.dev \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u043C \u0441 \u043D\u0438\u043C \u0434\u043E\u043C\u0435\u043D\u0430\u043C.\n    \u041E\u0442\u043A\u0440\u044B\u0432\u0430\u044F \u0441\u0430\u0439\u0442 \u0438\u043B\u0438 \u043D\u0430\u0436\u0438\u043C\u0430\u044F \xAB\u0410\u043D\u0430\u043B\u0438\u0437\xBB, \u0432\u044B \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442\u0435 \u044D\u0442\u0438 \u0443\u0441\u043B\u043E\u0432\u0438\u044F.</p>\n\n    <h2>1. \u0427\u0442\u043E \u0434\u0435\u043B\u0430\u0435\u0442 \u0441\u0435\u0440\u0432\u0438\u0441</h2>\n    <p>Atlas \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u0442 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0435 (\u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0438,\n    \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F, \u0442\u043E\u0447\u043A\u0438 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0430) \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u0432\u0430\u043C\u0438 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u043A\u0430\u0440\u0442\u044B \u0438 \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442\n    \u0441\u0432\u043E\u0434\u043A\u0443: \u043F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432, \u0441\u043E\u0441\u0442\u0430\u0432 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439, \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438, \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B,\n    \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u043F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0435\u0433\u043E \u043D\u0430\u0431\u043B\u044E\u0434\u0435\u043D\u0438\u044F \u0442\u043E\u0433\u043E \u0436\u0435 \u0440\u0430\u0439\u043E\u043D\u0430.</p>\n    <p>\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u0434\u0430\u043D\u043D\u044B\u0445: \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u044B \u043A\u0430\u0440\u0442 (\u0441\u0435\u0440\u0432\u0438\u0441 Apify) \u0438 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435\n    OpenStreetMap. \u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u043A\u0430\u0440\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u043C \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C, \u043D\u0435 \u0437\u0430\u043C\u0435\u043D\u044F\u0435\u0442\n    \u043E\u0444\u0438\u0446\u0438\u0430\u043B\u044C\u043D\u044B\u0435 \u0441\u043F\u0440\u0430\u0432\u043E\u0447\u043D\u0438\u043A\u0438 \u0438 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442 \u044E\u0440\u0438\u0434\u0438\u0447\u0435\u0441\u043A\u0438 \u0437\u043D\u0430\u0447\u0438\u043C\u044B\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F\n    \u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0439.</p>\n\n    <h2>2. \u0410\u043A\u043A\u0430\u0443\u043D\u0442</h2>\n    <p>\u0427\u0430\u0441\u0442\u044C \u0444\u0443\u043D\u043A\u0446\u0438\u0439 (\u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u0430, \u043F\u0440\u0435\u043C\u0438\u0443\u043C-\u0440\u0430\u0437\u0431\u043E\u0440, \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u043E\u0431 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F\u0445)\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u043F\u043E\u0441\u043B\u0435 \u0432\u0445\u043E\u0434\u0430 \u043F\u043E email \u0438\u043B\u0438 \u0447\u0435\u0440\u0435\u0437 \u0432\u043D\u0435\u0448\u043D\u0438\u0439 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438.\n    \u0412\u044B \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442\u0435 \u0437\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u043D\u043E\u0441\u0442\u044C \u043F\u0430\u0440\u043E\u043B\u044F \u0438 \u0437\u0430 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F, \u0441\u043E\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u044B\u0435 \u043F\u043E\u0434 \u0432\u0430\u0448\u0438\u043C\n    \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u043C. \u041E\u0434\u0438\u043D \u0447\u0435\u043B\u043E\u0432\u0435\u043A \u043C\u043E\u0436\u0435\u0442 \u0438\u043C\u0435\u0442\u044C \u043E\u0434\u0438\u043D \u0430\u043A\u043A\u0430\u0443\u043D\u0442; \u043F\u0435\u0440\u0435\u0434\u0430\u0432\u0430\u0442\u044C \u0435\u0433\u043E \u0442\u0440\u0435\u0442\u044C\u0438\u043C\n    \u043B\u0438\u0446\u0430\u043C \u043D\u0435\u043B\u044C\u0437\u044F.</p>\n\n    <h2>3. \u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u043E\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435</h2>\n    <ul>\n        <li>\u0410\u043D\u0430\u043B\u0438\u0437 \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0434\u043B\u044F \u043B\u0438\u0447\u043D\u044B\u0445 \u0437\u0430\u0434\u0430\u0447, \u0438\u0441\u0441\u043B\u0435\u0434\u043E\u0432\u0430\u043D\u0438\u0439, \u043E\u0446\u0435\u043D\u043A\u0438 \u043B\u043E\u043A\u0430\u0446\u0438\u0438 \u0434\u043B\u044F \u0431\u0438\u0437\u043D\u0435\u0441\u0430.</li>\n        <li>\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u044B\u0433\u0440\u0443\u0437\u043E\u043A \u0438 \u043E\u0442\u0447\u0451\u0442\u043E\u0432 \u0441\u043E \u0441\u0441\u044B\u043B\u043A\u043E\u0439 \u043D\u0430 \u0441\u0435\u0440\u0432\u0438\u0441.</li>\n    </ul>\n    <p>\u0417\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E: \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E \u0432\u044B\u0433\u0440\u0443\u0436\u0430\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435 \u0432 \u043E\u0431\u0445\u043E\u0434 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430,\n    \u0441\u043E\u0437\u0434\u0430\u0432\u0430\u0442\u044C \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0445 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u0432 \u0434\u043B\u044F \u043E\u0431\u0445\u043E\u0434\u0430 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0439, \u043F\u0435\u0440\u0435\u043F\u0440\u043E\u0434\u0430\u0432\u0430\u0442\u044C\n    \u0434\u043E\u0441\u0442\u0443\u043F, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u0441\u0435\u0440\u0432\u0438\u0441 \u0434\u043B\u044F \u043C\u0430\u0441\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u0431\u043E\u0440\u0430 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u043B\u044C\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445,\n    \u043F\u044B\u0442\u0430\u0442\u044C\u0441\u044F \u043D\u0430\u0440\u0443\u0448\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u0438\u043B\u0438 \u043E\u0431\u043E\u0439\u0442\u0438 \u043B\u0438\u043C\u0438\u0442\u044B.</p>\n\n    <h2>4. \u041B\u0438\u043C\u0438\u0442\u044B \u0438 \u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u0444\u0443\u043D\u043A\u0446\u0438\u0438</h2>\n    <p>\u0411\u0435\u0437 \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u043D\u043E\u0435 \u0447\u0438\u0441\u043B\u043E \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432. \u041F\u0440\u0435\u043C\u0438\u0443\u043C-\u0430\u043D\u0430\u043B\u0438\u0437\n    \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0435\u0442 \u043F\u043E\u043B\u043D\u043E\u0446\u0435\u043D\u043D\u044B\u0439 \u0441\u0431\u043E\u0440 \u0434\u0430\u043D\u043D\u044B\u0445 \u0438 \u043C\u043E\u0436\u0435\u0442 \u0442\u0430\u0440\u0438\u0444\u0438\u0446\u0438\u0440\u043E\u0432\u0430\u0442\u044C\u0441\u044F \u043D\u0430 \u044D\u0442\u0430\u043F\u0435\n    \u043A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u043E\u0433\u043E \u0437\u0430\u043F\u0443\u0441\u043A\u0430; \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u044B\u0435 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u0432 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0435 \u0434\u043E\n    \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0437\u0430\u043F\u0443\u0441\u043A\u0430. \u041B\u0438\u043C\u0438\u0442\u044B \u043C\u043E\u0433\u0443\u0442 \u043C\u0435\u043D\u044F\u0442\u044C\u0441\u044F, \u0447\u0442\u043E\u0431\u044B \u0441\u0435\u0440\u0432\u0438\u0441 \u043E\u0441\u0442\u0430\u0432\u0430\u043B\u0441\u044F\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u043C.</p>\n\n    <h2>5. \u0422\u043E\u0447\u043D\u043E\u0441\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0445</h2>\n    <p>\u0421\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445 \u043C\u0435\u043D\u044F\u044E\u0442\u0441\u044F \u043F\u043E\u0441\u0442\u043E\u044F\u043D\u043D\u043E: \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0438 \u043E\u0442\u043A\u0440\u044B\u0432\u0430\u044E\u0442\u0441\u044F,\n    \u0437\u0430\u043A\u0440\u044B\u0432\u0430\u044E\u0442\u0441\u044F, \u043C\u0435\u043D\u044F\u044E\u0442 \u0447\u0430\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B. \u0414\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043C\u0435\u0447\u0435\u043D\u044B \u0432\u043E\u0437\u0440\u0430\u0441\u0442\u043E\u043C (\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0432\u0440\u0435\u043C\u0435\u043D\u0438\n    \u043F\u0440\u043E\u0448\u043B\u043E \u0441 \u043C\u043E\u043C\u0435\u043D\u0442\u0430 \u0441\u0431\u043E\u0440\u0430), \u043D\u043E \u043D\u0435 \u0433\u0430\u0440\u0430\u043D\u0442\u0438\u0440\u0443\u0435\u0442\u0441\u044F \u0438\u0445 \u043F\u043E\u043B\u043D\u043E\u0442\u0430 \u0438 \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C.\n    \u0420\u0435\u0448\u0435\u043D\u0438\u044F, \u0432\u043B\u0438\u044F\u044E\u0449\u0438\u0435 \u043D\u0430 \u0434\u0435\u043D\u044C\u0433\u0438, \u0437\u0434\u043E\u0440\u043E\u0432\u044C\u0435 \u0438\u043B\u0438 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u044C, \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0439\u0442\u0435 \u043D\u0430\n    \u043E\u0441\u043D\u043E\u0432\u0430\u043D\u0438\u0438 \u043F\u0435\u0440\u0432\u0438\u0447\u043D\u044B\u0445 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432.</p>\n\n    <h2>6. \u0418\u043D\u0442\u0435\u043B\u043B\u0435\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u0430\u044F \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u044C</h2>\n    <p>\u0418\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441, \u0442\u0435\u043A\u0441\u0442\u044B \u0438 \u043A\u043E\u0434 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u043F\u0440\u0438\u043D\u0430\u0434\u043B\u0435\u0436\u0430\u0442 \u0435\u0433\u043E \u0430\u0432\u0442\u043E\u0440\u0443. \u0414\u0430\u043D\u043D\u044B\u0435 \u043E\u0431\n    \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F \u0443 \u0438\u0445 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u0438 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u044E\u0442\u0441\u044F \u0432 \u0440\u0430\u043C\u043A\u0430\u0445 \u0438\u0445 \u0443\u0441\u043B\u043E\u0432\u0438\u0439.\n    \u041E\u0442\u0447\u0451\u0442\u044B, \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u0432\u044B \u0441\u0444\u043E\u0440\u043C\u0438\u0440\u043E\u0432\u0430\u043B\u0438, \u0432\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u043E.</p>\n\n    <h2>7. \u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u0438</h2>\n    <p>\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0440\u0435\u0434\u043E\u0441\u0442\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \xAB\u043A\u0430\u043A \u0435\u0441\u0442\u044C\xBB. \u0412 \u043F\u0440\u0435\u0434\u0435\u043B\u0430\u0445, \u0434\u043E\u043F\u0443\u0441\u043A\u0430\u0435\u043C\u044B\u0445 \u0437\u0430\u043A\u043E\u043D\u043E\u043C,\n    \u0430\u0432\u0442\u043E\u0440 \u043D\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u0437\u0430 \u0443\u043F\u0443\u0449\u0435\u043D\u043D\u0443\u044E \u0432\u044B\u0433\u043E\u0434\u0443, \u0443\u0431\u044B\u0442\u043A\u0438 \u0438\u043B\u0438 \u0440\u0435\u0448\u0435\u043D\u0438\u044F, \u043F\u0440\u0438\u043D\u044F\u0442\u044B\u0435 \u043D\u0430\n    \u043E\u0441\u043D\u043E\u0432\u0430\u043D\u0438\u0438 \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445, \u0430 \u0442\u0430\u043A\u0436\u0435 \u0437\u0430 \u043F\u0435\u0440\u0435\u0440\u044B\u0432\u044B \u0432 \u0440\u0430\u0431\u043E\u0442\u0435 \u0438\u0437-\u0437\u0430 \u0441\u0431\u043E\u0435\u0432\n    \u0443 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u0434\u0430\u043D\u043D\u044B\u0445, \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430 \u0438\u043B\u0438 \u0441\u0435\u0442\u0438.</p>\n\n    <h2>8. \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0443\u0441\u043B\u043E\u0432\u0438\u0439</h2>\n    <p>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u043C\u043E\u0433\u0443\u0442 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0442\u044C\u0441\u044F. \u0414\u0430\u0442\u0430 \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0432 \u043D\u0430\u0447\u0430\u043B\u0435 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430.\n    \u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C \u043F\u043E\u0441\u043B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439, \u0432\u044B \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442\u0435 \u043D\u043E\u0432\u0443\u044E\n    \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u044E.</p>\n\n    <h2>9. \u041A\u043E\u043D\u0442\u0430\u043A\u0442\u044B</h2>\n    <p>\u0412\u043E\u043F\u0440\u043E\u0441\u044B \u043F\u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u0438 \u043F\u043E \u044D\u0442\u0438\u043C \u0443\u0441\u043B\u043E\u0432\u0438\u044F\u043C: Telegram\n    <a href="https://t.me/olekksiy" target="_blank" rel="noopener">@olekksiy</a>.</p>\n\n    <div class="doc-footer">\n        <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>\n        <a href="/privacy.html">\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</a>\n        <a href="/">\u041A\u0430\u0440\u0442\u0430</a>\n    </div>\n</div>\n</body>\n</html>\n',
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "vendor/chart.umd.js": {
    "body": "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",
    "type": "text/javascript; charset=utf-8",
    "encoding": "base64",
    "inflated": true
  },
  "vendor/leaflet/images/layers-2x.png": {
    "body": "iVBORw0KGgoAAAANSUhEUgAAADQAAAA0CAQAAABvcdNgAAAEsklEQVR4AWL4TydIhpZK1kpWOlg0w3ZXP6D2soBtG42jeI6ZmQTHzAxiTbSJsYLjO9HhP+WOmcuhciVnmHVQcJnp7DFvScowZorad/+V/fVzMdMT2g9Cv9guXGv/7pYOrXh2U+RRR3dSd9JRx6bIFc/ekqHI29JC6pJ5ZEh1yWkhkbcFeSjxgx3L2m1cb1C7bceyxA+CNjT/Ifff+/kDk2u/w/33/IeCMOSaWZ4glosqT3DNnNZQ7Cs58/3Ce5HL78iZH/vKVIaYlqzfdLu8Vi7dnvUbEza5Idt36tquZFldl6N5Z/POLof0XLK61mZCmJSWjVF9tEjUluu74IUXvgttuVIHE7YxSkaYhJZam7yiM9Pv82JYfl9nptxZaxMJE4YSPty+vF0+Y2up9d3wwijfjZbabqm/3bZ9ecKHsiGmRflnn1MW4pjHf9oLufyn2z3y1D6n8g8TZhxyzipLNPnAUpsOiuWimg52psrTZYnOWYNDTMuWBWa0tJb4rgq1UvmutpaYEbZlwU3CLJm/ayYjHW5/h7xWLn9Hh1vepDkyf7dE7MtT5LR4e7yYpHrkhOUpEfssBLq2pPhAqoSWKUkk7EDqkmK6RrCEzqDjhNDWNE+XSMvkJRDWlZTmCW0l0PHQGRZY5t1L83kT0Y3l2SItk5JAWHl2dCOBm+fPu3fo5/3v61RMCO9Jx2EEYYhb0rmNQMX/vm7gqOEJLcXTGw3CAuRNeyaPWwjR8PRqKQ1PDA/dpv+on9Shox52WFnx0KY8onHayrJzm87i5h9xGw/tfkev0jGsQizqezUKjk12hBMKJ4kbCqGPVNXudyyrShovGw5CgxsRICxF6aRmSjlBnHRzg7Gx8fKqEubI2rahQYdR1YgDIRQO7JvQyD52hoIQx0mxa0ODtW2Iozn1le2iIRdzwWewedyZzewidueOGqlsn1MvcnQpuVwLGG3/IR1hIKxCjelIDZ8ldqWz25jWAsnldEnK0Zxro19TGVb2ffIZEsIO89EIEDvKMPrzmBOQcKQ+rroye6NgRRxqR4U8EAkz0CL6uSGOm6KQCdWjvjRiSP1BPalCRS5iQYiEIvxuBMJEWgzSoHADcVMuN7IuqqTeyUPq22qFimFtxDyBBJEwNyt6TM88blFHao/6tWWhuuOM4SAK4EI4QmFHA+SEyWlp4EQoJ13cYGzMu7yszEIBOm2rVmHUNqwAIQabISNMRstmdhNWcFLsSm+0tjJH1MdRxO5Nx0WDMhCtgD6OKgZeljJqJKc9po8juskR9XN0Y1lZ3mWjLR9JCO1jRDMd0fpYC2VnvjBSEFg7wBENc0R9HFlb0xvF1+TBEpF68d+DHR6IOWVv2BECtxo46hOFUBd/APU57WIoEwJhIi2CdpyZX0m93BZicktMj1AS9dClteUFAUNUIEygRZCtik5zSxI9MubTBH1GOiHsiLJ3OCoSZkILa9PxiN0EbvhsAo8tdAf9Seepd36lGWHmtNANTv5Jd0z4QYyeo/UEJqxKRpg5LZx6btLPsOaEmdMyxYdlc8LMaJnikDlhclqmPiQnTEpLUIZEwkRagjYkEibQErwhkTAKCLQEbUgkzJQWc/0PstHHcfEdQ+UAAAAASUVORK5CYII=",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/layers.png": {
    "body": "iVBORw0KGgoAAAANSUhEUgAAABoAAAAaCAQAAAADQ4RFAAACf0lEQVR4AY1UM3gkARTePdvdoTxXKc+qTl3aU5U6b2Kbkz3Gtq3Zw6ziLGNPzrYx7946Tr6/ee/XeCQ4D3ykPtL5tHno4n0d/h3+xfuWHGLX81cn7r0iTNzjr7LrlxCqPtkbTQEHeqOrTy4Yyt3VCi/IOB0v7rVC7q45Q3Gr5K6jt+3Gl5nCoDD4MtO+j96Wu8atmhGqcNGHObuf8OM/x3AMx38+4Z2sPqzCxRFK2aF2e5Jol56XTLyggAMTL56XOMoS1W4pOyjUcGGQdZxU6qRh7B9Zp+PfpOFlqt0zyDZckPi1ttmIp03jX8gyJ8a/PG2yutpS/Vol7peZIbZcKBAEEheEIAgFbDkz5H6Zrkm2hVWGiXKiF4Ycw0RWKdtC16Q7qe3X4iOMxruonzegJzWaXFrU9utOSsLUmrc0YjeWYjCW4PDMADElpJSSQ0vQvA1Tm6/JlKnqFs1EGyZiFCqnRZTEJJJiKRYzVYzJck2Rm6P4iH+cmSY0YzimYa8l0EtTODFWhcMIMVqdsI2uiTvKmTisIDHJ3od5GILVhBCarCfVRmo4uTjkhrhzkiBV7SsaqS+TzrzM1qpGGUFt28pIySQHR6h7F6KSwGWm97ay+Z+ZqMcEjEWebE7wxCSQwpkhJqoZA5ivCdZDjJepuJ9IQjGGUmuXJdBFUygxVqVsxFsLMbDe8ZbDYVCGKxs+W080max1hFCarCfV+C1KATwcnvE9gRRuMP2prdbWGowm1KB1y+zwMMENkM755cJ2yPDtqhTI6ED1M/82yIDtC/4j4BijjeObflpO9I9MwXTCsSX8jWAFeHr05WoLTJ5G8IQVS/7vwR6ohirYM7f6HzYpogfS3R2OAAAAAElFTkSuQmCC",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/marker-icon-2x.png": {
    "body": "iVBORw0KGgoAAAANSUhEUgAAADIAAABSCAMAAAAhFXfZAAAC91BMVEVMaXEzeak2f7I4g7g3g7cua5gzeKg8hJo3grY4g7c3grU0gLI2frE0daAubJc2gbQwd6QzeKk2gLMtd5sxdKIua5g1frA2f7IydaM0e6w2fq41fK01eqo3grgubJgta5cxdKI1f7AydaQydaMxc6EubJgvbJkwcZ4ubZkwcJwubZgubJcydqUydKIxapgubJctbJcubZcubJcvbJYubJcvbZkubJctbJctbZcubJg2f7AubJcrbZcubJcubJcua5g3grY0fq8ubJcubJdEkdEwhsw6i88vhswuhcsuhMtBjMgthMsrg8srgss6is8qgcs8i9A9iMYtg8spgcoogMo7hcMngMonf8olfso4gr8kfck5iM8jfMk4iM8he8k1fro7itAgesk2hs8eecgzfLcofssdeMg0hc4cd8g2hcsxeLQbdsgZdcgxeLImfcszhM0vda4xgckzhM4xg84wf8Yxgs4udKsvfcQucqhUndROmdM1fK0wcZ8vb5w0eqpQm9MzeKhXoNVcpdYydKNWn9VZotVKltJFjsIwcJ1Rms9OlslLmtH///8+kc9epdYzd6dbo9VHkMM2f7FHmNBClM8ydqVcpNY9hro3gLM9hLczealQmcw3fa46f7A8gLMxc6I3eagyc6FIldJMl9JSnNRSntNNl9JPnNJFi75UnM9ZodVKksg8kM45jc09e6ZHltFBk883gbRBh7pDk9EwcaBzn784g7dKkcY2i81Om9M7j85Llc81is09g7Q4grY/j9A0eqxKmdFFltBEjcXf6fFImdBCiLxJl9FGlNFBi78yiMxVndEvbpo6js74+vx+psPP3+o/ks5HkcpGmNCjwdZCkNDM3ehYoNJEls+lxNkxh8xHks0+jdC1zd5Lg6r+/v/H2ufz9/o3jM3t8/edvdM/k89Th61OiLBSjbZklbaTt9BfptdjmL1AicBHj8hGk9FAgK1dkLNTjLRekrdClc/k7fM0icy0y9tgp9c4jc2NtM9Dlc8zicxeXZn3AAAAQ3RSTlMAHDdTb4yPA+LtnEQmC4L2EmHqB7XA0d0sr478x4/Yd5i1zOfyPkf1sLVq4Nh3FvjxopQ2/STNuFzUwFIwxKaejILpIBEV9wAABhVJREFUeF6s1NdyFEcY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",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/marker-icon.png": {
    "body": "iVBORw0KGgoAAAANSUhEUgAAABkAAAApCAYAAADAk4LOAAAFgUlEQVR4Aa1XA5BjWRTN2oW17d3YaZtr2962HUzbDNpjszW24mRt28p47v7zq/bXZtrp/lWnXr337j3nPCe85NcypgSFdugCpW5YoDAMRaIMqRi6aKq5E3YqDQO3qAwjVWrD8Ncq/RBpykd8oZUb/kaJutow8r1aP9II0WmLKLIsJyv1w/kqw9Ch2MYdB++12Onxee/QMwvf4/Dk/Lfp/i4nxTXtOoQ4pW5Aj7wpici1A9erdAN2OH64x8OSP9j3Ft3b7aWkTg/Fm91siTra0f9on5sQr9INejH6CUUUpavjFNq1B+Oadhxmnfa8RfEmN8VNAsQhPqF55xHkMzz3jSmChWU6f7/XZKNH+9+hBLOHYozuKQPxyMPUKkrX/K0uWnfFaJGS1QPRtZsOPtr3NsW0uyh6NNCOkU3Yz+bXbT3I8G3xE5EXLXtCXbbqwCO9zPQYPRTZ5vIDXD7U+w7rFDEoUUf7ibHIR4y6bLVPXrz8JVZEql13trxwue/uDivd3fkWRbS6/IA2bID4uk0UpF1N8qLlbBlXs4Ee7HLTfV1j54APvODnSfOWBqtKVvjgLKzF5YdEk5ewRkGlK0i33Eofffc7HT56jD7/6U+qH3Cx7SBLNntH5YIPvODnyfIXZYRVDPqgHtLs5ABHD3YzLuespb7t79FY34DjMwrVrcTuwlT55YMPvOBnRrJ4VXTdNnYug5ucHLBjEpt30701A3Ts+HEa73u6dT3FNWwflY86eMHPk+Yu+i6pzUpRrW7SNDg5JHR4KapmM5Wv2E8Tfcb1HoqqHMHU+uWDD7zg54mz5/2BSnizi9T1Dg4QQXLToGNCkb6tb1NU+QAlGr1++eADrzhn/u8Q2YZhQVlZ5+CAOtqfbhmaUCS1ezNFVm2imDbPmPng5wmz+gwh+oHDce0eUtQ6OGDIyR0uUhUsoO3vfDmmgOezH0mZN59x7MBi++WDL1g/eEiU3avlidO671bkLfwbw5XV2P8Pzo0ydy4t2/0eu33xYSOMOD8hTf4CrBtGMSoXfPLchX+J0ruSePw3LZeK0juPJbYzrhkH0io7B3k164hiGvawhOKMLkrQLyVpZg8rHFW7E2uHOL888IBPlNZ1FPzstSJM694fWr6RwpvcJK60+0HCILTBzZLFNdtAzJaohze60T8qBzyh5ZuOg5e7uwQppofEmf2++DYvmySqGBuKaicF1blQjhuHdvCIMvp8whTTfZzI7RldpwtSzL+F1+wkdZ2TBOW2gIF88PBTzD/gpeREAMEbxnJcaJHNHrpzji0gQCS6hdkEeYt9DF/2qPcEC8RM28Hwmr3sdNyht00byAut2k3gufWNtgtOEOFGUwcXWNDbdNbpgBGxEvKkOQsxivJx33iow0Vw5S6SVTrpVq11ysA2Rp7gTfPfktc6zhtXBBC+adRLshf6sG2RfHPZ5EAc4sVZ83yCN00Fk/4kggu40ZTvIEm5g24qtU4KjBrx/BTTH8ifVASAG7gKrnWxJDcU7x8X6Ecczhm3o6YicvsLXWfh3Ch1W0k8x0nXF+0fFxgt4phz8QvypiwCCFKMqXCnqXExjq10beH+UUA7+nG6mdG/Pu0f3LgFcGrl2s0kNNjpmoJ9o4B29CMO8dMT4Q5ox8uitF6fqsrJOr8qnwNbRzv6hSnG5wP+64C7h9lp30hKNtKdWjtdkbuPA19nJ7Tz3zR/ibgARbhb4AlhavcBebmTHcFl2fvYEnW0ox9xMxKBS8btJ+KiEbq9zA4RthQXDhPa0T9TEe69gWupwc6uBUphquXgf+/FrIjweHQS4/pduMe5ERUMHUd9xv8ZR98CxkS4F2n3EUrUZ10EYNw7BWm9x1GiPssi3GgiGRDKWRYZfXlON+dfNbM+GgIwYdwAAAAASUVORK5CYII=",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/marker-shadow.png": {
    "body": "iVBORw0KGgoAAAANSUhEUgAAACkAAAApCAQAAAACach9AAACMUlEQVR4Ae3ShY7jQBAE0Aoz/f9/HTMzhg1zrdKUrJbdx+Kd2nD8VNudfsL/Th///dyQN2TH6f3y/BGpC379rV+S+qqetBOxImNQXL8JCAr2V4iMQXHGNJxeCfZXhSRBcQMfvkOWUdtfzlLgAENmZDcmo2TVmt8OSM2eXxBp3DjHSMFutqS7SbmemzBiR+xpKCNUIRkdkkYxhAkyGoBvyQFEJEefwSmmvBfJuJ6aKqKWnAkvGZOaZXTUgFqYULWNSHUckZuR1HIIimUExutRxwzOLROIG4vKmCKQt364mIlhSyzAf1m9lHZHJZrlAOMMztRRiKimp/rpdJDc9Awry5xTZCte7FHtuS8wJgeYGrex28xNTd086Dik7vUMscQOa8y4DoGtCCSkAKlNwpgNtphjrC6MIHUkR6YWxxs6Sc5xqn222mmCRFzIt8lEdKx+ikCtg91qS2WpwVfBelJCiQJwvzixfI9cxZQWgiSJelKnwBElKYtDOb2MFbhmUigbReQBV0Cg4+qMXSxXSyGUn4UbF8l+7qdSGnTC0XLCmahIgUHLhLOhpVCtw4CzYXvLQWQbJNmxoCsOKAxSgBJno75avolkRw8iIAFcsdc02e9iyCd8tHwmeSSoKTowIgvscSGZUOA7PuCN5b2BX9mQM7S0wYhMNU74zgsPBj3HU7wguAfnxxjFQGBE6pwN+GjME9zHY7zGp8wVxMShYX9NXvEWD3HbwJf4giO4CFIQxXScH1/TM+04kkBiAAAAAElFTkSuQmCC",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/spritesheet-2x.png": {
    "body": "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",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/spritesheet.png": {
    "body": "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",
    "type": "image/png",
    "encoding": "base64"
  },
  "vendor/leaflet/images/spritesheet.svg": {
    "body": '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<svg\n   xmlns:dc="http://purl.org/dc/elements/1.1/"\n   xmlns:cc="http://creativecommons.org/ns#"\n   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"\n   xmlns:svg="http://www.w3.org/2000/svg"\n   xmlns="http://www.w3.org/2000/svg"\n   xmlns:xlink="http://www.w3.org/1999/xlink"\n   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"\n   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"\n   viewBox="0 0 600 60"\n   height="60"\n   width="600"\n   id="svg4225"\n   version="1.1"\n   inkscape:version="0.91 r13725"\n   sodipodi:docname="spritesheet.svg"\n   inkscape:export-filename="/home/fpuga/development/upstream/icarto.Leaflet.draw/src/images/spritesheet-2x.png"\n   inkscape:export-xdpi="90"\n   inkscape:export-ydpi="90">\n  <metadata\n     id="metadata4258">\n    <rdf:RDF>\n      <cc:Work\n         rdf:about="">\n        <dc:format>image/svg+xml</dc:format>\n        <dc:type\n           rdf:resource="http://purl.org/dc/dcmitype/StillImage" />\n        <dc:title />\n      </cc:Work>\n    </rdf:RDF>\n  </metadata>\n  <defs\n     id="defs4256" />\n  <sodipodi:namedview\n     pagecolor="#ffffff"\n     bordercolor="#666666"\n     borderopacity="1"\n     objecttolerance="10"\n     gridtolerance="10"\n     guidetolerance="10"\n     inkscape:pageopacity="0"\n     inkscape:pageshadow="2"\n     inkscape:window-width="1920"\n     inkscape:window-height="1056"\n     id="namedview4254"\n     showgrid="false"\n     inkscape:zoom="1.3101852"\n     inkscape:cx="237.56928"\n     inkscape:cy="7.2419621"\n     inkscape:window-x="1920"\n     inkscape:window-y="24"\n     inkscape:window-maximized="1"\n     inkscape:current-layer="svg4225" />\n  <g\n     id="enabled"\n     style="fill:#464646;fill-opacity:1">\n    <g\n       id="polyline"\n       style="fill:#464646;fill-opacity:1">\n      <path\n         d="m 18,36 0,6 6,0 0,-6 -6,0 z m 4,4 -2,0 0,-2 2,0 0,2 z"\n         id="path4229"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n      <path\n         d="m 36,18 0,6 6,0 0,-6 -6,0 z m 4,4 -2,0 0,-2 2,0 0,2 z"\n         id="path4231"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n      <path\n         d="m 23.142,39.145 -2.285,-2.29 16,-15.998 2.285,2.285 z"\n         id="path4233"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n    </g>\n    <path\n       id="polygon"\n       d="M 100,24.565 97.904,39.395 83.07,42 76,28.773 86.463,18 Z"\n       inkscape:connector-curvature="0"\n       style="fill:#464646;fill-opacity:1" />\n    <path\n       id="rectangle"\n       d="m 140,20 20,0 0,20 -20,0 z"\n       inkscape:connector-curvature="0"\n       style="fill:#464646;fill-opacity:1" />\n    <path\n       id="circle"\n       d="m 221,30 c 0,6.078 -4.926,11 -11,11 -6.074,0 -11,-4.922 -11,-11 0,-6.074 4.926,-11 11,-11 6.074,0 11,4.926 11,11 z"\n       inkscape:connector-curvature="0"\n       style="fill:#464646;fill-opacity:1" />\n    <path\n       id="marker"\n       d="m 270,19 c -4.971,0 -9,4.029 -9,9 0,4.971 5.001,12 9,14 4.001,-2 9,-9.029 9,-14 0,-4.971 -4.029,-9 -9,-9 z m 0,12.5 c -2.484,0 -4.5,-2.014 -4.5,-4.5 0,-2.484 2.016,-4.5 4.5,-4.5 2.485,0 4.5,2.016 4.5,4.5 0,2.486 -2.015,4.5 -4.5,4.5 z"\n       inkscape:connector-curvature="0"\n       style="fill:#464646;fill-opacity:1" />\n    <g\n       id="edit"\n       style="fill:#464646;fill-opacity:1">\n      <path\n         d="m 337,30.156 0,0.407 0,5.604 c 0,1.658 -1.344,3 -3,3 l -10,0 c -1.655,0 -3,-1.342 -3,-3 l 0,-10 c 0,-1.657 1.345,-3 3,-3 l 6.345,0 3.19,-3.17 -9.535,0 c -3.313,0 -6,2.687 -6,6 l 0,10 c 0,3.313 2.687,6 6,6 l 10,0 c 3.314,0 6,-2.687 6,-6 l 0,-8.809 -3,2.968"\n         id="path4240"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n      <path\n         d="m 338.72,24.637 -8.892,8.892 -2.828,0 0,-2.829 8.89,-8.89 z"\n         id="path4242"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n      <path\n         d="m 338.697,17.826 4,0 0,4 -4,0 z"\n         transform="matrix(-0.70698336,-0.70723018,0.70723018,-0.70698336,567.55917,274.78273)"\n         id="path4244"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n    </g>\n    <g\n       id="remove"\n       style="fill:#464646;fill-opacity:1">\n      <path\n         d="m 381,42 18,0 0,-18 -18,0 0,18 z m 14,-16 2,0 0,14 -2,0 0,-14 z m -4,0 2,0 0,14 -2,0 0,-14 z m -4,0 2,0 0,14 -2,0 0,-14 z m -4,0 2,0 0,14 -2,0 0,-14 z"\n         id="path4247"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n      <path\n         d="m 395,20 0,-4 -10,0 0,4 -6,0 0,2 22,0 0,-2 -6,0 z m -2,0 -6,0 0,-2 6,0 0,2 z"\n         id="path4249"\n         inkscape:connector-curvature="0"\n         style="fill:#464646;fill-opacity:1" />\n    </g>\n  </g>\n  <g\n     id="disabled"\n     transform="translate(120,0)"\n     style="fill:#bbbbbb">\n    <use\n       xlink:href="#edit"\n       id="edit-disabled"\n       x="0"\n       y="0"\n       width="100%"\n       height="100%" />\n    <use\n       xlink:href="#remove"\n       id="remove-disabled"\n       x="0"\n       y="0"\n       width="100%"\n       height="100%" />\n  </g>\n  <path\n     style="fill:none;stroke:#464646;stroke-width:2;stroke-miterlimit:4;stroke-dasharray:none;stroke-opacity:1"\n     id="circle-3"\n     d="m 581.65725,30 c 0,6.078 -4.926,11 -11,11 -6.074,0 -11,-4.922 -11,-11 0,-6.074 4.926,-11 11,-11 6.074,0 11,4.926 11,11 z"\n     inkscape:connector-curvature="0" />\n</svg>\n',
    "type": "image/svg+xml",
    "encoding": "utf8"
  },
  "vendor/leaflet/leaflet-heat.js": {
    "body": '/*\n (c) 2014, Vladimir Agafonkin\n simpleheat, a tiny JavaScript library for drawing heatmaps with Canvas\n https://github.com/mourner/simpleheat\n*/\n!function(){"use strict";function t(i){return this instanceof t?(this._canvas=i="string"==typeof i?document.getElementById(i):i,this._ctx=i.getContext("2d"),this._width=i.width,this._height=i.height,this._max=1,void this.clear()):new t(i)}t.prototype={defaultRadius:25,defaultGradient:{.4:"blue",.6:"cyan",.7:"lime",.8:"yellow",1:"red"},data:function(t,i){return this._data=t,this},max:function(t){return this._max=t,this},add:function(t){return this._data.push(t),this},clear:function(){return this._data=[],this},radius:function(t,i){i=i||15;var a=this._circle=document.createElement("canvas"),s=a.getContext("2d"),e=this._r=t+i;return a.width=a.height=2*e,s.shadowOffsetX=s.shadowOffsetY=200,s.shadowBlur=i,s.shadowColor="black",s.beginPath(),s.arc(e-200,e-200,t,0,2*Math.PI,!0),s.closePath(),s.fill(),this},gradient:function(t){var i=document.createElement("canvas"),a=i.getContext("2d"),s=a.createLinearGradient(0,0,0,256);i.width=1,i.height=256;for(var e in t)s.addColorStop(e,t[e]);return a.fillStyle=s,a.fillRect(0,0,1,256),this._grad=a.getImageData(0,0,1,256).data,this},draw:function(t){this._circle||this.radius(this.defaultRadius),this._grad||this.gradient(this.defaultGradient);var i=this._ctx;i.clearRect(0,0,this._width,this._height);for(var a,s=0,e=this._data.length;e>s;s++)a=this._data[s],i.globalAlpha=Math.max(a[2]/this._max,t||.05),i.drawImage(this._circle,a[0]-this._r,a[1]-this._r);var n=i.getImageData(0,0,this._width,this._height);return this._colorize(n.data,this._grad),i.putImageData(n,0,0),this},_colorize:function(t,i){for(var a,s=3,e=t.length;e>s;s+=4)a=4*t[s],a&&(t[s-3]=i[a],t[s-2]=i[a+1],t[s-1]=i[a+2])}},window.simpleheat=t}(),/*\n (c) 2014, Vladimir Agafonkin\n Leaflet.heat, a tiny and fast heatmap plugin for Leaflet.\n https://github.com/Leaflet/Leaflet.heat\n*/\nL.HeatLayer=(L.Layer?L.Layer:L.Class).extend({initialize:function(t,i){this._latlngs=t,L.setOptions(this,i)},setLatLngs:function(t){return this._latlngs=t,this.redraw()},addLatLng:function(t){return this._latlngs.push(t),this.redraw()},setOptions:function(t){return L.setOptions(this,t),this._heat&&this._updateOptions(),this.redraw()},redraw:function(){return!this._heat||this._frame||this._map._animating||(this._frame=L.Util.requestAnimFrame(this._redraw,this)),this},onAdd:function(t){this._map=t,this._canvas||this._initCanvas(),t._panes.overlayPane.appendChild(this._canvas),t.on("moveend",this._reset,this),t.options.zoomAnimation&&L.Browser.any3d&&t.on("zoomanim",this._animateZoom,this),this._reset()},onRemove:function(t){t.getPanes().overlayPane.removeChild(this._canvas),t.off("moveend",this._reset,this),t.options.zoomAnimation&&t.off("zoomanim",this._animateZoom,this)},addTo:function(t){return t.addLayer(this),this},_initCanvas:function(){var t=this._canvas=L.DomUtil.create("canvas","leaflet-heatmap-layer leaflet-layer"),i=L.DomUtil.testProp(["transformOrigin","WebkitTransformOrigin","msTransformOrigin"]);t.style[i]="50% 50%";var a=this._map.getSize();t.width=a.x,t.height=a.y;var s=this._map.options.zoomAnimation&&L.Browser.any3d;L.DomUtil.addClass(t,"leaflet-zoom-"+(s?"animated":"hide")),this._heat=simpleheat(t),this._updateOptions()},_updateOptions:function(){this._heat.radius(this.options.radius||this._heat.defaultRadius,this.options.blur),this.options.gradient&&this._heat.gradient(this.options.gradient),this.options.max&&this._heat.max(this.options.max)},_reset:function(){var t=this._map.containerPointToLayerPoint([0,0]);L.DomUtil.setPosition(this._canvas,t);var i=this._map.getSize();this._heat._width!==i.x&&(this._canvas.width=this._heat._width=i.x),this._heat._height!==i.y&&(this._canvas.height=this._heat._height=i.y),this._redraw()},_redraw:function(){var t,i,a,s,e,n,h,o,r,d=[],_=this._heat._r,l=this._map.getSize(),m=new L.Bounds(L.point([-_,-_]),l.add([_,_])),c=void 0===this.options.max?1:this.options.max,u=void 0===this.options.maxZoom?this._map.getMaxZoom():this.options.maxZoom,f=1/Math.pow(2,Math.max(0,Math.min(u-this._map.getZoom(),12))),g=_/2,p=[],v=this._map._getMapPanePos(),w=v.x%g,y=v.y%g;for(t=0,i=this._latlngs.length;i>t;t++)if(a=this._map.latLngToContainerPoint(this._latlngs[t]),m.contains(a)){e=Math.floor((a.x-w)/g)+2,n=Math.floor((a.y-y)/g)+2;var x=void 0!==this._latlngs[t].alt?this._latlngs[t].alt:void 0!==this._latlngs[t][2]?+this._latlngs[t][2]:1;r=x*f,p[n]=p[n]||[],s=p[n][e],s?(s[0]=(s[0]*s[2]+a.x*r)/(s[2]+r),s[1]=(s[1]*s[2]+a.y*r)/(s[2]+r),s[2]+=r):p[n][e]=[a.x,a.y,r]}for(t=0,i=p.length;i>t;t++)if(p[t])for(h=0,o=p[t].length;o>h;h++)s=p[t][h],s&&d.push([Math.round(s[0]),Math.round(s[1]),Math.min(s[2],c)]);this._heat.data(d).draw(this.options.minOpacity),this._frame=null},_animateZoom:function(t){var i=this._map.getZoomScale(t.zoom),a=this._map._getCenterOffset(t.center)._multiplyBy(-i).subtract(this._map._getMapPanePos());L.DomUtil.setTransform?L.DomUtil.setTransform(this._canvas,a,i):this._canvas.style[L.DomUtil.TRANSFORM]=L.DomUtil.getTranslateString(a)+" scale("+i+")"}}),L.heatLayer=function(t,i){return new L.HeatLayer(t,i)};',
    "type": "text/javascript; charset=utf-8",
    "encoding": "utf8"
  },
  "vendor/leaflet/leaflet.css": {
    "body": `/* required styles */\r
\r
.leaflet-pane,\r
.leaflet-tile,\r
.leaflet-marker-icon,\r
.leaflet-marker-shadow,\r
.leaflet-tile-container,\r
.leaflet-pane > svg,\r
.leaflet-pane > canvas,\r
.leaflet-zoom-box,\r
.leaflet-image-layer,\r
.leaflet-layer {\r
	position: absolute;\r
	left: 0;\r
	top: 0;\r
	}\r
.leaflet-container {\r
	overflow: hidden;\r
	}\r
.leaflet-tile,\r
.leaflet-marker-icon,\r
.leaflet-marker-shadow {\r
	-webkit-user-select: none;\r
	   -moz-user-select: none;\r
	        user-select: none;\r
	  -webkit-user-drag: none;\r
	}\r
/* Prevents IE11 from highlighting tiles in blue */\r
.leaflet-tile::selection {\r
	background: transparent;\r
}\r
/* Safari renders non-retina tile on retina better with this, but Chrome is worse */\r
.leaflet-safari .leaflet-tile {\r
	image-rendering: -webkit-optimize-contrast;\r
	}\r
/* hack that prevents hw layers "stretching" when loading new tiles */\r
.leaflet-safari .leaflet-tile-container {\r
	width: 1600px;\r
	height: 1600px;\r
	-webkit-transform-origin: 0 0;\r
	}\r
.leaflet-marker-icon,\r
.leaflet-marker-shadow {\r
	display: block;\r
	}\r
/* .leaflet-container svg: reset svg max-width decleration shipped in Joomla! (joomla.org) 3.x */\r
/* .leaflet-container img: map is broken in FF if you have max-width: 100% on tiles */\r
.leaflet-container .leaflet-overlay-pane svg {\r
	max-width: none !important;\r
	max-height: none !important;\r
	}\r
.leaflet-container .leaflet-marker-pane img,\r
.leaflet-container .leaflet-shadow-pane img,\r
.leaflet-container .leaflet-tile-pane img,\r
.leaflet-container img.leaflet-image-layer,\r
.leaflet-container .leaflet-tile {\r
	max-width: none !important;\r
	max-height: none !important;\r
	width: auto;\r
	padding: 0;\r
	}\r
\r
.leaflet-container img.leaflet-tile {\r
	/* See: https://bugs.chromium.org/p/chromium/issues/detail?id=600120 */\r
	mix-blend-mode: plus-lighter;\r
}\r
\r
.leaflet-container.leaflet-touch-zoom {\r
	-ms-touch-action: pan-x pan-y;\r
	touch-action: pan-x pan-y;\r
	}\r
.leaflet-container.leaflet-touch-drag {\r
	-ms-touch-action: pinch-zoom;\r
	/* Fallback for FF which doesn't support pinch-zoom */\r
	touch-action: none;\r
	touch-action: pinch-zoom;\r
}\r
.leaflet-container.leaflet-touch-drag.leaflet-touch-zoom {\r
	-ms-touch-action: none;\r
	touch-action: none;\r
}\r
.leaflet-container {\r
	-webkit-tap-highlight-color: transparent;\r
}\r
.leaflet-container a {\r
	-webkit-tap-highlight-color: rgba(51, 181, 229, 0.4);\r
}\r
.leaflet-tile {\r
	filter: inherit;\r
	visibility: hidden;\r
	}\r
.leaflet-tile-loaded {\r
	visibility: inherit;\r
	}\r
.leaflet-zoom-box {\r
	width: 0;\r
	height: 0;\r
	-moz-box-sizing: border-box;\r
	     box-sizing: border-box;\r
	z-index: 800;\r
	}\r
/* workaround for https://bugzilla.mozilla.org/show_bug.cgi?id=888319 */\r
.leaflet-overlay-pane svg {\r
	-moz-user-select: none;\r
	}\r
\r
.leaflet-pane         { z-index: 400; }\r
\r
.leaflet-tile-pane    { z-index: 200; }\r
.leaflet-overlay-pane { z-index: 400; }\r
.leaflet-shadow-pane  { z-index: 500; }\r
.leaflet-marker-pane  { z-index: 600; }\r
.leaflet-tooltip-pane   { z-index: 650; }\r
.leaflet-popup-pane   { z-index: 700; }\r
\r
.leaflet-map-pane canvas { z-index: 100; }\r
.leaflet-map-pane svg    { z-index: 200; }\r
\r
.leaflet-vml-shape {\r
	width: 1px;\r
	height: 1px;\r
	}\r
.lvml {\r
	behavior: url(#default#VML);\r
	display: inline-block;\r
	position: absolute;\r
	}\r
\r
\r
/* control positioning */\r
\r
.leaflet-control {\r
	position: relative;\r
	z-index: 800;\r
	pointer-events: visiblePainted; /* IE 9-10 doesn't have auto */\r
	pointer-events: auto;\r
	}\r
.leaflet-top,\r
.leaflet-bottom {\r
	position: absolute;\r
	z-index: 1000;\r
	pointer-events: none;\r
	}\r
.leaflet-top {\r
	top: 0;\r
	}\r
.leaflet-right {\r
	right: 0;\r
	}\r
.leaflet-bottom {\r
	bottom: 0;\r
	}\r
.leaflet-left {\r
	left: 0;\r
	}\r
.leaflet-control {\r
	float: left;\r
	clear: both;\r
	}\r
.leaflet-right .leaflet-control {\r
	float: right;\r
	}\r
.leaflet-top .leaflet-control {\r
	margin-top: 10px;\r
	}\r
.leaflet-bottom .leaflet-control {\r
	margin-bottom: 10px;\r
	}\r
.leaflet-left .leaflet-control {\r
	margin-left: 10px;\r
	}\r
.leaflet-right .leaflet-control {\r
	margin-right: 10px;\r
	}\r
\r
\r
/* zoom and fade animations */\r
\r
.leaflet-fade-anim .leaflet-popup {\r
	opacity: 0;\r
	-webkit-transition: opacity 0.2s linear;\r
	   -moz-transition: opacity 0.2s linear;\r
	        transition: opacity 0.2s linear;\r
	}\r
.leaflet-fade-anim .leaflet-map-pane .leaflet-popup {\r
	opacity: 1;\r
	}\r
.leaflet-zoom-animated {\r
	-webkit-transform-origin: 0 0;\r
	    -ms-transform-origin: 0 0;\r
	        transform-origin: 0 0;\r
	}\r
svg.leaflet-zoom-animated {\r
	will-change: transform;\r
}\r
\r
.leaflet-zoom-anim .leaflet-zoom-animated {\r
	-webkit-transition: -webkit-transform 0.25s cubic-bezier(0,0,0.25,1);\r
	   -moz-transition:    -moz-transform 0.25s cubic-bezier(0,0,0.25,1);\r
	        transition:         transform 0.25s cubic-bezier(0,0,0.25,1);\r
	}\r
.leaflet-zoom-anim .leaflet-tile,\r
.leaflet-pan-anim .leaflet-tile {\r
	-webkit-transition: none;\r
	   -moz-transition: none;\r
	        transition: none;\r
	}\r
\r
.leaflet-zoom-anim .leaflet-zoom-hide {\r
	visibility: hidden;\r
	}\r
\r
\r
/* cursors */\r
\r
.leaflet-interactive {\r
	cursor: pointer;\r
	}\r
.leaflet-grab {\r
	cursor: -webkit-grab;\r
	cursor:    -moz-grab;\r
	cursor:         grab;\r
	}\r
.leaflet-crosshair,\r
.leaflet-crosshair .leaflet-interactive {\r
	cursor: crosshair;\r
	}\r
.leaflet-popup-pane,\r
.leaflet-control {\r
	cursor: auto;\r
	}\r
.leaflet-dragging .leaflet-grab,\r
.leaflet-dragging .leaflet-grab .leaflet-interactive,\r
.leaflet-dragging .leaflet-marker-draggable {\r
	cursor: move;\r
	cursor: -webkit-grabbing;\r
	cursor:    -moz-grabbing;\r
	cursor:         grabbing;\r
	}\r
\r
/* marker & overlays interactivity */\r
.leaflet-marker-icon,\r
.leaflet-marker-shadow,\r
.leaflet-image-layer,\r
.leaflet-pane > svg path,\r
.leaflet-tile-container {\r
	pointer-events: none;\r
	}\r
\r
.leaflet-marker-icon.leaflet-interactive,\r
.leaflet-image-layer.leaflet-interactive,\r
.leaflet-pane > svg path.leaflet-interactive,\r
svg.leaflet-image-layer.leaflet-interactive path {\r
	pointer-events: visiblePainted; /* IE 9-10 doesn't have auto */\r
	pointer-events: auto;\r
	}\r
\r
/* visual tweaks */\r
\r
.leaflet-container {\r
	background: #ddd;\r
	outline-offset: 1px;\r
	}\r
.leaflet-container a {\r
	color: #0078A8;\r
	}\r
.leaflet-zoom-box {\r
	border: 2px dotted #38f;\r
	background: rgba(255,255,255,0.5);\r
	}\r
\r
\r
/* general typography */\r
.leaflet-container {\r
	font-family: "Helvetica Neue", Arial, Helvetica, sans-serif;\r
	font-size: 12px;\r
	font-size: 0.75rem;\r
	line-height: 1.5;\r
	}\r
\r
\r
/* general toolbar styles */\r
\r
.leaflet-bar {\r
	box-shadow: 0 1px 5px rgba(0,0,0,0.65);\r
	border-radius: 4px;\r
	}\r
.leaflet-bar a {\r
	background-color: #fff;\r
	border-bottom: 1px solid #ccc;\r
	width: 26px;\r
	height: 26px;\r
	line-height: 26px;\r
	display: block;\r
	text-align: center;\r
	text-decoration: none;\r
	color: black;\r
	}\r
.leaflet-bar a,\r
.leaflet-control-layers-toggle {\r
	background-position: 50% 50%;\r
	background-repeat: no-repeat;\r
	display: block;\r
	}\r
.leaflet-bar a:hover,\r
.leaflet-bar a:focus {\r
	background-color: #f4f4f4;\r
	}\r
.leaflet-bar a:first-child {\r
	border-top-left-radius: 4px;\r
	border-top-right-radius: 4px;\r
	}\r
.leaflet-bar a:last-child {\r
	border-bottom-left-radius: 4px;\r
	border-bottom-right-radius: 4px;\r
	border-bottom: none;\r
	}\r
.leaflet-bar a.leaflet-disabled {\r
	cursor: default;\r
	background-color: #f4f4f4;\r
	color: #bbb;\r
	}\r
\r
.leaflet-touch .leaflet-bar a {\r
	width: 30px;\r
	height: 30px;\r
	line-height: 30px;\r
	}\r
.leaflet-touch .leaflet-bar a:first-child {\r
	border-top-left-radius: 2px;\r
	border-top-right-radius: 2px;\r
	}\r
.leaflet-touch .leaflet-bar a:last-child {\r
	border-bottom-left-radius: 2px;\r
	border-bottom-right-radius: 2px;\r
	}\r
\r
/* zoom control */\r
\r
.leaflet-control-zoom-in,\r
.leaflet-control-zoom-out {\r
	font: bold 18px 'Lucida Console', Monaco, monospace;\r
	text-indent: 1px;\r
	}\r
\r
.leaflet-touch .leaflet-control-zoom-in, .leaflet-touch .leaflet-control-zoom-out  {\r
	font-size: 22px;\r
	}\r
\r
\r
/* layers control */\r
\r
.leaflet-control-layers {\r
	box-shadow: 0 1px 5px rgba(0,0,0,0.4);\r
	background: #fff;\r
	border-radius: 5px;\r
	}\r
.leaflet-control-layers-toggle {\r
	background-image: url(images/layers.png);\r
	width: 36px;\r
	height: 36px;\r
	}\r
.leaflet-retina .leaflet-control-layers-toggle {\r
	background-image: url(images/layers-2x.png);\r
	background-size: 26px 26px;\r
	}\r
.leaflet-touch .leaflet-control-layers-toggle {\r
	width: 44px;\r
	height: 44px;\r
	}\r
.leaflet-control-layers .leaflet-control-layers-list,\r
.leaflet-control-layers-expanded .leaflet-control-layers-toggle {\r
	display: none;\r
	}\r
.leaflet-control-layers-expanded .leaflet-control-layers-list {\r
	display: block;\r
	position: relative;\r
	}\r
.leaflet-control-layers-expanded {\r
	padding: 6px 10px 6px 6px;\r
	color: #333;\r
	background: #fff;\r
	}\r
.leaflet-control-layers-scrollbar {\r
	overflow-y: scroll;\r
	overflow-x: hidden;\r
	padding-right: 5px;\r
	}\r
.leaflet-control-layers-selector {\r
	margin-top: 2px;\r
	position: relative;\r
	top: 1px;\r
	}\r
.leaflet-control-layers label {\r
	display: block;\r
	font-size: 13px;\r
	font-size: 1.08333em;\r
	}\r
.leaflet-control-layers-separator {\r
	height: 0;\r
	border-top: 1px solid #ddd;\r
	margin: 5px -10px 5px -6px;\r
	}\r
\r
/* Default icon URLs */\r
.leaflet-default-icon-path { /* used only in path-guessing heuristic, see L.Icon.Default */\r
	background-image: url(images/marker-icon.png);\r
	}\r
\r
\r
/* attribution and scale controls */\r
\r
.leaflet-container .leaflet-control-attribution {\r
	background: #fff;\r
	background: rgba(255, 255, 255, 0.8);\r
	margin: 0;\r
	}\r
.leaflet-control-attribution,\r
.leaflet-control-scale-line {\r
	padding: 0 5px;\r
	color: #333;\r
	line-height: 1.4;\r
	}\r
.leaflet-control-attribution a {\r
	text-decoration: none;\r
	}\r
.leaflet-control-attribution a:hover,\r
.leaflet-control-attribution a:focus {\r
	text-decoration: underline;\r
	}\r
.leaflet-attribution-flag {\r
	display: inline !important;\r
	vertical-align: baseline !important;\r
	width: 1em;\r
	height: 0.6669em;\r
	}\r
.leaflet-left .leaflet-control-scale {\r
	margin-left: 5px;\r
	}\r
.leaflet-bottom .leaflet-control-scale {\r
	margin-bottom: 5px;\r
	}\r
.leaflet-control-scale-line {\r
	border: 2px solid #777;\r
	border-top: none;\r
	line-height: 1.1;\r
	padding: 2px 5px 1px;\r
	white-space: nowrap;\r
	-moz-box-sizing: border-box;\r
	     box-sizing: border-box;\r
	background: rgba(255, 255, 255, 0.8);\r
	text-shadow: 1px 1px #fff;\r
	}\r
.leaflet-control-scale-line:not(:first-child) {\r
	border-top: 2px solid #777;\r
	border-bottom: none;\r
	margin-top: -2px;\r
	}\r
.leaflet-control-scale-line:not(:first-child):not(:last-child) {\r
	border-bottom: 2px solid #777;\r
	}\r
\r
.leaflet-touch .leaflet-control-attribution,\r
.leaflet-touch .leaflet-control-layers,\r
.leaflet-touch .leaflet-bar {\r
	box-shadow: none;\r
	}\r
.leaflet-touch .leaflet-control-layers,\r
.leaflet-touch .leaflet-bar {\r
	border: 2px solid rgba(0,0,0,0.2);\r
	background-clip: padding-box;\r
	}\r
\r
\r
/* popup */\r
\r
.leaflet-popup {\r
	position: absolute;\r
	text-align: center;\r
	margin-bottom: 20px;\r
	}\r
.leaflet-popup-content-wrapper {\r
	padding: 1px;\r
	text-align: left;\r
	border-radius: 12px;\r
	}\r
.leaflet-popup-content {\r
	margin: 13px 24px 13px 20px;\r
	line-height: 1.3;\r
	font-size: 13px;\r
	font-size: 1.08333em;\r
	min-height: 1px;\r
	}\r
.leaflet-popup-content p {\r
	margin: 17px 0;\r
	margin: 1.3em 0;\r
	}\r
.leaflet-popup-tip-container {\r
	width: 40px;\r
	height: 20px;\r
	position: absolute;\r
	left: 50%;\r
	margin-top: -1px;\r
	margin-left: -20px;\r
	overflow: hidden;\r
	pointer-events: none;\r
	}\r
.leaflet-popup-tip {\r
	width: 17px;\r
	height: 17px;\r
	padding: 1px;\r
\r
	margin: -10px auto 0;\r
	pointer-events: auto;\r
\r
	-webkit-transform: rotate(45deg);\r
	   -moz-transform: rotate(45deg);\r
	    -ms-transform: rotate(45deg);\r
	        transform: rotate(45deg);\r
	}\r
.leaflet-popup-content-wrapper,\r
.leaflet-popup-tip {\r
	background: white;\r
	color: #333;\r
	box-shadow: 0 3px 14px rgba(0,0,0,0.4);\r
	}\r
.leaflet-container a.leaflet-popup-close-button {\r
	position: absolute;\r
	top: 0;\r
	right: 0;\r
	border: none;\r
	text-align: center;\r
	width: 24px;\r
	height: 24px;\r
	font: 16px/24px Tahoma, Verdana, sans-serif;\r
	color: #757575;\r
	text-decoration: none;\r
	background: transparent;\r
	}\r
.leaflet-container a.leaflet-popup-close-button:hover,\r
.leaflet-container a.leaflet-popup-close-button:focus {\r
	color: #585858;\r
	}\r
.leaflet-popup-scrolled {\r
	overflow: auto;\r
	}\r
\r
.leaflet-oldie .leaflet-popup-content-wrapper {\r
	-ms-zoom: 1;\r
	}\r
.leaflet-oldie .leaflet-popup-tip {\r
	width: 24px;\r
	margin: 0 auto;\r
\r
	-ms-filter: "progid:DXImageTransform.Microsoft.Matrix(M11=0.70710678, M12=0.70710678, M21=-0.70710678, M22=0.70710678)";\r
	filter: progid:DXImageTransform.Microsoft.Matrix(M11=0.70710678, M12=0.70710678, M21=-0.70710678, M22=0.70710678);\r
	}\r
\r
.leaflet-oldie .leaflet-control-zoom,\r
.leaflet-oldie .leaflet-control-layers,\r
.leaflet-oldie .leaflet-popup-content-wrapper,\r
.leaflet-oldie .leaflet-popup-tip {\r
	border: 1px solid #999;\r
	}\r
\r
\r
/* div icon */\r
\r
.leaflet-div-icon {\r
	background: #fff;\r
	border: 1px solid #666;\r
	}\r
\r
\r
/* Tooltip */\r
/* Base styles for the element that has a tooltip */\r
.leaflet-tooltip {\r
	position: absolute;\r
	padding: 6px;\r
	background-color: #fff;\r
	border: 1px solid #fff;\r
	border-radius: 3px;\r
	color: #222;\r
	white-space: nowrap;\r
	-webkit-user-select: none;\r
	-moz-user-select: none;\r
	-ms-user-select: none;\r
	user-select: none;\r
	pointer-events: none;\r
	box-shadow: 0 1px 3px rgba(0,0,0,0.4);\r
	}\r
.leaflet-tooltip.leaflet-interactive {\r
	cursor: pointer;\r
	pointer-events: auto;\r
	}\r
.leaflet-tooltip-top:before,\r
.leaflet-tooltip-bottom:before,\r
.leaflet-tooltip-left:before,\r
.leaflet-tooltip-right:before {\r
	position: absolute;\r
	pointer-events: none;\r
	border: 6px solid transparent;\r
	background: transparent;\r
	content: "";\r
	}\r
\r
/* Directions */\r
\r
.leaflet-tooltip-bottom {\r
	margin-top: 6px;\r
}\r
.leaflet-tooltip-top {\r
	margin-top: -6px;\r
}\r
.leaflet-tooltip-bottom:before,\r
.leaflet-tooltip-top:before {\r
	left: 50%;\r
	margin-left: -6px;\r
	}\r
.leaflet-tooltip-top:before {\r
	bottom: 0;\r
	margin-bottom: -12px;\r
	border-top-color: #fff;\r
	}\r
.leaflet-tooltip-bottom:before {\r
	top: 0;\r
	margin-top: -12px;\r
	margin-left: -6px;\r
	border-bottom-color: #fff;\r
	}\r
.leaflet-tooltip-left {\r
	margin-left: -6px;\r
}\r
.leaflet-tooltip-right {\r
	margin-left: 6px;\r
}\r
.leaflet-tooltip-left:before,\r
.leaflet-tooltip-right:before {\r
	top: 50%;\r
	margin-top: -6px;\r
	}\r
.leaflet-tooltip-left:before {\r
	right: 0;\r
	margin-right: -12px;\r
	border-left-color: #fff;\r
	}\r
.leaflet-tooltip-right:before {\r
	left: 0;\r
	margin-left: -12px;\r
	border-right-color: #fff;\r
	}\r
\r
/* Printing */\r
\r
@media print {\r
	/* Prevent printers from removing background-images of controls. */\r
	.leaflet-control {\r
		-webkit-print-color-adjust: exact;\r
		print-color-adjust: exact;\r
		}\r
	}\r
`,
    "type": "text/css; charset=utf-8",
    "encoding": "utf8"
  },
  "vendor/leaflet/leaflet.draw.css": {
    "body": `.leaflet-draw-section{position:relative}.leaflet-draw-toolbar{margin-top:12px}.leaflet-draw-toolbar-top{margin-top:0}.leaflet-draw-toolbar-notop a:first-child{border-top-right-radius:0}.leaflet-draw-toolbar-nobottom a:last-child{border-bottom-right-radius:0}.leaflet-draw-toolbar a{background-image:url('images/spritesheet.png');background-image:linear-gradient(transparent,transparent),url('images/spritesheet.svg');background-repeat:no-repeat;background-size:300px 30px;background-clip:padding-box}.leaflet-retina .leaflet-draw-toolbar a{background-image:url('images/spritesheet-2x.png');background-image:linear-gradient(transparent,transparent),url('images/spritesheet.svg')}
.leaflet-draw a{display:block;text-align:center;text-decoration:none}.leaflet-draw a .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);border:0}.leaflet-draw-actions{display:none;list-style:none;margin:0;padding:0;position:absolute;left:26px;top:0;white-space:nowrap}.leaflet-touch .leaflet-draw-actions{left:32px}.leaflet-right .leaflet-draw-actions{right:26px;left:auto}.leaflet-touch .leaflet-right .leaflet-draw-actions{right:32px;left:auto}.leaflet-draw-actions li{display:inline-block}
.leaflet-draw-actions li:first-child a{border-left:0}.leaflet-draw-actions li:last-child a{-webkit-border-radius:0 4px 4px 0;border-radius:0 4px 4px 0}.leaflet-right .leaflet-draw-actions li:last-child a{-webkit-border-radius:0;border-radius:0}.leaflet-right .leaflet-draw-actions li:first-child a{-webkit-border-radius:4px 0 0 4px;border-radius:4px 0 0 4px}.leaflet-draw-actions a{background-color:#919187;border-left:1px solid #AAA;color:#FFF;font:11px/19px "Helvetica Neue",Arial,Helvetica,sans-serif;line-height:28px;text-decoration:none;padding-left:10px;padding-right:10px;height:28px}
.leaflet-touch .leaflet-draw-actions a{font-size:12px;line-height:30px;height:30px}.leaflet-draw-actions-bottom{margin-top:0}.leaflet-draw-actions-top{margin-top:1px}.leaflet-draw-actions-top a,.leaflet-draw-actions-bottom a{height:27px;line-height:27px}.leaflet-draw-actions a:hover{background-color:#a0a098}.leaflet-draw-actions-top.leaflet-draw-actions-bottom a{height:26px;line-height:26px}.leaflet-draw-toolbar .leaflet-draw-draw-polyline{background-position:-2px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-draw-polyline{background-position:0 -1px}
.leaflet-draw-toolbar .leaflet-draw-draw-polygon{background-position:-31px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-draw-polygon{background-position:-29px -1px}.leaflet-draw-toolbar .leaflet-draw-draw-rectangle{background-position:-62px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-draw-rectangle{background-position:-60px -1px}.leaflet-draw-toolbar .leaflet-draw-draw-circle{background-position:-92px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-draw-circle{background-position:-90px -1px}
.leaflet-draw-toolbar .leaflet-draw-draw-marker{background-position:-122px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-draw-marker{background-position:-120px -1px}.leaflet-draw-toolbar .leaflet-draw-draw-circlemarker{background-position:-273px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-draw-circlemarker{background-position:-271px -1px}.leaflet-draw-toolbar .leaflet-draw-edit-edit{background-position:-152px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-edit-edit{background-position:-150px -1px}
.leaflet-draw-toolbar .leaflet-draw-edit-remove{background-position:-182px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-edit-remove{background-position:-180px -1px}.leaflet-draw-toolbar .leaflet-draw-edit-edit.leaflet-disabled{background-position:-212px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-edit-edit.leaflet-disabled{background-position:-210px -1px}.leaflet-draw-toolbar .leaflet-draw-edit-remove.leaflet-disabled{background-position:-242px -2px}.leaflet-touch .leaflet-draw-toolbar .leaflet-draw-edit-remove.leaflet-disabled{background-position:-240px -2px}
.leaflet-mouse-marker{background-color:#fff;cursor:crosshair}.leaflet-draw-tooltip{background:#363636;background:rgba(0,0,0,0.5);border:1px solid transparent;-webkit-border-radius:4px;border-radius:4px;color:#fff;font:12px/18px "Helvetica Neue",Arial,Helvetica,sans-serif;margin-left:20px;margin-top:-21px;padding:4px 8px;position:absolute;visibility:hidden;white-space:nowrap;z-index:6}.leaflet-draw-tooltip:before{border-right:6px solid black;border-right-color:rgba(0,0,0,0.5);border-top:6px solid transparent;border-bottom:6px solid transparent;content:"";position:absolute;top:7px;left:-7px}
.leaflet-error-draw-tooltip{background-color:#f2dede;border:1px solid #e6b6bd;color:#b94a48}.leaflet-error-draw-tooltip:before{border-right-color:#e6b6bd}.leaflet-draw-tooltip-single{margin-top:-12px}.leaflet-draw-tooltip-subtext{color:#f8d5e4}.leaflet-draw-guide-dash{font-size:1%;opacity:.6;position:absolute;width:5px;height:5px}.leaflet-edit-marker-selected{background-color:rgba(254,87,161,0.1);border:4px dashed rgba(254,87,161,0.6);-webkit-border-radius:4px;border-radius:4px;box-sizing:content-box}
.leaflet-edit-move{cursor:move}.leaflet-edit-resize{cursor:pointer}.leaflet-oldie .leaflet-draw-toolbar{border:1px solid #999}`,
    "type": "text/css; charset=utf-8",
    "encoding": "utf8"
  },
  "vendor/leaflet/leaflet.draw.js": {
    "body": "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",
    "type": "text/javascript; charset=utf-8",
    "encoding": "base64",
    "inflated": true
  },
  "vendor/leaflet/leaflet.js": {
    "body": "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",
    "type": "text/javascript; charset=utf-8",
    "encoding": "base64",
    "inflated": true
  },
  "vendor/supabase.js": {
    "body": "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",
    "type": "text/javascript; charset=utf-8",
    "encoding": "base64",
    "inflated": true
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
async function decode(asset) {
  if (asset.inflated) {
    const raw = Uint8Array.from(atob(asset.body), (ch) => ch.charCodeAt(0));
    const res = new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip")));
    return new Uint8Array(await res.arrayBuffer());
  }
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
        return new Response(await decode(asset), {
          headers: { "content-type": asset.type || TYPES[key.split(".").pop() || "html"] || "application/octet-stream" }
        });
      }
      const wantsFile = /\.[a-z0-9]{2,4}$/i.test(path);
      const index = wantsFile ? null : INLINE_ASSETS["index.html"];
      if (index) {
        return new Response(await decode(index), {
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
