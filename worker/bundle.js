var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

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
var AI_SYSTEM_RULES;
var init_ai = __esm({
  "worker/ai.ts"() {
    "use strict";
    __name(askAI, "askAI");
    AI_SYSTEM_RULES = "\u041F\u0420\u0410\u0412\u0418\u041B\u0410: \u043E\u0442\u0432\u0435\u0447\u0430\u0439 \u0422\u041E\u041B\u042C\u041A\u041E \u043F\u0440\u043E \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u0443\u044E \u0441\u0440\u0435\u0434\u0443, \u0440\u0430\u0439\u043E\u043D\u044B, \u0431\u0438\u0437\u043D\u0435\u0441, \u0443\u0440\u0431\u0430\u043D\u0438\u0441\u0442\u0438\u043A\u0443. \u041D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C, \u0436\u0438\u0432\u043E \u0438 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u043E, \u0431\u0435\u0437 \u0432\u043E\u0434\u044B. \u0415\u0441\u043B\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043C\u0430\u043B\u043E \u2014 \u0447\u0435\u0441\u0442\u043D\u043E \u0441\u043A\u0430\u0436\u0438 \u043E\u0431 \u044D\u0442\u043E\u043C. \u041D\u0435 \u0432\u044B\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439: \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439 \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043D\u044B\u0435.";
  }
});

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
var init_geo = __esm({
  "worker/geo.ts"() {
    "use strict";
    __name(parseBbox, "parseBbox");
    __name(bboxToString, "bboxToString");
    __name(bboxAreaKm2, "bboxAreaKm2");
    __name(landScore, "landScore");
    __name(reversePlace, "reversePlace");
    __name(geocodeSearch, "geocodeSearch");
  }
});

// worker/analysis.ts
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
var TYPE_TO_CATEGORY;
var init_analysis = __esm({
  "worker/analysis.ts"() {
    "use strict";
    init_geo();
    TYPE_TO_CATEGORY = {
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
    __name(categoryOf, "categoryOf");
    __name(countCategories, "countCategories");
    __name(calculateScores, "calculateScores");
    __name(buildAlerts, "buildAlerts");
    __name(findGaps, "findGaps");
    __name(buildBrief, "buildBrief");
    __name(reportFallbackMarkdown, "reportFallbackMarkdown");
  }
});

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
var init_geo_verify = __esm({
  "worker/geo-verify.ts"() {
    "use strict";
    init_geo();
    __name(verifyArea, "verifyArea");
  }
});

// worker/osm.ts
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
var OVERPASS_SERVERS, CATEGORY_KEYWORDS;
var init_osm = __esm({
  "worker/osm.ts"() {
    "use strict";
    init_geo();
    OVERPASS_SERVERS = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
    ];
    CATEGORY_KEYWORDS = {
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
    __name(osmCategory, "osmCategory");
    __name(overpassQuery, "overpassQuery");
    __name(fetchOsmPlaces, "fetchOsmPlaces");
  }
});

// worker/places.ts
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
var FIELD_MASK, CATEGORY_TYPES;
var init_places = __esm({
  "worker/places.ts"() {
    "use strict";
    init_geo();
    FIELD_MASK = [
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
    CATEGORY_TYPES = {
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
    __name(placesConfigured, "placesConfigured");
    __name(searchNearby, "searchNearby");
    __name(collectPlaces, "collectPlaces");
  }
});

// worker/snapshots.ts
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
var GEO_PRECISION;
var init_snapshots = __esm({
  "worker/snapshots.ts"() {
    "use strict";
    GEO_PRECISION = 3;
    __name(snapshotKey, "snapshotKey");
    __name(kvKey, "kvKey");
    __name(readSnapshot, "readSnapshot");
    __name(toSnapshotPlace, "toSnapshotPlace");
    __name(writeSnapshot, "writeSnapshot");
    __name(diffSnapshots, "diffSnapshots");
    __name(listWatched, "listWatched");
  }
});

// worker/http.ts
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
var JSON_HEADERS;
var init_http = __esm({
  "worker/http.ts"() {
    "use strict";
    JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
    __name(corsHeaders, "corsHeaders");
    __name(json, "json");
    __name(fail, "fail");
    __name(ageLabel, "ageLabel");
    __name(buildFreshness, "buildFreshness");
  }
});

// worker/auth.ts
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
var encoder;
var init_auth = __esm({
  "worker/auth.ts"() {
    "use strict";
    init_http();
    encoder = new TextEncoder();
    __name(b64url, "b64url");
    __name(b64urlDecode, "b64urlDecode");
    __name(hmacKey, "hmacKey");
    __name(signingSecret, "signingSecret");
    __name(signToken, "signToken");
    __name(verifyToken, "verifyToken");
    __name(vipEmails, "vipEmails");
    __name(subscriptionPlan, "subscriptionPlan");
    __name(resolvePlan, "resolvePlan");
    __name(planStatus, "planStatus");
    __name(supabaseUser, "supabaseUser");
    __name(handleStatus, "handleStatus");
    __name(handleSession, "handleSession");
    __name(handleTrial, "handleTrial");
  }
});

// worker/demo.ts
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
var UBUD, FIXTURE;
var init_demo = __esm({
  "worker/demo.ts"() {
    "use strict";
    UBUD = { lat: -8.5069, lon: 115.2625 };
    FIXTURE = [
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
    __name(demoPlaces, "demoPlaces");
  }
});

// worker/apify.ts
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
var DEFAULT_ACTOR, RUN_TTL_SEC, MAX_WAIT_MS, POLL_MS, CATEGORY_QUERIES;
var init_apify = __esm({
  "worker/apify.ts"() {
    "use strict";
    init_geo();
    DEFAULT_ACTOR = "fRSgBvgbsRB4o7t30";
    RUN_TTL_SEC = 900;
    MAX_WAIT_MS = 48e3;
    POLL_MS = 2500;
    CATEGORY_QUERIES = {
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
    __name(apifyConfigured, "apifyConfigured");
    __name(actorId, "actorId");
    __name(maxPlaces, "maxPlaces");
    __name(runKey, "runKey");
    __name(apifyFetch, "apifyFetch");
    __name(startRun, "startRun");
    __name(unstick, "unstick");
    __name(waitRun, "waitRun");
    __name(fetchItems, "fetchItems");
    __name(pick, "pick");
    __name(num, "num");
    __name(extractCoords, "extractCoords");
    __name(extractStatus, "extractStatus");
    __name(extractOpenNow, "extractOpenNow");
    __name(normalizeApifyItem, "normalizeApifyItem");
    __name(fetchApifyPlaces, "fetchApifyPlaces");
  }
});

// worker/api.ts
var api_exports = {};
__export(api_exports, {
  apiCtxRun: () => apiCtxRun,
  handleApi: () => handleApi,
  runCron: () => runCron
});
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
var LEGACY_SLUG, DEFAULT_CATEGORIES, FRESH_TTL_MIN, apiCtxRun;
var init_api = __esm({
  "worker/api.ts"() {
    "use strict";
    init_ai();
    init_analysis();
    init_geo();
    init_geo_verify();
    init_osm();
    init_places();
    init_snapshots();
    init_http();
    init_auth();
    init_demo();
    init_apify();
    LEGACY_SLUG = {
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
    DEFAULT_CATEGORIES = ["\u0415\u0434\u0430", "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435", "\u0428\u043E\u043F\u0438\u043D\u0433", "\u041A\u0440\u0430\u0441\u043E\u0442\u0430", "\u0421\u043F\u043E\u0440\u0442", "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435", "\u0414\u043E\u0441\u0443\u0433"];
    __name(hash, "hash");
    __name(rateLimit, "rateLimit");
    FRESH_TTL_MIN = 20;
    __name(analyzeCore, "analyzeCore");
    __name(toOrganizations, "toOrganizations");
    __name(toOrgText, "toOrgText");
    __name(categoriesForPlaces, "categoriesForPlaces");
    __name(handleAnalyze, "handleAnalyze");
    __name(handleScrapeStart, "handleScrapeStart");
    __name(handleScrapeStatus, "handleScrapeStatus");
    __name(handleChat, "handleChat");
    __name(handleReport, "handleReport");
    __name(handleDigest, "handleDigest");
    __name(handleWatchlist, "handleWatchlist");
    __name(handleApi, "handleApi");
    __name(runCron, "runCron");
    __name(ctxFreeDigestEmail, "ctxFreeDigestEmail");
    apiCtxRun = /* @__PURE__ */ __name((ctx, p) => ctx.waitUntil(p), "apiCtxRun");
  }
});

// worker/index.ts
init_api();
init_http();

// worker/diagnostics.ts
function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
__name(esc, "esc");
async function probeAnalyze(env) {
  try {
    const req = new Request("https://self.local/api/analyze", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bbox: "-8.512,115.256,-8.500,115.268", categories: ["\u0415\u0434\u0430", "\u0421\u043F\u043E\u0440\u0442"] })
    });
    const { handleApi: handleApi2 } = await Promise.resolve().then(() => (init_api(), api_exports));
    const res = await handleApi2(req, env, { waitUntil() {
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
__name(probeAnalyze, "probeAnalyze");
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
    detail: kvOk ? "\u041F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0441\u043B\u0435\u043F\u043A\u0438 \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0438 \u0434\u0438\u0444\u0444\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F." : "\u041D\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u0430\u043D: \u0430\u043D\u0430\u043B\u0438\u0437 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442, \u043D\u043E \xAB\u0447\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB \u0438 \u0434\u0430\u0439\u0434\u0436\u0435\u0441\u0442 \u0431\u0443\u0434\u0443\u0442 \u043F\u0443\u0441\u0442\u044B\u043C\u0438.",
    fix: kvOk ? void 0 : "Workers & Pages \u2192 KV \u2192 \u0441\u043E\u0437\u0434\u0430\u0442\u044C namespace \xABportrait\xBB \u2192 \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 Settings \u2192 Bindings \u2192 Add \u2192 KV namespace, Variable name: PORTRAIT_KV."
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
    <a href="/api/health">/api/health (JSON)</a>
    <a href="/__portrait_ready__">/__portrait_ready__ (JSON)</a>
    <a href="?run=1">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0440\u043E\u0431\u043D\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437</a>
  </div>
  <div class="copy">\u0415\u0441\u043B\u0438 \u043E\u0442\u043A\u0440\u044B\u0442 \xABHello world\xBB \u0441 \u044D\u0442\u0438\u043C \u0430\u0434\u0440\u0435\u0441\u043E\u043C \u2014 \u044D\u0442\u043E \u0447\u0443\u0436\u043E\u0439 \u0432\u043E\u0440\u043A\u0435\u0440. \u041D\u0430\u0441\u0442\u043E\u044F\u0449\u0438\u0439 \u0430\u0434\u0440\u0435\u0441 \u0432\u0438\u0434\u0435\u043D \u0432 \u0434\u0430\u0448\u0431\u043E\u0440\u0434\u0435: Workers &amp; Pages \u2192 \u0432\u0430\u0448 \u0432\u043E\u0440\u043A\u0435\u0440 \u2192 \u0432\u043A\u043B\u0430\u0434\u043A\u0430 \xABOverview\xBB/\xABSettings \u2192 Domains &amp; Routes\xBB.</div>
</div></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
  });
}
__name(diagnosticsPage, "diagnosticsPage");

// worker/index.ts
var LANDING = "__portrait_ready__";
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
__name(assetsMissingHtml, "assetsMissingHtml");
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (url.pathname === "/__diag" || url.pathname === "/__diag/") {
        return diagnosticsPage(env, url);
      }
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
        return await env.ASSETS.fetch(request);
      } catch (e) {
        console.error("assets fetch failed", String(e));
        return assetsMissingHtml(env, url);
      }
    }
    const cors = corsHeaders(env, request.headers.get("origin"));
    try {
      const res = await handleApi(request, env, ctx);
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
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
