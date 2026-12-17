var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
  }
});

// worker/auth.ts
var auth_exports = {};
__export(auth_exports, {
  handleSession: () => handleSession,
  handleStatus: () => handleStatus,
  handleTrial: () => handleTrial,
  planStatus: () => planStatus,
  readSessionToken: () => readSessionToken,
  resolvePlan: () => resolvePlan,
  signToken: () => signToken,
  subscriptionPlan: () => subscriptionPlan,
  supabaseUser: () => supabaseUser,
  verifyToken: () => verifyToken,
  vipEmails: () => vipEmails
});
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
    telegramLogin: claims.telegramLogin,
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
function readSessionToken(req) {
  const cookie = req.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "qp_session") return rest.join("=") || null;
  }
  return null;
}
async function planStatus(env, req) {
  const header = req.headers.get("authorization") || "";
  const fromHeader = header.startsWith("Bearer ") ? header.slice(7) : "";
  const fromCookie = readSessionToken(req) || "";
  const raw = fromHeader || fromCookie;
  if (raw) {
    const claims = await verifyToken(env, raw);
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
  const email = (supa?.email || "").trim();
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
  }
});

// worker/budget.ts
init_http();
var APIFY_CENTS = 100;
var AI_CENTS = 5;
var remaining = 195;
var FX = 101;
var plans = [
  { name: "Single", count: 1, eur: 499, target: 200 },
  { name: "Compare", count: 3, eur: 979, target: 150 },
  { name: "Relocation", count: 7, eur: 1949, target: 175 }
].map((plan) => ({ ...plan, price: Math.floor(plan.eur * FX / 100) }));
async function digest(text) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join("");
}
async function buyerReference(env, user) {
  if (!user) return fail(401, "\u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u043F\u0435\u0440\u0435\u0434 \u043E\u043F\u043B\u0430\u0442\u043E\u0439.");
  if (!env.PORTRAIT_KV) return fail(503, "\u041E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E.");
  const owner = await digest(user);
  const buyer = (await digest("buyer:" + owner)).slice(0, 20);
  const key = "buyer:" + buyer;
  if (!await env.PORTRAIT_KV.get(key)) await env.PORTRAIT_KV.put(key, owner);
  return json({ buyer }, { headers: { "Cache-Control": "no-store" } });
}
async function metric(env, field) {
  try {
    await env.LEDGER?.prepare(`INSERT INTO traffic(day,${field}) VALUES(date('now'),1)
      ON CONFLICT(day) DO UPDATE SET ${field}=${field}+1`).run();
  } catch {
  }
}
async function admin(req, env) {
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32 || req.headers.get("authorization") !== "Bearer " + env.ADMIN_TOKEN) return fail(401, "\u041D\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u0430");
  const db = env.LEDGER;
  if (!db) return fail(503, "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u0435 D1 LEDGER \u0438 \u043F\u0440\u0438\u043C\u0435\u043D\u0438\u0442\u0435 \u043C\u0438\u0433\u0440\u0430\u0446\u0438\u0438");
  const config = await db.prepare("SELECT * FROM limits_config WHERE id=1").first();
  if (!config) return fail(503, "\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0431\u044E\u0434\u0436\u0435\u0442\u0430");
  if (req.method === "GET") {
    const days = await db.prepare(`WITH dates AS (
      SELECT day FROM traffic UNION SELECT date(started) FROM orders WHERE started IS NOT NULL
      UNION SELECT date(issued) FROM orders UNION SELECT date('now')
    ), sales AS (SELECT date(issued) day,sum(price>0) sales,count(*) credits,sum(ref LIKE 'test:%') tests,
      sum(CASE WHEN price=500 THEN price ELSE price*${FX}/100 END) revenue,sum(fee+other) expenses
      FROM orders GROUP BY 1), work AS (
      SELECT date(started) day,count(*) attempts,sum(status='done') done,sum(status='failed') failed,
      sum(status='running') running,sum(cached) hits,sum(places) places,sum(reviews) reviews,
      sum(questions) questions,sum(ai='deepseek') ai,sum(tokens_in) tin,sum(tokens_out) tout,
      sum(COALESCE(actor_usd,0)) actual,sum(actor_usd IS NOT NULL AND cached=0) known
      FROM orders WHERE started IS NOT NULL GROUP BY 1)
      SELECT * FROM dates LEFT JOIN traffic USING(day) LEFT JOIN sales USING(day) LEFT JOIN work USING(day)
      WHERE dates.day>=date('now','-29 days') ORDER BY dates.day DESC`).all();
    const recent = await db.prepare("SELECT ref,issued,started,status,cached,places,reviews,actor_usd,ai FROM orders ORDER BY rowid DESC LIMIT 25").all();
    return json({
      config,
      days: days.results,
      recent: recent.results,
      plans,
      fx: FX,
      maxCosts: remaining,
      actor: APIFY_CENTS,
      ai: AI_CENTS,
      ready: !!(env.APIFY_TOKEN && (!env.APIFY_ACTOR_ID || env.APIFY_ACTOR_ID === "nwua9Gu5YrADL7ZDj") && env.PORTRAIT_KV && env.SUPABASE_SERVICE_KEY),
      deepseek: !!env.DEEPSEEK_API_KEY
    });
  }
  if (req.method !== "POST") return fail(405, "\u041C\u0435\u0442\u043E\u0434 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D");
  const b = await req.json().catch(() => null);
  if (b?.action === "config") {
    if (![0, 1].includes(b.enabled) || ![b.daily, b.fee, b.other].every(Number.isInteger) || b.daily < 1 || b.daily > 100 || b.fee < 0 || b.other < 0 || b.fee + b.other > remaining)
      return fail(400, "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043B\u0438\u043C\u0438\u0442\u044B. \u041A\u043E\u043C\u0438\u0441\u0441\u0438\u044F \u0438 \u043F\u0440\u043E\u0447\u0438\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B \u0432\u043C\u0435\u0441\u0442\u0435 \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u044B \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C $1,95.");
    await db.prepare("UPDATE limits_config SET enabled=?,daily=?,fee=?,other=? WHERE id=1").bind(b.enabled, b.daily, b.fee, b.other).run();
    return json({ ok: true });
  }
  let owner = null;
  if (b?.action === "issue" || b?.action === "verify") {
    if (typeof b.buyer === "string" && /^[a-f0-9]{20}$/.test(b.buyer))
      owner = await env.PORTRAIT_KV?.get("buyer:" + b.buyer);
    if (!owner) return fail(400, "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F \u0438\u0437 \u0440\u0430\u0437\u0434\u0435\u043B\u0430 \xAB\u0422\u0430\u0440\u0438\u0444\u044B\xBB.");
    if (b.action === "verify") return json({ ok: true });
  }
  if (b?.action === "issue" && b.confirmed === true && typeof b.ref === "string" && /^[a-zA-Z0-9._-]{3,80}$/.test(b.ref)) {
    const plan = plans.find((p) => p.name === (b.plan ?? "Single"));
    if (!plan) return fail(400, "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0430\u0440\u0438\u0444");
    const code = crypto.randomUUID();
    const rows = await Promise.all(Array.from({ length: plan.count }, async (_, i) => [
      i ? b.ref + ":" + (i + 1) : b.ref,
      await digest(i ? code + ":" + i : code),
      i ? 0 : plan.eur
    ]));
    const res = await db.prepare(`WITH credits(ref,digest,price) AS (VALUES ${rows.map(() => "(?,?,?)").join(",")})
      INSERT INTO orders(ref,digest,price,fee,other,owner)
      SELECT ref,digest,price,CASE WHEN price>0 THEN fee ELSE 0 END,other,?
      FROM credits CROSS JOIN limits_config WHERE id=1 AND enabled=1 AND fee+other<=?
      AND fee+(other+?)*?<=? AND NOT EXISTS(SELECT 1 FROM orders WHERE ref=?)`).bind(...rows.flat(), owner, remaining, APIFY_CENTS + AI_CENTS, plan.count, plan.price - plan.target, b.ref).run();
    return res.meta.changes === plan.count ? json({ code, plan: plan.name, credits: plan.count }) : fail(409, "\u0417\u0430\u043A\u0430\u0437 \u0443\u0436\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u0435\u0442 \u0438\u043B\u0438 \u0432\u044B\u0434\u0430\u0447\u0430 \u0432\u044B\u043A\u043B\u044E\u0447\u0435\u043D\u0430");
  }
  return fail(400, "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043D\u043E\u043C\u0435\u0440 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 \u0438 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 \u043E\u043F\u043B\u0430\u0442\u044B");
}
async function claimTest(env, user, selection) {
  const db = env.LEDGER;
  if (!db) return null;
  const owner = await digest(user), area = await digest(selection), run = crypto.randomUUID();
  const key = await digest(run);
  const ticket = { plan: "\u0422\u0435\u0441\u0442", capacity: 3 };
  const result = await db.prepare(`INSERT INTO orders(ref,digest,price,fee,other,owner,area,run,started,status)
    SELECT ?,?,0,0,0,?,?,?,CURRENT_TIMESTAMP,'running' FROM limits_config
    WHERE id=1 AND enabled=1
    AND (SELECT count(*) FROM orders WHERE started>=date('now'))<daily
    AND (SELECT count(*) FROM orders WHERE ref LIKE 'test:%' AND started>=date('now'))<3
    AND NOT EXISTS(SELECT 1 FROM orders WHERE ref LIKE 'test:%' AND owner=? AND area=?
      AND started>=datetime('now','-1 hour') AND status IN ('running','done'))`).bind("test:" + run, key, owner, area, run, owner, area).run();
  if (result.meta.changes === 1) return { ...ticket, run, key, replay: false };
  const previous = await db.prepare(`SELECT run FROM orders WHERE ref LIKE 'test:%' AND owner=? AND area=?
    AND status='done' AND started>=datetime('now','-1 hour')`).bind(owner, area).first();
  return previous ? { ...ticket, run: previous.run, key: "", replay: true } : null;
}
async function claim(env, code, user, area) {
  const db = env.LEDGER;
  if (!db || typeof code !== "string" || !/^[a-f0-9-]{36}$/.test(code)) return null;
  const root = await db.prepare("SELECT ref,price FROM orders WHERE digest=?").bind(await digest(code)).first();
  if (!root) return null;
  const legacy = { 500: "Single", 999: "Compare", 1999: "Relocation" };
  const plan = plans.find((p) => p.eur === root.price || p.name === legacy[root.price]);
  if (!plan) return null;
  const refs = Array.from({ length: plan.count }, (_, i) => i ? root.ref + ":" + (i + 1) : root.ref);
  const group = "ref IN (" + refs.map(() => "?").join(",") + ")";
  const run = crypto.randomUUID(), owner = await digest(user);
  area = await digest(area);
  const credit = await db.prepare(`UPDATE orders SET status='running',started=CURRENT_TIMESTAMP,owner=?,area=?,run=?
    WHERE ref=(SELECT ref FROM orders WHERE ${group} AND status='ready' ORDER BY ref LIMIT 1)
    AND NOT EXISTS(SELECT 1 FROM orders WHERE ${group} AND (owner<>? OR area=?))
    AND EXISTS(SELECT 1 FROM limits_config WHERE id=1 AND enabled=1 AND fee+other<=?
      AND (SELECT count(*) FROM orders WHERE started>=date('now'))<daily)
    RETURNING digest`).bind(owner, area, run, ...refs, ...refs, owner, area, remaining).first();
  if (credit) return { run, key: credit.digest, replay: false, plan: plan.name, capacity: plan.count };
  const prior = await db.prepare(`SELECT run FROM orders WHERE ${group} AND owner=? AND area=? AND status='done'`).bind(...refs, owner, area).first();
  return prior ? { run: prior.run, key: "", replay: true, plan: plan.name, capacity: plan.count } : null;
}
async function deepReport(env, prompt) {
  const fallback = { text: "", model: "template", input: 0, output: 0 };
  if (!env.DEEPSEEK_API_KEY) return fallback;
  try {
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(25e3),
      headers: { authorization: "Bearer " + env.DEEPSEEK_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({
        model: "deepseek-flash",
        thinking: { type: "disabled" },
        max_tokens: 1400,
        messages: [{ role: "user", content: prompt.slice(0, 6e3) }]
      })
    });
    if (!response.ok) return fallback;
    const d = await response.json();
    const text = d.choices?.[0]?.message.content.trim();
    return text ? { text, model: "deepseek", input: d.usage?.prompt_tokens || 0, output: d.usage?.completion_tokens || 0 } : fallback;
  } catch {
    return fallback;
  }
}
async function followUp(env, run, owner, question) {
  const db = env.LEDGER;
  if (!db || !env.DEEPSEEK_API_KEY || !owner || !env.SUPABASE_SERVICE_KEY) return "";
  const raw = await env.PORTRAIT_KV.get("run:" + owner + ":" + run);
  if (!raw) return "";
  const report = JSON.parse(raw).report;
  const result = await db.prepare(`UPDATE orders SET questions=questions+1 WHERE run=? AND owner=?
    AND status='done' AND started>=datetime('now','-1 hour') AND questions<2
    AND EXISTS(SELECT 1 FROM limits_config WHERE enabled=1)`).bind(run, await digest(owner)).run();
  if (!result.meta.changes) return "";
  const reply = await deepReport(env, "\u041E\u0442\u0432\u0435\u0442\u044C \u0430\u0440\u0435\u043D\u0434\u0430\u0442\u043E\u0440\u0443 \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u043E \u0434\u0430\u043D\u043D\u044B\u043C \u043E\u0442\u0447\u0451\u0442\u0430, \u0434\u043E 120 \u0441\u043B\u043E\u0432. \u0412\u043E\u043F\u0440\u043E\u0441: " + question + "\n\u041E\u0442\u0447\u0451\u0442:\n" + report);
  await db.prepare("UPDATE orders SET tokens_in=tokens_in+?, tokens_out=tokens_out+? WHERE run=?").bind(reply.input, reply.output, run).run();
  return reply.text;
}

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
  return osmLocation(env, lat, lon);
}
async function osmLocation(env, lat, lon) {
  const key = "locality:v1:" + lat.toFixed(5) + "," + lon.toFixed(5);
  try {
    const raw = await env.PORTRAIT_KV?.get(key);
    if (raw) return { ...JSON.parse(raw), lat, lon };
  } catch {
  }
  const clean = (v) => typeof v === "string" ? v.replace(/[\r\n*#<>]/g, " ").trim().slice(0, 90) : "";
  const coords = "lat=" + lat + "&lon=" + lon;
  let best = null;
  let city = "";
  for (const [source, url] of [
    ["nominatim-address", "https://nominatim.openstreetmap.org/reverse?" + coords + "&format=json&accept-language=ru&zoom=18&addressdetails=1"],
    ["photon", "https://photon.komoot.io/reverse?" + coords + "&limit=1"]
  ]) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "QuarterPortrait/2.0 (https://portrait.tgmg.workers.dev)" }, signal: AbortSignal.timeout(4200) });
      if (!r.ok) continue;
      const d = await r.json();
      const a = d.address || d.features?.[0]?.properties;
      if (!a) continue;
      const name = clean(a.city || a.town || a.village || a.municipality || a.county || a.state_district || a.state);
      const district = clean(a.city_district || a.borough || a.district || a.suburb);
      const quarter = clean(a.neighbourhood || a.quarter || a.locality || a.city_block || a.suburb);
      city = name || city;
      best = { lat, lon, source, name: city, district: district !== name ? district : "", quarter: quarter !== district && quarter !== name ? quarter : "" };
      if (district || quarter) break;
    } catch {
    }
  }
  if (best) {
    const { name, district, quarter, source } = best;
    try {
      await env.PORTRAIT_KV?.put(key, JSON.stringify({ name, district, quarter, source }), { expirationTtl: district || quarter ? 86400 : 600 });
    } catch {
    }
  }
  return best;
}
function localityNames(p) {
  return [p?.district, p?.quarter].filter(Boolean).join(" \xB7 ");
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
      `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7`,
      { headers: { "User-Agent": "QuarterPortrait/2.0" }, signal: AbortSignal.timeout(8e3) }
    );
    if (r.ok) {
      const d = await r.json();
      for (const f of d.features || []) {
        const p = f.properties || {};
        const c = f.geometry?.coordinates || [0, 0];
        const parts = [p.name, [p.street, p.housenumber].filter(Boolean).join(" "), p.city || p.county, p.country].filter(Boolean);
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

// worker/area.ts
var MAX_CIRCLE_RADIUS_M = 4400;
function parseArea(params) {
  const wantCircle = params.shape === "circle" || !!params.circle && !params.bbox;
  if (wantCircle) {
    const parts = String(params.circle || "").split(",").map((x) => Number(x.trim()));
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
    const [lat, lon, radius] = parts;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    if (radius < 30 || radius > MAX_CIRCLE_RADIUS_M) return null;
    return { kind: "circle", lat, lon, radius };
  }
  const bbox = parseBbox(params.bbox);
  if (!bbox) return null;
  return { kind: "bbox", bbox };
}
function shapeBBox(shape) {
  if (shape.kind === "bbox") return shape.bbox;
  const { lat, lon, radius } = shape;
  const dLat = radius / 111320;
  const dLon = radius / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  return { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon };
}
function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const toRad = (d) => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function pointInShape(shape, lat, lon) {
  if (shape.kind === "bbox") {
    const b = shape.bbox;
    return lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;
  }
  return distanceMeters(shape.lat, shape.lon, lat, lon) <= shape.radius;
}
function shapeAreaKm2(shape, bboxArea) {
  if (shape.kind === "circle") {
    const m2 = Math.PI * shape.radius * shape.radius;
    return m2 / 1e6;
  }
  return bboxArea(shape.bbox);
}

// worker/venue-sync.ts
var kinds = [
  ["pharmacy", /аптек|pharmacy|drugstore|apteka/i],
  ["supermarket", /супермаркет|гипермаркет|продукт|supermarket|grocery/i],
  ["convenience", /convenience|магазин у дома/i],
  ["nightclub", /ночной клуб|night.?club/i],
  ["bar", /^(бар|pub|bar|паб)( |$)/i],
  ["restaurant", /ресторан|restaurant/i],
  ["cafe", /кафе|кофейн|caf[eé]|coffee/i],
  ["bakery", /пекарн|bakery/i],
  ["dentist", /стомат|dentist/i],
  ["clinic", /клиник|clinic/i],
  ["fitness_centre", /фитнес|спортзал|fitness|gym/i],
  ["beauty_salon", /салон красоты|парикмахер|beauty salon|hairdresser/i],
  ["kindergarten", /детский сад|kindergarten|preschool/i],
  ["school", /школ|school/i],
  ["cinema", /кинотеатр|cinema/i],
  ["museum", /музей|museum/i],
  ["car_repair", /автосерв|автомастер|car repair/i],
  ["bank", /банк$|^банк |^bank$/i],
  ["laundry", /прачечн|laundry/i],
  ["clothes", /одежд|clothing/i]
];
var aliases = {
  gym: "fitness_centre",
  fitness_center: "fitness_centre",
  beauty: "beauty_salon",
  hairdresser: "beauty_salon",
  pub: "bar",
  coffee_shop: "cafe",
  night_club: "nightclub",
  convenience_store: "convenience",
  clothing_store: "clothes",
  preschool: "kindergarten",
  movie_theater: "cinema",
  medical_clinic: "clinic"
};
function venueKind(place) {
  const values = [place.category, ...place.types];
  for (const value of values) {
    const tag = value.toLowerCase().trim();
    if (Object.hasOwn(aliases, tag)) return aliases[tag];
    const kind = kinds.find(([key, re]) => key === tag || re.test(tag));
    if (kind) return kind[0];
  }
  return "";
}
var lifetime = 86400;
function tiles(area) {
  const b = shapeBBox(area), keys = [];
  for (let y = Math.floor(b.south * 20); y <= Math.floor(b.north * 20); y++)
    for (let x = Math.floor(b.west * 10); x <= Math.floor(b.east * 10); x++) {
      if (keys.length === 12) return [];
      keys.push("venues:v1:" + y + ":" + x);
    }
  return keys;
}
async function read(env, key) {
  try {
    const rows = JSON.parse(await env.PORTRAIT_KV.get(key) || "[]");
    return rows.filter((s) => s.at > Date.now() - lifetime * 1e3);
  } catch {
    return [];
  }
}
async function saveSample(env, area, places, at) {
  const covered = /* @__PURE__ */ new Set();
  const listings = [];
  for (const p of places) {
    const kind = venueKind(p);
    if (!kind || !pointInShape(area, p.lat, p.lon)) continue;
    covered.add(kind);
    if (p.status !== "CLOSED_PERMANENTLY") listings.push({ id: p.id, name: p.name, lat: p.lat, lon: p.lon, kind });
  }
  if (!covered.size) return;
  const sample = { area, at, kinds: [...covered], listings };
  await Promise.all(tiles(area).map(async (key) => {
    const rows = await read(env, key);
    if (rows.some((s) => s.at === at && JSON.stringify(s.area) === JSON.stringify(area))) return;
    const next = [sample, ...rows].sort((a, b) => b.at - a.at).slice(0, 8);
    await env.PORTRAIT_KV.put(key, JSON.stringify(next), { expirationTtl: lifetime });
  }));
}
async function syncVenues(env, area, places) {
  const samples = (await Promise.all(tiles(area).map((key) => read(env, key)))).flat().sort((a, b) => b.at - a.at);
  if (!samples.length) return { places, synced: false };
  const latest = (kind, lat, lon) => samples.find((s) => s.kinds.includes(kind) && pointInShape(s.area, lat, lon));
  const kept = places.filter((p) => {
    const tag = p.types[0] || "";
    const kind = Object.hasOwn(aliases, tag) ? aliases[tag] : tag;
    return p.source !== "osm" || !latest(kind, p.lat, p.lon);
  });
  const seen = /* @__PURE__ */ new Set();
  for (const s of samples) for (const p of s.listings) {
    if (seen.has(p.id) || !pointInShape(area, p.lat, p.lon) || latest(p.kind, p.lat, p.lon) !== s) continue;
    seen.add(p.id);
    kept.push({
      id: p.id,
      name: p.name,
      lat: p.lat,
      lon: p.lon,
      category: p.kind,
      types: [p.kind],
      rating: 0,
      reviews_count: 0,
      open_now: null,
      status: "UNKNOWN",
      price_level: null,
      address: "",
      source: "google",
      fetched_at: s.at
    });
  }
  return { places: kept, synced: seen.size > 0 || kept.length !== places.length };
}

// worker/osm.ts
var OVERPASS_SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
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
  let q = "[out:json][timeout:12];(";
  q += `node["highway"="bus_stop"](${box});node["railway"~"^(station|tram_stop|subway_entrance)$"](${box});`;
  for (const k of ["amenity", "shop", "leisure", "tourism", "office"]) {
    q += `node["${k}"](${box});`;
    q += `way["${k}"](${box});`;
  }
  q += ");out body center;";
  return q;
}
function overpassServers(endpoint) {
  return [.../* @__PURE__ */ new Set([endpoint?.trim() || OVERPASS_SERVERS[0], ...OVERPASS_SERVERS])];
}
async function mapFeatures(query, endpoint, end = 3, start = 0) {
  for (const server of overpassServers(endpoint).slice(start, end)) {
    try {
      const r = await fetch(server, {
        method: "POST",
        headers: { "User-Agent": "QuarterPortrait/2.0 (https://portrait.tgmg.workers.dev)" },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(6e3)
      });
      if (!r.ok) continue;
      const d = await r.json();
      if (!d.remark && Array.isArray(d.elements)) return d.elements;
    } catch {
    }
  }
  return null;
}
async function fetchOsmPlaces(bbox, limit = 1500, endpoint) {
  const q = overpassQuery(bbox);
  const servers = overpassServers(endpoint);
  const europe = "https://ovp.dresel.systems/api/interpreter";
  if (bbox.south >= 34 && bbox.north <= 72 && bbox.west >= -25 && bbox.east <= 45 && !servers.includes(europe))
    servers.splice(1, 0, europe);
  const controller = new AbortController();
  const lookup = async (server) => {
    const r = await fetch(server, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "User-Agent": "Atlas/2.0 (https://portrait.tgmg.workers.dev)",
        "Referer": "https://portrait.tgmg.workers.dev/"
      },
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal
    });
    if (!r.ok) throw Error("Mirror unavailable");
    const d = await r.json();
    if (d.remark || !Array.isArray(d.elements)) throw Error("Incomplete response");
    const elements = d.elements;
    if (!elements.length && server === europe) throw Error("Outside regional coverage");
    if (!elements.length) return [];
    const out = [];
    for (const el of elements) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const tags = el.tags || {};
      const amenity = tags.amenity || tags.shop || tags.leisure || tags.tourism || tags.office || tags.railway || tags.highway || "";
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
    if (!out.length) throw Error("Missing coordinates");
    return out;
  };
  let timer;
  const deadline = setTimeout(() => controller.abort(), 19e3);
  try {
    return await new Promise((resolve, reject) => {
      let pending = 0;
      function next() {
        clearTimeout(timer);
        const server = controller.signal.aborted ? void 0 : servers.shift();
        if (!server) {
          if (!pending) reject(Error("OpenStreetMap \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D"));
          return;
        }
        pending++;
        lookup(server).then(resolve, () => {
          pending--;
          next();
        });
        if (servers.length) timer = setTimeout(next, 3e3);
      }
      next();
    });
  } finally {
    clearTimeout(deadline);
    clearTimeout(timer);
    controller.abort();
  }
}

// worker/rental-report.ts
var topics = [
  ["\u0428\u0443\u043C \u0438 \u043C\u0443\u0437\u044B\u043A\u0430", /шум|громк|музык|noise|noisy|loud|music|hałas|głośn|lärm|bruit|ruido|gürültü|шулы/iu, "\u041F\u043E\u0441\u043B\u0443\u0448\u0430\u0439\u0442\u0435 \u0443\u043B\u0438\u0446\u0443 \u0432\u0435\u0447\u0435\u0440\u043E\u043C \u0441 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u043C \u043E\u043A\u043D\u043E\u043C."],
  ["\u041F\u0430\u0440\u043A\u043E\u0432\u043A\u0430", /парков|стоянк|parking|parkplatz|aparcamiento|otopark/iu, "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u044B\u0435 \u043C\u0435\u0441\u0442\u0430 \u0438 \u0442\u0430\u0440\u0438\u0444\u044B \u043F\u043E\u0441\u043B\u0435 19 \u0447\u0430\u0441\u043E\u0432."],
  ["\u0422\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442", /трамва|автобус|метро|остановк|tram|metro|bus stop|subway|przystan|haltestelle|otobüs/iu, "\u041F\u0440\u043E\u0439\u0434\u0438\u0442\u0435 \u0434\u043E \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438 \u0438 \u0443\u0442\u043E\u0447\u043D\u0438\u0442\u0435 \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0433\u043E \u0440\u0435\u0439\u0441\u0430."],
  ["\u0417\u0430\u043F\u0430\u0445\u0438", /запах|пахнет|воня|smell|odou?r|zapach|geruch|odeur|koku/iu, "\u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0438\u0442\u0435, \u0433\u0434\u0435 \u0440\u0430\u0441\u043F\u043E\u043B\u043E\u0436\u0435\u043D\u044B \u0432\u044B\u0442\u044F\u0436\u043A\u0438 \u0438 \u043E\u043A\u043D\u0430 \u0441\u043F\u0430\u043B\u044C\u043D\u0438."],
  ["\u0421\u0442\u0440\u043E\u0439\u043A\u0430 \u0438 \u0440\u0435\u043C\u043E\u043D\u0442", /стройк|строительств|ремонт|construction|renovation|budow|baustelle|inşaat/iu, "\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043E \u0441\u0440\u043E\u043A\u0430\u0445 \u0438 \u0433\u0440\u0430\u0444\u0438\u043A\u0435 \u0440\u0430\u0431\u043E\u0442 \u043F\u043E\u0431\u043B\u0438\u0437\u043E\u0441\u0442\u0438."],
  ["\u0417\u0435\u043B\u0451\u043D\u044B\u0435 \u0437\u043E\u043D\u044B", /сквер|зелени|зелёный|greenery|zieleni|\bpark\b|\bgarden\b/iu, "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0443\u0442\u044C \u043A \u0431\u043B\u0438\u0436\u0430\u0439\u0448\u0435\u043C\u0443 \u043C\u0435\u0441\u0442\u0443 \u0434\u043B\u044F \u043F\u0440\u043E\u0433\u0443\u043B\u043E\u043A."]
];
function countTopics(reviews) {
  const texts = reviews.slice(0, 3).map((r) => r?.text).filter((t) => typeof t === "string" && !!t.trim());
  return { count: texts.length, hits: topics.map(([, pattern]) => texts.filter((t) => pattern.test(t)).length) };
}
function reviewReport(items) {
  const rows = items.map((i) => i.reviewStats).filter((r) => !!r && Number.isInteger(r.count) && r.count >= 0 && r.count <= 3 && Array.isArray(r.hits) && r.hits.length === topics.length && r.hits.every((n) => Number.isInteger(n) && n >= 0 && n <= r.count));
  if (!rows.length) return "";
  const total = rows.reduce((a, r) => a + r.count, 0);
  const heading = "## \u041E \u0447\u0451\u043C \u043F\u0438\u0448\u0443\u0442 \u043F\u043E\u0441\u0435\u0442\u0438\u0442\u0435\u043B\u0438 \u043C\u0435\u0441\u0442 \u0440\u044F\u0434\u043E\u043C\n";
  if (!total) return heading + "\u0412 \u0432\u044B\u0431\u043E\u0440\u043A\u0435 \u043D\u0435\u0442 \u0442\u0435\u043A\u0441\u0442\u043E\u0432\u044B\u0445 \u043E\u0442\u0437\u044B\u0432\u043E\u0432. \u0421\u0434\u0435\u043B\u0430\u0442\u044C \u0432\u044B\u0432\u043E\u0434\u044B \u043F\u043E \u043D\u0438\u043C \u043D\u0435\u043B\u044C\u0437\u044F.\n\n";
  const lines = topics.map(([label, , tip], i) => ({
    label,
    tip,
    count: rows.reduce((a, r) => a + r.hits[i], 0),
    sites: rows.filter((r) => r.hits[i]).length
  })).filter((t) => t.count).sort((a, b) => b.count - a.count);
  return heading + "Google Maps \xB7 \u041E\u0442\u0437\u044B\u0432\u043E\u0432 \u0441 \u0442\u0435\u043A\u0441\u0442\u043E\u043C \u2014 " + total + ", \u043C\u0435\u0441\u0442 \u2014 " + rows.filter((r) => r.count).length + ". \u0414\u043E \u0442\u0440\u0451\u0445 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u043D\u0430 \u043C\u0435\u0441\u0442\u043E.\n" + (lines.map((t) => t.label + " \u2014 " + t.count + " \u0438\u0437 " + total + " (\u043C\u0435\u0441\u0442 \u2014 " + t.sites + "). " + t.tip).join("\n") || "\u0412 \u044D\u0442\u043E\u0439 \u0432\u044B\u0431\u043E\u0440\u043A\u0435 \u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0440\u0430\u0441\u043F\u043E\u0437\u043D\u0430\u0442\u044C \u0442\u0435\u043C\u044B \u0434\u043B\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438.") + "\n\u0422\u0435\u043C\u044B \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u044B \u043F\u043E \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u043C \u0441\u043B\u043E\u0432\u0430\u043C. \u0423\u043F\u043E\u043C\u0438\u043D\u0430\u043D\u0438\u0435 \u043D\u0435 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E \u043E\u0437\u043D\u0430\u0447\u0430\u0435\u0442 \u0436\u0430\u043B\u043E\u0431\u0443. \u041E\u0442\u0437\u044B\u0432\u044B \u043E\u0442\u043D\u043E\u0441\u044F\u0442\u0441\u044F \u043A \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u043C \u0438 \u043D\u0435 \u043E\u043F\u0438\u0441\u044B\u0432\u0430\u044E\u0442 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u0432 \u043A\u0432\u0430\u0440\u0442\u0438\u0440\u0435.\n\n";
}
async function nearbyReport(env, b) {
  const lat = (b.south + b.north) / 2, lon = (b.west + b.east) / 2;
  const [place, nearby] = await Promise.all([osmLocation(env, lat, lon), nearbyNames(env, lat, lon)]);
  const locality = localityNames(place);
  const here = locality ? "\u0423 \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0433\u043E \u0434\u043E\u043C\u0430 \u2014 " + locality + " (\u043F\u043E \u0431\u043B\u0438\u0436\u0430\u0439\u0448\u0435\u043C\u0443 \u0430\u0434\u0440\u0435\u0441\u0443).\n" : "";
  if (!here && !nearby) return "";
  return "## \u0420\u0430\u0439\u043E\u043D\u044B \u0438 \u0436\u0438\u043B\u044B\u0435 \u043A\u043E\u043C\u043F\u043B\u0435\u043A\u0441\u044B \u0440\u044F\u0434\u043E\u043C\n" + here + nearby + "\n";
}
async function photonLabels(lat, lon) {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon), radius: "2", limit: "30" });
  for (const tag of ["place:neighbourhood", "place:quarter", "place:suburb", "place:city_block", "place:borough", "landuse:residential", "residential:housing_estate", "residential:complex"]) {
    params.append("osm_tag", tag);
  }
  try {
    const r = await fetch("https://photon.komoot.io/reverse?" + params, {
      headers: { "User-Agent": "QuarterPortrait/2.0 (https://portrait.tgmg.workers.dev)" },
      signal: AbortSignal.timeout(4200)
    });
    if (!r.ok) return [];
    const result = await r.json();
    return result.features.flatMap((f) => {
      const { osm_key, osm_value, name } = f.properties;
      if (!name || !params.getAll("osm_tag").includes(osm_key + ":" + osm_value)) return [];
      const [lon2, lat2] = f.geometry.coordinates;
      return [{ lat: lat2, lon: lon2, tags: { name, [osm_key]: osm_value } }];
    });
  } catch {
    return [];
  }
}
async function nearbyNames(env, lat, lon) {
  const key = "vicinity:v2:" + lat.toFixed(5) + "," + lon.toFixed(5);
  try {
    const cached = await env.PORTRAIT_KV?.get(key);
    if (cached) return cached;
  } catch {
  }
  const around = "(around:2000," + lat + "," + lon + ")";
  const query = `[out:json][timeout:5];(
    nwr["place"~"^(borough|suburb|quarter|neighbourhood|city_block|district)$"]["name"]${around};
    rel["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"]${around};
    nwr["landuse"="residential"]["name"]${around};
    nwr["residential"~"^(apartments|housing_estate|complex)$"]["name"]${around};
    nwr["building"]["name"~"^(\u0416\u041A |\u0416\u0438\u043B\u043E\u0439 \u043A\u043E\u043C\u043F\u043B\u0435\u043A\u0441 |Residential complex |Osiedle )",i]${around};
    );out body center 500;`;
  try {
    const primary = await mapFeatures(query, env.OVERPASS_URL, 1);
    const elements = primary?.length ? primary : await photonLabels(lat, lon);
    if (!elements.length && !primary) {
      const backup = await mapFeatures(query, env.OVERPASS_URL, 3, 1);
      if (backup) elements.push(...backup);
    }
    const groups = /* @__PURE__ */ new Map();
    for (const f of elements) {
      const t = f.tags || {}, name = (t["name:ru"] || t.name || "").replace(/[\r\n*#]/g, " ").slice(0, 90).trim();
      const p = f.center || f;
      if (!name || typeof p.lat !== "number" || typeof p.lon !== "number") continue;
      const meters = Math.round(111320 * Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos(lat * Math.PI / 180)));
      if (meters > 2e3) continue;
      const kind = /^(жк[ «"]|жилой комплекс |residential complex )/iu.test(name) || ["housing_estate", "complex"].includes(t.residential) ? "\u0416\u041A" : t.boundary === "administrative" || ["suburb", "borough", "district"].includes(t.place) ? "\u0420\u0430\u0439\u043E\u043D\u044B" : t.place ? "\u041C\u0438\u043A\u0440\u043E\u0440\u0430\u0439\u043E\u043D\u044B \u0438 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044B" : "\u0416\u0438\u043B\u044B\u0435 \u0442\u0435\u0440\u0440\u0438\u0442\u043E\u0440\u0438\u0438";
      const names = groups.get(kind) || /* @__PURE__ */ new Map();
      names.set(name, Math.min(meters, names.get(name) ?? Infinity));
      groups.set(kind, names);
    }
    const lines = Array.from(groups, ([kind, names]) => kind + " \u2014 " + Array.from(names).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([name, d]) => name + " (" + d + " \u043C)").join(", "));
    if (!lines.length) return "";
    const text = lines.join("\n") + "\n\u0420\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u044F \u0434\u043E \u043C\u0435\u0442\u043E\u043A \u0438\u043B\u0438 \u0446\u0435\u043D\u0442\u0440\u043E\u0432 \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432 \u0443\u043A\u0430\u0437\u0430\u043D\u044B \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439 \u0432 \u0440\u0430\u0434\u0438\u0443\u0441\u0435 2 \u043A\u043C.\n";
    try {
      await env.PORTRAIT_KV?.put(key, text, { expirationTtl: 86400 });
    } catch {
    }
    return text;
  } catch {
    return "";
  }
}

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

// worker/analysis.ts
var TYPE_TO_CATEGORY = {
  convenience: "\u0428\u043E\u043F\u0438\u043D\u0433",
  clothes: "\u0428\u043E\u043F\u0438\u043D\u0433",
  clinic: "\u0417\u0434\u043E\u0440\u043E\u0432\u044C\u0435",
  fitness_centre: "\u0421\u043F\u043E\u0440\u0442",
  beauty: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  hairdresser: "\u041A\u0440\u0430\u0441\u043E\u0442\u0430",
  kindergarten: "\u041E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u043D\u0438\u0435",
  cinema: "\u0414\u043E\u0441\u0443\u0433",
  nightclub: "\u0414\u043E\u0441\u0443\u0433",
  pub: "\u0415\u0434\u0430",
  fast_food: "\u0415\u0434\u0430",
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
function calculateScores(places, bbox, withRatingBonus = true, areaKm2 = bboxAreaKm2(bbox)) {
  const area = Math.max(areaKm2, 0.01);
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
        verdict: count === 0 ? `\u0432 \u0432\u044B\u0431\u043E\u0440\u043A\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u2014 ${e.hint}` : `\u043C\u0430\u043B\u043E (${count}) \u2014 ${e.hint}`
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
  if (scores.density < 15) watchouts.push("\u041D\u0430 \u043A\u0430\u0440\u0442\u0435 \u043E\u0442\u043C\u0435\u0447\u0435\u043D\u043E \u043C\u0430\u043B\u043E \u043C\u0435\u0441\u0442. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0435\u0448\u0438\u0439 \u043F\u0443\u0442\u044C \u0434\u043E \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u0430 \u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438.");
  const gaps = findGaps(cats, scores);
  const recommendation = gaps.length ? `\u041C\u0430\u043B\u043E \u043C\u0435\u0441\u0442 \u0432 \u0432\u044B\u0431\u043E\u0440\u043A\u0435: ${gaps.slice(0, 3).map((g) => g.category.toLowerCase()).join(", ")}.` : "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0435\u0448\u0438\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u043E\u0442 \u0434\u043E\u043C\u0430 \u0434\u043E \u043D\u0443\u0436\u043D\u044B\u0445 \u043C\u0435\u0441\u0442.";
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
  const closed = places.filter((p) => p.status === "CLOSED_PERMANENTLY" || p.status === "CLOSED_TEMPORARILY").slice(0, 6);
  const gaps = findGaps(cats, scores);
  let md = `## ${city || "\u0420\u0430\u0439\u043E\u043D"}
${brief.bullets[0]}
`;
  if (Object.keys(cats).length) md += "\n## \u0427\u0442\u043E \u0435\u0441\u0442\u044C \u0440\u044F\u0434\u043E\u043C\n";
  for (const [k, v] of Object.entries(cats).slice(0, 8)) md += `- ${k} \u2014 ${v}
`;
  if (topRated.length) md += "\n## \u041C\u0435\u0441\u0442\u0430 \u0441 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u043C\n";
  for (const p of topRated) md += `- **${p.name}** \u2605${p.rating} (${p.reviews_count} \u043E\u0442\u0437\u044B\u0432\u043E\u0432)
`;
  if (closed.length) md += "\n## \u0417\u0430\u043A\u0440\u044B\u0442\u044B\u0435 \u043C\u0435\u0441\u0442\u0430\n";
  for (const p of closed) md += `- ${p.name} \u2014 ${p.status === "CLOSED_PERMANENTLY" ? "\u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430" : "\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u043E"}
`;
  if (brief.watchouts.length) md += "\n## \u041D\u0430 \u0447\u0442\u043E \u043E\u0431\u0440\u0430\u0442\u0438\u0442\u044C \u0432\u043D\u0438\u043C\u0430\u043D\u0438\u0435\n";
  for (const w of brief.watchouts) md += `- ${w}
`;
  if (gaps.length) md += "\n## \u0427\u0435\u0433\u043E \u043C\u043E\u0436\u0435\u0442 \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0442\u044C \u0440\u044F\u0434\u043E\u043C\n";
  for (const g of gaps) md += `- ${g.category}: ${g.verdict}
`;
  if (diff.available && diff.headline) md += `
## \u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C
${diff.headline}
`;
  return md;
}

// worker/geo-verify.ts
async function verifyArea(env, bbox, poiCount, opts = {}) {
  const lat = opts.circle ? opts.circle.lat : (bbox.south + bbox.north) / 2;
  const lon = opts.circle ? opts.circle.lon : (bbox.west + bbox.east) / 2;
  const land = landScore(lat, lon);
  const place = "place" in opts ? opts.place : await reversePlace(env, lat, lon);
  const name = place?.name || "";
  if (opts.circle && opts.circle.radius > 6e3) {
    return {
      ok: false,
      kind: "sparse",
      confidence: 0.6,
      place_name: name,
      lat,
      lon,
      land,
      message: `\u041A\u0440\u0443\u0433 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u043E\u0439: ${(opts.circle.radius / 1e3).toFixed(1)} \u043A\u043C \u0440\u0430\u0434\u0438\u0443\u0441\u0430. \u0423\u043C\u0435\u043D\u044C\u0448\u0438\u0442\u0435 \u0434\u043E 4 \u043A\u043C, \u0438\u043D\u0430\u0447\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0431\u0443\u0434\u0443\u0442 \u0432\u044B\u0431\u043E\u0440\u043E\u0447\u043D\u044B\u043C\u0438.`
    };
  }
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
function placesConfigured(env) {
  return Boolean(env.GOOGLE_MAPS_API_KEY);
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
async function readSnapshot(env, key, bbox) {
  try {
    const raw = await env.PORTRAIT_KV.get(kvKey(key));
    if (!raw) return null;
    const snap = JSON.parse(raw);
    if (!snap || snap.version !== 2) return null;
    if (bbox && (!snap.bbox || ["north", "south", "west", "east"].some((side) => Math.abs(snap.bbox[side] - bbox[side]) >= 1e-6))) return null;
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

// worker/api.ts
init_http();
init_auth();

// worker/demo.ts
var UBUD = { lat: -8.5069, lon: 115.2625 };
function nearUbud(lat, lon) {
  return Math.abs(lat - UBUD.lat) < 0.08 && Math.abs(lon - UBUD.lon) < 0.08;
}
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
var DEFAULT_ACTOR = "nwua9Gu5YrADL7ZDj";
var RUN_TTL_SEC = 900;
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
  return Boolean(env.APIFY_TOKEN && actorId(env) === DEFAULT_ACTOR);
}
function actorId(env) {
  return (env.APIFY_ACTOR_ID || DEFAULT_ACTOR).trim();
}
function syncWaitSec(env) {
  const n = Number(env.APIFY_SYNC_WAIT_SEC || "55");
  return Math.min(Math.max(Number.isFinite(n) ? n : 55, 10), 90);
}
function maxPlaces(env) {
  const n = Number(env.APIFY_MAX_PLACES || "120");
  return Math.min(Math.max(Number.isFinite(n) ? n : 120, 10), 120);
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
  const url = `https://api.apify.com/v2${path}`;
  return fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${env.APIFY_TOKEN}`, accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(2e4)
  });
}
async function startRun(env, bbox, categories, reviews) {
  const queries = categories.map((k) => CATEGORY_QUERIES[k]?.[0]).filter(Boolean);
  if (!queries.length) throw new Error("Empty search");
  const { west: w, east: e, north: n, south: s } = bbox;
  const input = {
    searchStringsArray: queries,
    customGeolocation: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
    maxCrawledPlacesPerSearch: Math.max(1, Math.floor(maxPlaces(env) / queries.length)),
    language: "ru",
    maxReviews: reviews ? 3 : 0,
    scrapeReviewsPersonalData: false,
    maxImages: 0,
    scrapeContacts: false
  };
  const r = await apifyFetch(env, `/acts/${actorId(env)}/runs?maxTotalChargeUsd=${APIFY_CENTS / 100}&timeout=120`, {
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
  const deadline = Date.now() + syncWaitSec(env) * 1e3;
  while (run.status === "READY" || run.status === "RUNNING") {
    if (Date.now() > deadline) {
      await unstick(env, run.id);
      throw new Error("Apify \u043D\u0435 \u0443\u0441\u043F\u0435\u043B \u0437\u0430 \u043E\u0442\u0432\u0435\u0434\u0451\u043D\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F)");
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
  const rating = num(pick(r, ["totalScore", "rating", "score", "avgRating", "ratingValue", "aggregateRating"]));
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
  const key = `google-counts-v2:${!!opts.reviews}:${maxPlaces(env)}:${runKey(bbox, categories)}`;
  if (!opts.refresh) {
    const cached = await env.PORTRAIT_KV.get(key).catch(() => null);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Date.now() - parsed.at < RUN_TTL_SEC * 1e3) {
          return { ...parsed.result, cached: true };
        }
      } catch {
      }
    }
  }
  const started = Date.now();
  const { run, queries } = await startRun(env, bbox, categories, !!opts.reviews);
  const done = await waitRun(env, run);
  if (done.status !== "SUCCEEDED") {
    throw new Error(`Apify run ${done.status}${done.defaultDatasetId ? "" : " (dataset \u043D\u0435\u0442)"}`);
  }
  if (!done.defaultDatasetId) throw new Error("Apify: dataset id missing after SUCCEEDED");
  const items = (await fetchItems(env, done.defaultDatasetId)).slice(0, maxPlaces(env));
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
  const reviewStats = {};
  if (opts.reviews) for (const raw of items) {
    const p = normalizeApifyItem(raw);
    const reviews = raw?.reviews;
    if (p && seen.has(p.id))
      reviewStats[p.id] = countTopics(Array.isArray(reviews) ? reviews : []);
  }
  const result = {
    reviewStats,
    asOf: Date.now(),
    usageTotalUsd: done.usageTotalUsd,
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

// worker/boundaries.ts
var CACHE_TTL_SEC = 30 * 24 * 60 * 60;
var MAX_ITEMS = 400;
function cacheKey(bbox) {
  const round = (n) => Math.round(n * 100) / 100;
  return `bounds:v2:${round(bbox.south)},${round(bbox.west)},${round(bbox.north)},${round(bbox.east)}`;
}
function ringAreaKm2(ring) {
  if (ring.length < 3) return 0;
  const lat0 = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const kx = 111.32 * Math.cos(lat0 * Math.PI / 180);
  const ky = 111.32;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [y1, x1] = ring[i];
    const [y2, x2] = ring[(i + 1) % ring.length];
    sum += x1 * ky * (y2 * kx) - x2 * ky * (y1 * kx);
  }
  return Math.abs(sum) / 2;
}
function pointInRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    const intersects = yi > lat !== yj > lat && lon < (xj - xi) * (lat - yi) / (yj - yi + Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}
function kindFor(level, tags) {
  if (level === 8) return "district";
  if (level === 9) return "microdistrict";
  if (level === 10) return "quarter";
  if (["suburb", "borough", "district"].includes(tags.place)) return "district";
  if (tags.place === "neighbourhood" || tags.place === "quarter" || tags.place === "city_block") return "quarter";
  return null;
}
function buildQuery(bbox) {
  const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  return `[out:json][timeout:5];
(
  relation["boundary"="administrative"]["admin_level"~"^(8|9|10)$"](${b});
  way["boundary"="administrative"]["admin_level"~"^(8|9|10)$"](${b});
  relation["place"~"^(suburb|neighbourhood|quarter|borough|city_block|district)$"](${b});
  way["place"~"^(suburb|neighbourhood|quarter|borough|city_block|district)$"](${b});
);
out tags geom;`;
}
function ringsOf(el) {
  const rings = [];
  const toRing = (g) => {
    if (!g || g.length < 3) return null;
    const ring = g.map((p) => [p.lat, p.lon]);
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
    return ring;
  };
  if (el.type === "way") {
    const ring = toRing(el.geometry);
    if (ring) rings.push(ring);
  } else if (Array.isArray(el.members)) {
    for (const m of el.members) {
      if (m.role === "inner") continue;
      const ring = toRing(m.geometry);
      if (ring) rings.push(ring);
    }
  }
  return rings;
}
async function fetchFromOverpass(env, bbox) {
  const elements = await mapFeatures(buildQuery(bbox), env.OVERPASS_URL);
  if (!elements) return null;
  const items = [];
  for (const el of elements) {
    const tags = el.tags || {};
    const name = (tags["name:ru"] || tags.name || "").trim();
    if (!name) continue;
    const level = Number(tags.admin_level || 0) || 0;
    const kind = kindFor(level, tags);
    if (!kind) continue;
    const rings = ringsOf(el);
    if (!rings.length) continue;
    const area = rings.reduce((s, r) => s + ringAreaKm2(r), 0);
    if (area <= 0) continue;
    const outer = rings[0];
    const center = outer.reduce(
      (acc, p) => ({ lat: acc.lat + p[0] / outer.length, lon: acc.lon + p[1] / outer.length }),
      { lat: 0, lon: 0 }
    );
    items.push({
      id: `${el.type}/${el.id}`,
      name,
      kind,
      level,
      center,
      area_km2: Math.round(area * 1e3) / 1e3,
      rings
    });
  }
  items.sort((a, b) => a.area_km2 - b.area_km2);
  return items.slice(0, MAX_ITEMS);
}
async function loadBoundaries(env, bbox) {
  const key = cacheKey(bbox);
  try {
    const cached = await env.PORTRAIT_KV.get(key);
    if (cached) {
      const parsed = JSON.parse(cached);
      return { available: parsed.items.length > 0, source: "cache", as_of: parsed.as_of, items: parsed.items };
    }
  } catch {
  }
  let items = null;
  try {
    items = await fetchFromOverpass(env, bbox);
  } catch {
    items = null;
  }
  if (!items) {
    return {
      available: false,
      source: "none",
      as_of: null,
      items: []
    };
  }
  const asOf = Date.now();
  try {
    await env.PORTRAIT_KV.put(key, JSON.stringify({ as_of: asOf, items }), { expirationTtl: items.length ? CACHE_TTL_SEC : 900 });
  } catch {
  }
  return { available: items.length > 0, source: "osm-overpass", as_of: asOf, items };
}
function nameForPoint(items, lat, lon) {
  let district = "";
  let quarter = "";
  let bestDistrict = Infinity;
  let bestQuarter = Infinity;
  for (const item of items) {
    if (!pointInRing(lat, lon, item.rings[0])) continue;
    if (item.kind === "district") {
      if (item.area_km2 < bestDistrict) {
        bestDistrict = item.area_km2;
        district = item.name;
      }
    } else if (item.area_km2 < bestQuarter) {
      bestQuarter = item.area_km2;
      quarter = item.name;
    }
  }
  if (!district && !quarter) return null;
  return { district, quarter };
}

// worker/districts.ts
var CELL_DEG = 25e-4;
var MAX_CELLS = 36;
var MIN_PLACES = 3;
function labelFromBoundaries(boundaries, lat, lon) {
  const named = nameForPoint(boundaries, lat, lon);
  if (!named) return null;
  const parts = [named.quarter, named.district].filter(Boolean);
  const label = named.quarter || named.district;
  const level = named.quarter ? boundaries.find((b) => b.name === named.quarter)?.level : boundaries.find((b) => b.name === named.district)?.level;
  return { label: label || parts.join(" \xB7 "), district: named.district || void 0, quarter: named.quarter || void 0, level };
}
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
async function buildDistrictReport(env, area) {
  const shape = area && "kind" in area ? area : { kind: "bbox", bbox: area };
  const bbox = shapeBBox(shape);
  const key = snapshotKey(bbox);
  const stored = await readSnapshot(env, key);
  const snap = stored?.bbox && stored.bbox.south <= bbox.south && stored.bbox.north >= bbox.north && stored.bbox.west <= bbox.west && stored.bbox.east >= bbox.east ? stored : null;
  const base = {
    bbox: bboxToString(bbox),
    shape: shape.kind,
    area_km2: Math.round(shapeAreaKm2(shape, bboxAreaKm2) * 1e3) / 1e3,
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
    base.note = "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB \u0438 \u0437\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u0435 \u0430\u043D\u0430\u043B\u0438\u0437.";
    base.hints = ["\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0438 \u0440\u0430\u0439\u043E\u043D\u044B \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u0437\u0434\u0435\u0441\u044C \u0441\u0440\u0430\u0437\u0443 \u043F\u043E\u0441\u043B\u0435 \u0430\u043D\u0430\u043B\u0438\u0437\u0430 \u044D\u0442\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438."];
    return base;
  }
  const raw = snap.places.filter((p) => pointInShape(shape, p.lat, p.lon)).map((p) => ({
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
  const places = snap.source === "osm" ? (await syncVenues(env, shape, raw)).places : raw;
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
  const [bounds, centerPlace] = await Promise.all([
    loadBoundaries(env, bbox),
    osmLocation(env, (bbox.north + bbox.south) / 2, (bbox.east + bbox.west) / 2)
  ]);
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
      if (shape.kind === "circle" && !pointInShape(shape, (cell.south + cell.north) / 2, (cell.west + cell.east) / 2)) {
        continue;
      }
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
      const named = labelFromBoundaries(bounds.items, centerLat, centerLon);
      cells.push({
        id: `${r}-${c}`,
        label: named?.label || cellLabel(centerLat, centerLon, bbox),
        district: named?.district,
        quarter: named?.quarter,
        admin_level: named?.level,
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
  const priority = (c) => c.quarter || c.district ? 0 : cellPriority(c.label);
  cells.sort((a, b) => {
    const p = priority(a) - priority(b);
    return p !== 0 ? p : b.index - a.index;
  });
  const best = cells[0]?.label || null;
  const quietest = cells.length ? [...cells].sort((a, b) => a.index - b.index)[0].label : null;
  const touched = /* @__PURE__ */ new Map();
  for (const cell of cells) {
    const hit = labelFromBoundaries(bounds.items, cell.center.lat, cell.center.lon);
    if (hit?.district) touched.set(hit.district, "district");
    if (hit?.quarter) touched.set(hit.quarter, "quarter");
  }
  const neighbors = bounds.items.filter((b) => b.kind !== "district").map((b) => {
    const inside = places.filter(
      (p) => p.lat >= b.center.lat - 0.02 && p.lat <= b.center.lat + 0.02 && p.lon >= b.center.lon - 0.02 && p.lon <= b.center.lon + 0.02
    );
    return { name: b.name, kind: b.kind, index: 0, places: inside.length, area: b.area_km2 };
  }).filter((n) => n.places > 0 && !touched.has(n.name)).sort((a, b) => b.places - a.places).slice(0, 6).map((n) => ({ name: n.name, kind: n.kind, index: n.index, places: n.places }));
  base.boundaries = {
    available: bounds.available,
    source: bounds.source,
    as_of: bounds.as_of,
    note: bounds.note
  };
  base.cells = cells;
  base.summary = {
    best,
    quietest,
    count: cells.length,
    area_name: snap.city || "",
    locality: localityNames(centerPlace),
    nearby: bounds.available ? "" : await nearbyNames(env, (bbox.north + bbox.south) / 2, (bbox.west + bbox.east) / 2),
    districts: [...touched.entries()].filter(([, k]) => k === "district").map(([n]) => n),
    neighbors
  };
  base.hints = [];
  if (cells.length) {
    base.hints.push(
      cells.length < 4 ? "\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u043C\u0430\u043B\u0435\u043D\u044C\u043A\u0430\u044F: \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u0441\u043E\u0441\u0435\u0434\u043D\u0438\u0435 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044B, \u0432\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0442\u0435\u0440\u0440\u0438\u0442\u043E\u0440\u0438\u044E \u043F\u043E\u0448\u0438\u0440\u0435." : "\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0441\u0447\u0438\u0442\u0430\u044E\u0442\u0441\u044F \u043F\u043E \u0441\u0435\u0442\u043A\u0435 \u043E\u043A\u043E\u043B\u043E 250 \u043C: \u044D\u0442\u043E 2\u20133 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u0438\u0445 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430 \u0432 \u043A\u043B\u0435\u0442\u043A\u0435."
    );
    if (!bounds.available) {
      base.hints.push("\u041F\u043E\u0434\u043F\u0438\u0441\u0438 \u0443\u0447\u0430\u0441\u0442\u043A\u043E\u0432 \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u044E\u0442 \u0438\u0445 \u043F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u0442\u043E\u0447\u043A\u0438.");
    } else if (cells.some((c) => c.district || c.quarter)) {
      base.hints.push("\u0418\u043C\u0435\u043D\u0430 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u043E\u0432 \u0432\u0437\u044F\u0442\u044B \u0438\u0437 OpenStreetMap (ODbL). \u0412\u043D\u0443\u0442\u0440\u0438 \u043E\u0434\u043D\u043E\u0433\u043E \u0440\u0430\u0439\u043E\u043D\u0430 \u043C\u043E\u0436\u0435\u0442 \u0431\u044B\u0442\u044C \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u043A\u043B\u0435\u0442\u043E\u043A.");
    }
    base.hints.push("\u0421\u0440\u0430\u0432\u043D\u0438\u0442\u044C \u0434\u0432\u0430 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430 \u0438 \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u0430\u0441\u043F\u043E\u0440\u0442 \u0440\u0430\u0439\u043E\u043D\u0430 \u043C\u043E\u0436\u043D\u043E \u0432 \u043E\u0442\u0447\u0451\u0442\u0435.");
    if (cells.some((c) => c.closed_permanently > 0)) {
      base.hints.push("\u0412 \u043A\u043B\u0435\u0442\u043A\u0430\u0445, \u0433\u0434\u0435 \u043C\u043D\u043E\u0433\u043E \u0437\u0430\u043A\u0440\u044B\u0442\u044B\u0445 \u0442\u043E\u0447\u0435\u043A, \u0441\u043C\u043E\u0442\u0440\u0438\u0442\u0435 \u0440\u0430\u0437\u0434\u0435\u043B \xAB\u0427\u0442\u043E \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u043E\u0441\u044C\xBB.");
    }
  } else {
    base.note = "\u0412 \u044D\u0442\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u0430\u043B\u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439, \u0447\u0442\u043E\u0431\u044B \u0434\u0435\u043B\u0438\u0442\u044C \u0435\u0451 \u043D\u0430 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044B. \u0412\u044B\u0434\u0435\u043B\u0438\u0442\u0435 \u0440\u0430\u0439\u043E\u043D \u0448\u0438\u0440\u0435.";
  }
  return base;
}

// worker/signin.ts
init_auth();
init_http();
var SESSION_COOKIE = "qp_session";
var STATE_TTL_SEC = 600;
var SESSION_TTL_SEC = 60 * 60 * 24 * 30;
var enc = new TextEncoder();
function hex(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  for (const b of view) out += b.toString(16).padStart(2, "0");
  return out;
}
function randomHex(size = 16) {
  const buf = new Uint8Array(size);
  crypto.getRandomValues(buf);
  return hex(buf);
}
function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}
async function hmac(keyBytes, message) {
  const raw = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength);
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}
function accountId(provider, externalId) {
  return `${provider}_${externalId}`;
}
async function readAccount(env, id) {
  try {
    const raw = await env.PORTRAIT_KV.get(`acct:${id}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
async function saveAccount(env, account) {
  await env.PORTRAIT_KV.put(`acct:${account.id}`, JSON.stringify(account));
}
async function putState(env, provider) {
  const state = randomHex(16);
  await env.PORTRAIT_KV.put(`oauth:${state}`, provider, { expirationTtl: STATE_TTL_SEC });
  return state;
}
async function takeState(env, state, provider) {
  if (!state) return false;
  const key = `oauth:${state}`;
  const stored = await env.PORTRAIT_KV.get(key);
  if (stored !== provider) return false;
  await env.PORTRAIT_KV.delete(key);
  return true;
}
function sessionCookie(value, maxAge) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${maxAge}`;
}
async function finish(env, account, origin, telegramLogin = false) {
  const token = await signToken(env, { telegramLogin, sub: account.id, email: account.email, plan: "free" });
  return new Response(null, {
    status: 302,
    headers: {
      location: `${origin}/?welcome=1`,
      "set-cookie": sessionCookie(token, SESSION_TTL_SEC),
      "cache-control": "no-store",
      "referrer-policy": "no-referrer"
    }
  });
}
async function signinConfig(env, origin) {
  return json(
    {
      telegram: {
        bot: env.TELEGRAM_BOT_NAME || "",
        botId: env.TELEGRAM_BOT_TOKEN?.match(/^([1-9]\d+):/)?.[1] || "",
        callback: `${origin}/api/auth/telegram/callback`,
        ready: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_NAME && env.SUPABASE_SERVICE_KEY && env.PORTRAIT_KV)
      },
      mailru: {
        authorize: `${origin}/api/auth/mailru/start`,
        ready: Boolean(env.MAILRU_CLIENT_ID && env.MAILRU_CLIENT_SECRET)
      },
      email: { ready: false }
    },
    { headers: { "cache-control": "no-store" } }
  );
}
async function verifyTelegram(env, params) {
  const botToken = env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return null;
  const hash = params.get("hash") || "";
  if (!hash) return null;
  const pairs = [];
  const fields = {};
  params.forEach((value, key) => {
    if (key === "hash") return;
    fields[key] = value;
    pairs.push(`${key}=${value}`);
  });
  pairs.sort();
  const secret = await sha256(botToken);
  const signature = hex(await hmac(secret, pairs.join("\n")));
  if (!sameHex(signature, hash.toLowerCase())) return null;
  const authDate = Number(fields.auth_date || 0);
  if (!authDate || Date.now() / 1e3 - authDate > 86400) return null;
  const externalId = fields.id;
  if (!/^[1-9]\d{0,18}$/.test(externalId || "")) return null;
  const name = [fields.first_name, fields.last_name].filter(Boolean).join(" ");
  const id = accountId("telegram", externalId);
  const now = Date.now();
  const existing = await readAccount(env, id);
  const account = {
    id,
    provider: "telegram",
    external_id: externalId,
    // У Telegram почты нет: вход идёт по id, почту человек укажет в профиле.
    email: existing?.email || "",
    name: name || existing?.name || "",
    username: fields.username || existing?.username || "",
    avatar: fields.photo_url || existing?.avatar || "",
    created_at: existing?.created_at || now,
    last_login: now
  };
  await saveAccount(env, account);
  return account;
}
async function startOAuth(env, provider, origin) {
  const state = await putState(env, provider);
  const redirect = `${origin}/api/auth/${provider}/callback`;
  if (!env.MAILRU_CLIENT_ID) return fail(503, "MAILRU_CLIENT_ID \u043D\u0435 \u0437\u0430\u0434\u0430\u043D");
  const url = "https://oauth.mail.ru/login?" + new URLSearchParams({
    response_type: "code",
    client_id: env.MAILRU_CLIENT_ID,
    redirect_uri: redirect,
    state,
    scope: "userinfo"
  }).toString();
  return redirectTo(url);
}
function redirectTo(url) {
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } });
}
async function mailruProfile(env, code, redirect) {
  if (!env.MAILRU_CLIENT_ID || !env.MAILRU_CLIENT_SECRET) return null;
  const tokenRes = await fetch("https://oauth.mail.ru/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: env.MAILRU_CLIENT_ID,
      client_secret: env.MAILRU_CLIENT_SECRET,
      redirect_uri: redirect
    }).toString(),
    signal: AbortSignal.timeout(8e3)
  });
  if (!tokenRes.ok) return null;
  const token = await tokenRes.json();
  if (!token.access_token) return null;
  const infoRes = await fetch(
    "https://oauth.mail.ru/userinfo?" + new URLSearchParams({ access_token: token.access_token }).toString(),
    { signal: AbortSignal.timeout(8e3) }
  );
  if (!infoRes.ok) return null;
  const info = await infoRes.json();
  if (!info.id) return null;
  return {
    externalId: info.id,
    email: info.email || "",
    name: info.name || info.nickname || "",
    username: info.nickname,
    avatar: info.image || ""
  };
}
async function oauthCallback(env, provider, url) {
  const origin = url.origin;
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const error = url.searchParams.get("error") || "";
  if (error) return back(origin, `\u0432\u0445\u043E\u0434 \u043E\u0442\u043C\u0435\u043D\u0451\u043D: ${error}`);
  if (!code) return back(origin, "\u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u043A\u043E\u0434");
  if (!await takeState(env, state, provider)) return back(origin, "\u0441\u0441\u044B\u043B\u043A\u0430 \u0432\u0445\u043E\u0434\u0430 \u0443\u0441\u0442\u0430\u0440\u0435\u043B\u0430, \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437");
  const redirect = `${origin}/api/auth/${provider}/callback`;
  let profile = null;
  try {
    profile = await mailruProfile(env, code, redirect);
  } catch {
    return back(origin, "\u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B, \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437");
  }
  if (!profile) return back(origin, "\u043D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0443 \u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440\u0430");
  const id = accountId(provider, profile.externalId);
  const existing = await readAccount(env, id);
  const now = Date.now();
  const account = {
    id,
    provider,
    external_id: profile.externalId,
    email: profile.email || existing?.email || "",
    name: profile.name || existing?.name || "",
    username: profile.username || existing?.username || "",
    avatar: profile.avatar || existing?.avatar || "",
    created_at: existing?.created_at || now,
    last_login: now
  };
  await saveAccount(env, account);
  return finish(env, account, origin);
}
async function canTestReports(env, req, user) {
  const id = env.ADMIN_TELEGRAM_ID?.trim();
  if (!env.SUPABASE_SERVICE_KEY || !id || !/^[1-9]\d{0,18}$/.test(id) || user !== "telegram_" + id) return false;
  const claims = await verifyToken(env, readSessionToken(req));
  return claims?.telegramLogin === true && claims.sub === user;
}
async function telegramCallback(env, url, req) {
  if (!env.SUPABASE_SERVICE_KEY || !env.PORTRAIT_KV) return back(url.origin, "\u0412\u0445\u043E\u0434 Telegram \u043F\u043E\u043A\u0430 \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D");
  const direct = req.method === "POST";
  if (direct && (req.headers.get("origin") !== url.origin || !req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")))
    return fail(403, "\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u0432\u0445\u043E\u0434\u0430");
  const params = direct ? new URLSearchParams(await req.text()) : url.searchParams;
  const age = Date.now() / 1e3 - Number(params.get("auth_date"));
  if (direct && (!Number.isFinite(age) || age < -60 || age > 300)) return back(url.origin, "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u0432\u0445\u043E\u0434 \u0432 Telegram \u0437\u0430\u043D\u043E\u0432\u043E");
  const account = await verifyTelegram(env, params);
  if (!account) return back(url.origin, "\u043F\u043E\u0434\u043F\u0438\u0441\u044C Telegram \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u043B\u0430, \u043F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437");
  return finish(env, account, url.origin, direct);
}
function back(origin, message) {
  return new Response(null, {
    status: 302,
    headers: {
      location: `${origin}/?auth_error=${encodeURIComponent(message)}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer"
    }
  });
}
async function signinMe(env, req) {
  const token = readSessionToken(req);
  if (!token) return json({ signed_in: false });
  const sub = await accountFromToken(env, token);
  if (!sub) return json({ signed_in: false });
  const account = await readAccount(env, sub);
  if (!account) return json({ signed_in: false });
  return json({
    signed_in: true,
    can_test_reports: account.provider === "telegram" && await canTestReports(env, req, account.id),
    id: account.id,
    provider: account.provider,
    name: account.name,
    email: account.email,
    username: account.username || "",
    avatar: account.avatar || "",
    created_at: account.created_at
  });
}
async function accountFromToken(env, token) {
  const { verifyToken: verifyToken2 } = await Promise.resolve().then(() => (init_auth(), auth_exports));
  const claims = await verifyToken2(env, token);
  return claims?.sub || null;
}
function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`;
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
    return !bucket.startsWith("pro:");
  }
}
var FRESH_TTL_MIN = 20;
async function analyzeCore(env, bbox, categories, opts = {}) {
  const key = snapshotKey(bbox);
  const middle = { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 };
  const location = reversePlace(env, middle.lat, middle.lon).catch(() => null);
  const stored = await readSnapshot(env, key, bbox);
  const prev = stored?.source === "osm" || env.DEMO_ANALYSIS === "true" ? stored : null;
  const fresh = prev && Date.now() - prev.as_of < FRESH_TTL_MIN * 6e4 && !opts.refresh;
  let places = [];
  let demo = false;
  let source = "apify";
  let requests = 0;
  let truncated = false;
  let coverage = "";
  async function fromSnapshot(prev2, fallback) {
    const place2 = await location;
    source = prev2.source === "osm" ? "osm" : "apify";
    places = prev2.places.map((p) => ({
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
      source: prev2.source || "apify",
      fetched_at: prev2.as_of
    }));
    coverage = fallback ? "\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0437\u0430 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 \u0441\u0443\u0442\u043A\u0438." : "\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0437\u0430 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 20 \u043C\u0438\u043D\u0443\u0442.";
    return {
      places,
      snapshot: prev2,
      fallback,
      diff: diffSnapshots(prev2, places),
      source,
      requests: 0,
      truncated: false,
      coverage,
      lat: (bbox.south + bbox.north) / 2,
      lon: (bbox.west + bbox.east) / 2,
      locality: localityNames(place2),
      placeName: prev2.city,
      verify: await verifyArea(env, bbox, places.length, { place: place2 }),
      freshness: buildFreshness({ asOf: prev2.as_of, source, cached: true, ttlMin: FRESH_TTL_MIN, changes: 0 })
    };
  }
  if (fresh && prev) return fromSnapshot(prev, false);
  let apifyInfo = void 0;
  if (!places.length && !apifyConfigured(env) && !placesConfigured(env) && env.DEMO_ANALYSIS === "true" && nearUbud((bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2)) {
    places = demoPlaces();
    demo = true;
    source = "apify";
    coverage = "\u0414\u0435\u043C\u043E-\u0434\u0430\u043D\u043D\u044B\u0435 (DEMO_ANALYSIS=true): \u0441\u0435\u0442\u044C \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430, \u043F\u043E\u043A\u0430\u0437\u0430\u043D \u043E\u0431\u0440\u0430\u0437\u0435\u0446 \u0440\u0430\u0439\u043E\u043D\u0430 \u0423\u0431\u0443\u0434.";
  }
  if (!places.length) {
    source = "osm";
    try {
      places = await fetchOsmPlaces(bbox, 1500, env.OVERPASS_URL);
    } catch (error) {
      if (!opts.warmOnly && prev?.source === "osm" && prev.places.length && Date.now() - prev.as_of < 864e5)
        return fromSnapshot(prev, true);
      throw error;
    }
    coverage = `OpenStreetMap (\u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E). ${places.length} \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432; \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u2014 \u0434\u043B\u044F \u043D\u0438\u0445 \u043D\u0443\u0436\u0435\u043D \u043A\u043B\u044E\u0447 Google Places.`;
  }
  const place = await location;
  const placeName = place?.name || prev?.city || (demo ? "\u0423\u0431\u0443\u0434, \u0411\u0430\u043B\u0438 (\u0434\u0435\u043C\u043E)" : "");
  const snapKey = key;
  const diff = diffSnapshots(prev, places);
  const verify = await verifyArea(env, bbox, places.length, { place });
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
    locality: localityNames(place),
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
      types: p.types,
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
  const circleBody = body.circle ? typeof body.circle === "string" ? body.circle : [body.circle.lat, body.circle.lon, body.circle.radius].join(",") : null;
  const shape = parseArea({ bbox: body.bbox || null, circle: circleBody, shape: body.circle ? "circle" : "bbox" });
  if (!shape) return fail(400, '\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0435 \u0440\u0430\u0437\u043E\u0431\u0440\u0430\u043D\u0430: \u043E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F bbox "south,west,north,east" \u0438\u043B\u0438 circle "lat,lon,\u0440\u0430\u0434\u0438\u0443\u0441 \u0432 \u043C\u0435\u0442\u0440\u0430\u0445"');
  const bbox = shapeBBox(shape);
  const categories = Array.isArray(body.categories) && body.categories.length ? body.categories : DEFAULT_CATEGORIES;
  const areaKm2 = shapeAreaKm2(shape, bboxAreaKm2);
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
      radius: shape.kind === "circle" ? Math.round(shape.radius) : body.radius,
      maxRequests: areaKm2 > 12 ? 12 : 9
    });
    const inside = shape.kind === "circle" ? core.places.filter((p) => pointInShape(shape, p.lat, p.lon)) : core.places;
    const { places: kept, synced } = core.source === "osm" ? await syncVenues(env, shape, inside) : { places: inside, synced: false };
    if (synced) {
      core.diff = diffSnapshots(null, kept);
      core.coverage = "\u0414\u043B\u044F \u0441\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u0445 \u0442\u0438\u043F\u043E\u0432 \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u0430 \u0432\u044B\u0431\u043E\u0440\u043A\u0430 Google Maps. \u041E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u043E\u0431\u044A\u0435\u043A\u0442\u044B \u0432\u0437\u044F\u0442\u044B \u0438\u0437 OpenStreetMap.";
    }
    const scores = calculateScores(kept, bbox, core.source === "google", areaKm2);
    const cats = categoriesForPlaces(kept);
    const alerts = buildAlerts(kept, core.diff);
    const gaps = findGaps(cats, scores);
    const brief = buildBrief(core.placeName, scores, cats, core.diff);
    if (!synced && shape.kind === "circle" && kept.length !== core.places.length) {
      core.coverage = (core.coverage ? core.coverage + " " : "") + `\u0412\u043D\u0443\u0442\u0440\u0438 \u043A\u0440\u0443\u0433\u0430 ${kept.length} \u043C\u0435\u0441\u0442 \u0438\u0437 ${core.places.length} \u043D\u0430\u0439\u0434\u0435\u043D\u043D\u044B\u0445 \u043F\u043E \u0440\u0430\u043C\u043A\u0435.`;
    }
    return json({
      // ---- контракт старого фронта ----
      organizations: toOrganizations(kept),
      synced,
      fallback: !!core.fallback,
      scores,
      categories: cats,
      org_text: toOrgText(kept),
      // ---- новые данные ----
      area: {
        name: core.placeName,
        locality: core.locality,
        lat: core.lat,
        lon: core.lon,
        bbox: bboxToString(bbox),
        shape: shape.kind,
        circle: shape.kind === "circle" ? { lat: shape.lat, lon: shape.lon, radius: shape.radius } : null,
        area_km2: Math.round(areaKm2 * 1e3) / 1e3,
        verify: core.verify
      },
      freshness: core.freshness,
      changes: core.diff,
      alerts,
      gaps,
      brief,
      source: core.source,
      demo: core.source === "apify" && !core.apify,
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
  } catch {
    const center = await reversePlace(env, (bbox.north + bbox.south) / 2, (bbox.west + bbox.east) / 2);
    return json({ error: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043E\u0431\u0437\u043E\u0440. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.", locality: localityNames(center) }, { status: 503 });
  }
}
async function handleScrapeStart(env, req) {
  const status = await planStatus(env, req);
  if (!env.SUPABASE_SERVICE_KEY || !status.user_id)
    return fail(402, "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442.");
  if (!env.PORTRAIT_KV) return fail(503, "\u0414\u043B\u044F \u0433\u043B\u0443\u0431\u043E\u043A\u043E\u0433\u043E \u0430\u043D\u0430\u043B\u0438\u0437\u0430 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F KV");
  if (!apifyConfigured(env)) return fail(503, "\u0421\u0431\u043E\u0440 Google Maps \u043F\u043E\u043A\u0430 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D");
  if (!req.headers.get("content-type")?.includes("application/json")) return fail(415, "\u041E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F JSON");
  const body = await req.json().catch(() => null);
  if (!body || typeof body.bbox !== "string") return fail(400, "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043E\u0431\u043B\u0430\u0441\u0442\u044C");
  const c = body.circle;
  const area = parseArea({
    bbox: body.bbox,
    shape: c ? "circle" : "bbox",
    circle: c ? [c.lat, c.lon, c.radius].join(",") : null
  });
  if (!area || area.kind === "circle" && area.radius > 1200) return fail(400, "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0440\u0430\u0434\u0438\u0443\u0441 \u0434\u043E 1200 \u043C");
  const bbox = shapeBBox(area);
  const width = (bbox.east - bbox.west) * 111.32 * Math.max(0.2, Math.cos((bbox.south + bbox.north) * Math.PI / 360));
  if (width > 2.41 || (bbox.north - bbox.south) * 111.32 > 2.41 || bbox.west < -180 || bbox.east > 180 || bbox.north > 90 || bbox.south < -90 || area.kind === "bbox" && bboxAreaKm2(bbox) > 4.53)
    return fail(400, "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u0430\u044F \u043E\u0431\u043B\u0430\u0441\u0442\u044C. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043E\u0434\u0438\u043D \u0430\u0434\u0440\u0435\u0441 \u0438\u043B\u0438 \u0443\u043C\u0435\u043D\u044C\u0448\u0438\u0442\u0435 \u0432\u044B\u0434\u0435\u043B\u0435\u043D\u0438\u0435 \u0434\u043E 4,53 \u043A\u043C\xB2 \u0438 2,4 \u043A\u043C \u043F\u043E \u043A\u0430\u0436\u0434\u043E\u0439 \u0441\u0442\u043E\u0440\u043E\u043D\u0435.");
  if (!env.LEDGER) return fail(503, "\u0423\u0447\u0451\u0442 \u0440\u0430\u0441\u0445\u043E\u0434\u043E\u0432 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D. \u041F\u043B\u0430\u0442\u043D\u044B\u0439 \u0441\u0431\u043E\u0440 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D.");
  const categories = Array.isArray(body.categories) && body.categories.length ? DEFAULT_CATEGORIES.concat(["\u0410\u0432\u0442\u043E", "\u0424\u0438\u043D\u0430\u043D\u0441\u044B", "\u0423\u0441\u043B\u0443\u0433\u0438", "\u0413\u043E\u0441\u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F"]).filter((k) => body.categories.includes(k)) : DEFAULT_CATEGORIES;
  if (!categories.length) return fail(400, "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044E");
  if (!await rateLimit(env, req, "pro:" + status.user_id, 14, 3600)) return fail(429, "\u041B\u0438\u043C\u0438\u0442 \u0433\u043B\u0443\u0431\u043E\u043A\u0438\u0445 \u043F\u0440\u043E\u0432\u0435\u0440\u043E\u043A \u0438\u0441\u0447\u0435\u0440\u043F\u0430\u043D");
  const selection = JSON.stringify([area, categories, body.enrich_data === true]);
  const test = body.test === true;
  if (test && (req.headers.get("origin") !== new URL(req.url).origin || !await canTestReports(env, req, status.user_id)))
    return fail(403, "\u0422\u0435\u0441\u0442\u043E\u0432\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0434\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.");
  const ticket = test ? await claimTest(env, status.user_id, selection) : await claim(env, body.code || "", status.user_id, selection);
  if (test && !ticket) return fail(409, "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u0432\u044B\u0434\u0430\u0447\u0438 \u0438 \u0441\u0443\u0442\u043E\u0447\u043D\u044B\u0439 \u043B\u0438\u043C\u0438\u0442 \u0432 \u0430\u0434\u043C\u0438\u043D\u043A\u0435. \u0412\u043E\u0437\u043C\u043E\u0436\u043D\u043E, \u0440\u0430\u0437\u0431\u043E\u0440 \u0443\u0436\u0435 \u0437\u0430\u043F\u0443\u0449\u0435\u043D.");
  if (!ticket) return fail(409, "\u041A\u043E\u0434 \u043D\u0435\u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0442\u0435\u043B\u0435\u043D, \u0443\u0436\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D \u0438\u043B\u0438 \u0434\u043E\u0441\u0442\u0438\u0433\u043D\u0443\u0442 \u043B\u0438\u043C\u0438\u0442. \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0439 \u0437\u0430\u043F\u0443\u0441\u043A \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D.");
  if (ticket.replay) return handleScrapeStatus(env, req, ticket.run);
  try {
    const res = await fetchApifyPlaces(env, bbox, categories, { reviews: body.enrich_data === true });
    const places = res.places.filter((p) => pointInShape(area, p.lat, p.lon));
    const data = toOrganizations(places).map((item, i) => {
      const kind = venueKind(places[i]);
      return { ...item, types: kind ? [kind, ...item.types] : item.types, reviewStats: res.reviewStats[places[i].id] };
    });
    const summary = reviewReport(data);
    const review_count = data.reduce((n, p) => n + (p.reviewStats?.count || 0), 0);
    if (!places.length) throw Error("Empty dataset");
    const runId = ticket.run;
    const ai = await deepReport(env, AI_SYSTEM_RULES + "\n\u0421\u043E\u0441\u0442\u0430\u0432\u044C \u043A\u043E\u0440\u043E\u0442\u043A\u0443\u044E \u043F\u0430\u043C\u044F\u0442\u043A\u0443 \u0430\u0440\u0435\u043D\u0434\u0430\u0442\u043E\u0440\u0443: \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0435 \u0443\u0441\u043B\u0443\u0433\u0438, \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u044F \u0432\u044B\u0431\u043E\u0440\u043A\u0438 \u0438 \u0442\u0440\u0438 \u043A\u043E\u043D\u043A\u0440\u0435\u0442\u043D\u044B\u0445 \u0432\u043E\u043F\u0440\u043E\u0441\u0430 \u043F\u0440\u0438 \u043E\u0441\u043C\u043E\u0442\u0440\u0435. \u041D\u0435 \u043F\u0440\u0438\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u0444\u0430\u043A\u0442\u044B. \u0423\u043F\u043E\u043C\u0438\u043D\u0430\u043D\u0438\u044F \u043D\u0435 \u0434\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u044E\u0442 \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u0443. \u041D\u0435 \u043D\u0430\u0437\u044B\u0432\u0430\u0439 \u043B\u044E\u0434\u0435\u0439.\n" + summary + "\n\u041A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u043E \u043C\u0435\u0441\u0442 \u043F\u043E \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F\u043C: " + JSON.stringify(categoriesForPlaces(places)));
    const report = summary + await nearbyReport(env, bbox) + (ai.text || "## \u0427\u0442\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0434 \u0430\u0440\u0435\u043D\u0434\u043E\u0439\n\u041F\u0440\u043E\u0439\u0434\u0438\u0442\u0435 \u0434\u043E \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438 \u0438 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u0430. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0448\u0443\u043C \u0432\u0435\u0447\u0435\u0440\u043E\u043C \u0438 \u0443\u0442\u043E\u0447\u043D\u0438\u0442\u0435 \u0440\u0430\u0441\u043F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u043E\u043A\u043E\u043D.\n") + "\n\n## \u041C\u0435\u0441\u0442\u0430 \u0432 \u0432\u044B\u0431\u043E\u0440\u043A\u0435 Google Maps\n" + toOrgText(places.slice(0, 30));
    const payload = {
      report,
      plan: ticket.plan,
      capacity: ticket.capacity,
      run_id: runId,
      status: "SUCCEEDED",
      from_cache: res.cached,
      data,
      summary,
      review_count,
      source: "apify",
      freshness: buildFreshness({ asOf: res.asOf, source: "apify", cached: res.cached, ttlMin: 15, changes: 0 })
    };
    await env.PORTRAIT_KV.put("run:" + status.user_id + ":" + runId, JSON.stringify(payload), { expirationTtl: 3600 });
    await env.LEDGER.prepare("UPDATE orders SET status='done',cached=?,places=?,reviews=?,actor_usd=?,ai=?,tokens_in=?,tokens_out=? WHERE digest=?").bind(+res.cached, places.length, review_count, res.cached ? 0 : res.usageTotalUsd ?? null, ai.model, ai.input, ai.output, ticket.key).run();
    await saveSample(env, area, places, res.asOf).catch(() => console.warn("Optional venue cache unavailable"));
    return json(payload);
  } catch {
    await env.LEDGER.prepare("UPDATE orders SET status='failed' WHERE digest=? AND status='running'").bind(ticket.key).run();
    return fail(502, "\u0421\u0431\u043E\u0440 \u043F\u0440\u0435\u0440\u0432\u0430\u043D. \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u043E\u0435 \u0441\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043E. \u041E\u0431\u0440\u0430\u0442\u0438\u0442\u0435\u0441\u044C \u0432 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u043A\u0443 \u0441 \u043D\u043E\u043C\u0435\u0440\u043E\u043C \u0437\u0430\u043A\u0430\u0437\u0430.");
  }
}
async function handleScrapeStatus(env, req, runId) {
  const status = await planStatus(env, req);
  if (!env.SUPABASE_SERVICE_KEY || !status.user_id) return fail(403, "PRO");
  const raw = await env.PORTRAIT_KV.get("run:" + status.user_id + ":" + runId);
  if (!raw) return json({ status: "FAILED", detail: "\u0421\u0440\u043E\u043A \u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u043E\u0442\u0447\u0451\u0442\u0430 \u0438\u0441\u0442\u0451\u043A \u0438\u043B\u0438 \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u0435\u0449\u0451 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D." }, { status: 404 });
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
  if (env.DEEPSEEK_API_KEY) {
    if (typeof body.run_id === "string" && /^[a-f0-9-]{36}$/.test(body.run_id)) {
      const account = await planStatus(env, req);
      const answer3 = await followUp(env, body.run_id, account.user_id, question) || "\u0412\u043E\u043F\u0440\u043E\u0441 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0432\u0445\u043E\u0434, \u0441\u0440\u043E\u043A \u043E\u0442\u0447\u0451\u0442\u0430 \u0438 \u043B\u0438\u043C\u0438\u0442 \u0432 \u0434\u0432\u0430 \u0432\u043E\u043F\u0440\u043E\u0441\u0430.";
      return json({ answer: answer3, response: answer3 });
    }
    const answer2 = "\u0412\u043E\u043F\u0440\u043E\u0441\u044B DeepSeek \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0432 \u0442\u0435\u0447\u0435\u043D\u0438\u0435 \u0447\u0430\u0441\u0430 \u043F\u043E\u0441\u043B\u0435 \u043F\u043E\u043B\u0443\u0447\u0435\u043D\u0438\u044F \u043F\u043B\u0430\u0442\u043D\u043E\u0433\u043E \u043E\u0442\u0447\u0451\u0442\u0430. \u0412 \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E\u043C \u043E\u0431\u0437\u043E\u0440\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0440\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u044F \u0438 \u0438\u043D\u0444\u0440\u0430\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0430.";
    return json({ answer: answer2, response: answer2 });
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
  const { text, ok } = env.PUBLIC_AI === "true" ? await askAI(env, prompt, { maxTokens: 700 }) : { text: "", ok: false };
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
  const scraped = Array.isArray(body.scraped_data) ? body.scraped_data.filter(Boolean).slice(0, 500) : [];
  const reviews = reviewReport(scraped);
  const bbox = parseBbox(body.bbox);
  const nearby = bbox ? nearbyReport(env, bbox) : Promise.resolve("");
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
\u041D\u0435 \u0432\u044B\u0434\u0443\u043C\u044B\u0432\u0430\u0439 \u043E\u0442\u0437\u044B\u0432\u044B, \u0438\u043C\u0435\u043D\u0430 \u043B\u044E\u0434\u0435\u0439 \u0438 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F \u0440\u0430\u0439\u043E\u043D\u043E\u0432. \u041D\u0430\u043F\u0438\u0448\u0438 \u041A\u0420\u0410\u0422\u041A\u041E (3-4 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u043D\u0430 \u0440\u0430\u0437\u0434\u0435\u043B):
## \u0425\u0430\u0440\u0430\u043A\u0442\u0435\u0440 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u0430
## \u0427\u0442\u043E \u0435\u0441\u0442\u044C \u0440\u044F\u0434\u043E\u043C
## \u0427\u0442\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0434 \u0430\u0440\u0435\u043D\u0434\u043E\u0439
\u041F\u0440\u043E\u043F\u0443\u0441\u043A\u0430\u0439 \u0440\u0430\u0437\u0434\u0435\u043B\u044B \u0431\u0435\u0437 \u0444\u0430\u043A\u0442\u043E\u0432. \u041D\u0435 \u0434\u0435\u043B\u0430\u0439 \u0432\u044B\u0432\u043E\u0434\u043E\u0432 \u043F\u043E \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u043C \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0430\u043C.
`;
  const { text, ok } = env.DEEPSEEK_API_KEY || env.PUBLIC_AI !== "true" ? { text: "", ok: false } : await askAI(env, prompt, { maxTokens: 1400 });
  const context = reviews + await nearby;
  if (ok) return json({ report: context + text, model: "workers-ai" });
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
  return json({ report: context + fallback, model: "template", note: "AI \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u2014 \u043E\u0442\u0447\u0451\u0442 \u0441\u043E\u0431\u0440\u0430\u043D \u043F\u043E \u0434\u0430\u043D\u043D\u044B\u043C \u0430\u043D\u0430\u043B\u0438\u0437\u0430" });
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
    let schema = false;
    if (env.LEDGER) {
      try {
        schema = !!await env.LEDGER.prepare(
          "SELECT 1 AS ok FROM limits_config WHERE id=1 AND (SELECT questions FROM orders LIMIT 0) IS NULL AND (SELECT previews FROM traffic LIMIT 0) IS NULL"
        ).first();
      } catch {
      }
    }
    const checks = {
      d1: Boolean(env.LEDGER),
      d1_schema: schema,
      deepseek: Boolean(env.DEEPSEEK_API_KEY),
      assets: Boolean(env.ASSETS),
      kv: Boolean(env.PORTRAIT_KV),
      apify: apifyConfigured(env),
      supabase_service_key: Boolean(env.SUPABASE_SERVICE_KEY),
      ai: Boolean(env.AI)
    };
    const problems = [];
    if (!checks.d1) problems.push("\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u0435 \u0431\u0430\u0437\u0443 D1 \u043F\u043E\u0434 \u0438\u043C\u0435\u043D\u0435\u043C LEDGER");
    else if (!schema) problems.push("\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E\u0441\u0442\u044C D1 \u0438 \u043E\u0431\u0435 \u043C\u0438\u0433\u0440\u0430\u0446\u0438\u0438 LEDGER");
    if (!checks.deepseek) problems.push("DEEPSEEK_API_KEY \u043D\u0435 \u0437\u0430\u0434\u0430\u043D");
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
      apify_actor: env.APIFY_ACTOR_ID || "nwua9Gu5YrADL7ZDj",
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
  if (path === "/api/area/shape") {
    const shape = parseArea({
      bbox: url.searchParams.get("bbox"),
      circle: url.searchParams.get("circle"),
      shape: url.searchParams.get("shape")
    });
    if (!shape) return fail(400, "\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0435 \u0440\u0430\u0437\u043E\u0431\u0440\u0430\u043D\u0430: \u043D\u0443\u0436\u0435\u043D bbox \u0438\u043B\u0438 circle=lat,lon,radius");
    const bbox = shapeBBox(shape);
    const verdict = await verifyArea(
      env,
      bbox,
      null,
      shape.kind === "circle" ? { circle: { lat: shape.lat, lon: shape.lon, radius: shape.radius } } : {}
    );
    const areaKm2 = Math.round(shapeAreaKm2(shape, bboxAreaKm2) * 1e3) / 1e3;
    return json({
      shape: shape.kind,
      bbox: bboxToString(bbox),
      circle: shape.kind === "circle" ? { lat: shape.lat, lon: shape.lon, radius: shape.radius } : null,
      area_km2: areaKm2,
      diameter_km: shape.kind === "circle" ? Math.round(shape.radius * 2 / 100) / 10 : null,
      place: verdict.place_name,
      land: verdict.land,
      ok: verdict.ok,
      kind: verdict.kind,
      message: verdict.message,
      snapshot: !!await readSnapshot(env, snapshotKey(bbox), bbox)
    });
  }
  if (path === "/api/districts") {
    const shape = parseArea({
      bbox: url.searchParams.get("bbox"),
      circle: url.searchParams.get("circle"),
      shape: url.searchParams.get("shape")
    });
    if (!shape) return fail(400, "\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0435 \u0440\u0430\u0437\u043E\u0431\u0440\u0430\u043D\u0430: \u043D\u0443\u0436\u0435\u043D bbox=south,west,north,east \u0438\u043B\u0438 circle=lat,lon,radius");
    try {
      const report = await buildDistrictReport(env, shape);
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
  if (path === "/api/analyze" && method === "POST") {
    const response = await handleAnalyze(env, req, url);
    if (response.ok) await metric(env, "previews");
    return response;
  }
  if (path === "/api/scrape/start" && method === "POST") {
    const response = await handleScrapeStart(env, req);
    if (response.status >= 400 && response.status < 500) await metric(env, "blocked");
    return response;
  }
  if (path.startsWith("/api/scrape/status/")) return handleScrapeStatus(env, req, path.split("/").pop() || "");
  if (path === "/api/chat" && method === "POST") return handleChat(env, req);
  if (path === "/api/report" && method === "POST") {
    const response = await handleReport(env, req);
    if (response.ok) await metric(env, "reports");
    return response;
  }
  if (path === "/api/buyer" && method === "POST") return buyerReference(env, (await planStatus(env, req)).user_id);
  if (path === "/api/auth/status") return handleStatus(env, req);
  if (path === "/api/auth/session" && method === "POST") return handleSession(env, req);
  if (path === "/api/auth/trial" && method === "POST") return handleTrial(env, req);
  if (path === "/api/auth/config") return signinConfig(env, url.origin);
  if (path === "/api/auth/me") return signinMe(env, req);
  if (path === "/api/auth/logout") {
    return new Response(null, {
      status: 204,
      headers: { "set-cookie": clearSessionCookie(), "cache-control": "no-store" }
    });
  }
  if (path === "/api/auth/mailru/start") return startOAuth(env, "mailru", url.origin);
  if (path === "/api/auth/mailru/callback") return oauthCallback(env, "mailru", url);
  if (path === "/api/auth/telegram/callback") return telegramCallback(env, url, req);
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

// worker/index.ts
init_http();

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
    detail: apifyOk ? `\u041A\u043B\u044E\u0447 \u0437\u0430\u0434\u0430\u043D, \u0430\u043A\u0442\u043E\u0440 ${esc(env.APIFY_ACTOR_ID || "nwua9Gu5YrADL7ZDj")}.` : "\u041A\u043B\u044E\u0447 \u043D\u0435 \u0437\u0430\u0434\u0430\u043D: \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u043E\u0432, \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u043E\u0432 \xAB\u0437\u0430\u043A\u0440\u044B\u0442\u043E \u043D\u0430\u0432\u0441\u0435\u0433\u0434\u0430\xBB \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u2014 \u043E\u0441\u0442\u0430\u043D\u0435\u0442\u0441\u044F OpenStreetMap.",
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
    if (path === "/api/admin") {
      try {
        const response = await admin(request, env);
        response.headers.set("cache-control", "no-store");
        return response;
      } catch {
        return new Response('{"error":"\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 D1 \u0438 \u043C\u0438\u0433\u0440\u0430\u0446\u0438\u0438"}', { status: 503 });
      }
    }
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
  "admin.html": {
    "body": `<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Atlas \xB7 \u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435</title>
<link rel="icon" type="image/svg+xml" sizes="any" href="/atlas.svg">
<style>
*{box-sizing:border-box}body{max-width:1220px;margin:auto;padding:3vw;background:#232220;color:#f5eee4;font:15px/1.5 system-ui;font-variant-numeric:tabular-nums}header,.row,label{display:flex;align-items:center;justify-content:space-between;gap:12px}header,.row{flex-wrap:wrap}header{color:#ee996d;font:24px Georgia}small,p{color:#c6beb2;font-size:14px}h1,h2{font:normal 30px Georgia;margin:20px 0}h1{font-size:clamp(29px,4vw,47px)}section{padding:20px;margin-bottom:16px;background:#2c2a27;border:1px solid #49443f;overflow:auto}button,input,select{font:inherit;background:#211f1d;color:inherit;padding:9px;border:1px solid #655b51;max-width:100%}button{background:#ee996d;color:#221c18;cursor:pointer}button:disabled{opacity:.5}button.secondary{color:#ede2d7;background:transparent}label{margin:10px 0}input[type=number]{width:100px}input[type=checkbox]{accent-color:#ed9469;width:18px;height:18px}#cards,.split{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.split{grid-template-columns:1fr 1fr}#cards b,output{font:30px Georgia;color:#ffb08a;display:block;margin:6px 0}table{width:100%;text-align:right;border-collapse:collapse;font-size:14px}th,td{padding:9px 10px;white-space:nowrap;border-bottom:1px solid #46423c}th{font-weight:500;color:#c7baac}td:first-child,th:first-child{text-align:left}#notice{color:#ffa87a}#login{max-width:460px;margin:12vh auto}#login input,#order input[type=text]{width:100%;margin-bottom:14px}#code{font:16px monospace;overflow-wrap:anywhere;user-select:all}form{margin:0}#budget{display:flex;height:10px;margin:14px 0}#budget i{min-width:0}#budget i:last-child{background:#a6c89e}#margin{color:#b9dfa8}#notice:empty{display:none}
@media(max-width:800px){#cards{grid-template-columns:repeat(2,1fr)}.split{display:block}section{padding:13px}#cards{gap:7px}#cards b{font-size:24px}}
</style>
<header>ATLAS <small>\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \xB7 USD \xB7 UTC</small></header>
<p id="notice" role="alert"></p>
<section id="login"><h2>\u0412\u0445\u043E\u0434 \u0432 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435</h2><form id="auth"><input type="password" id="key" autocomplete="off" placeholder="\u041A\u043B\u044E\u0447 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430" aria-label="\u041A\u043B\u044E\u0447 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430" required><button>\u0412\u043E\u0439\u0442\u0438</button></form></section>
<main hidden id="panel">
<div class="row"><h1>\u041E\u0431\u0437\u043E\u0440 \u0437\u0430 30 \u0434\u043D\u0435\u0439</h1><div><button id="refresh" class="secondary">\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C</button> <button id="logout" class="secondary">\u0412\u044B\u0439\u0442\u0438</button></div></div>
<div id="cards"></div>
<p id="detail"></p>
<div class="split">
<section><h2>\u042D\u043A\u043E\u043D\u043E\u043C\u0438\u043A\u0430 \u043F\u0430\u043A\u0435\u0442\u0430</h2>
<form id="settings">
<label>\u0420\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u044C \u0432\u044B\u0434\u0430\u0447\u0443 \u0438 \u0437\u0430\u043F\u0443\u0441\u043A <input type="checkbox" id="enabled"></label>
<label>\u041F\u0440\u043E\u0432\u0435\u0440\u043E\u043A \u0432 \u0441\u0443\u0442\u043A\u0438 <input id="daily" type="number" min="1" max="100" required></label>
<label>\u041A\u043E\u043C\u0438\u0441\u0441\u0438\u044F \u0437\u0430 \u043E\u043F\u043B\u0430\u0442\u0443, $ <input id="fee" type="number" step=".01" min="0" required></label>
<label>\u041F\u0440\u043E\u0447\u0438\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B \u043D\u0430 \u043E\u0434\u0438\u043D \u0430\u043D\u0430\u043B\u0438\u0437, $ <input id="other" type="number" step=".01" min="0" required></label>
<p>\u041A\u043E\u043C\u0438\u0441\u0441\u0438\u044F \u0443\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u043E\u0434\u0438\u043D \u0440\u0430\u0437 \u0437\u0430 \u043F\u0430\u043A\u0435\u0442. \u041D\u0430 \u043A\u0430\u0436\u0434\u044B\u0439 \u0430\u043D\u0430\u043B\u0438\u0437 \u0440\u0435\u0437\u0435\u0440\u0432 \u043D\u0430 Apify $1 \u0438 DeepSeek $0,05. \u0412 \u043F\u0440\u043E\u0447\u0438\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u0435 \u043F\u0440\u0438\u0432\u043B\u0435\u0447\u0435\u043D\u0438\u0435, \u043D\u0430\u043B\u043E\u0433\u0438, \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438, \u0445\u043E\u0441\u0442\u0438\u043D\u0433 \u0438 \u0432\u043E\u0437\u0432\u0440\u0430\u0442\u044B.</p>
<div id="budget"></div><output id="margin"></output><p id="limit"></p>
<button id="save">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043B\u0438\u043C\u0438\u0442\u044B</button>
</form></section>
<section><h2>\u0412\u044B\u0434\u0430\u0442\u044C \u043F\u0430\u043A\u0435\u0442</h2>
<p id="health"></p>
<p>\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F \u0438\u0437 \u0440\u0430\u0437\u0434\u0435\u043B\u0430 \xAB\u0422\u0430\u0440\u0438\u0444\u044B\xBB, \u0437\u0430\u0442\u0435\u043C \u0441\u0432\u0435\u0440\u044F\u0439\u0442\u0435 \u043F\u043B\u0430\u0442\u0451\u0436. \u041E\u0434\u0438\u043D \u0443\u043D\u0438\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u043D\u043E\u043C\u0435\u0440 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 \u0434\u0430\u0451\u0442 \u043E\u0434\u0438\u043D \u043A\u043E\u0434. \u041A\u043E\u0434 \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u043E\u0434\u0438\u043D \u0440\u0430\u0437 \u0438 \u043F\u0440\u0438\u0432\u044F\u0437\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u043A \u0443\u043A\u0430\u0437\u0430\u043D\u043D\u043E\u043C\u0443 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0443. \u0421\u0443\u0444\u0444\u0438\u043A\u0441 \u043F\u043E\u0441\u043B\u0435 \u0434\u0432\u043E\u0435\u0442\u043E\u0447\u0438\u044F \u043E\u0431\u043E\u0437\u043D\u0430\u0447\u0430\u0435\u0442 \u043D\u043E\u043C\u0435\u0440 \u0430\u043D\u0430\u043B\u0438\u0437\u0430 \u0432 \u043F\u0430\u043A\u0435\u0442\u0435. \u041F\u0435\u0440\u0435\u0434\u0430\u0439\u0442\u0435 \u0435\u0433\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044E.</p>
<form id="order">
<input id="buyer" type="text" autocomplete="off" placeholder="\u041D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F" aria-label="\u041D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F" required pattern="[a-f0-9]{20}">
<button type="button" class="secondary" id="verify">\u041F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F</button>
<p id="verified" role="status"></p>
<input id="ref" type="text" autocomplete="off" placeholder="\u041D\u043E\u043C\u0435\u0440 \u043F\u043B\u0430\u0442\u0451\u0436\u043D\u043E\u0439 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438" aria-label="\u041D\u043E\u043C\u0435\u0440 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438" required pattern="[A-Za-z0-9._\\-]{3,80}">
<label>\u0422\u0430\u0440\u0438\u0444 <select id="plan"></select></label>
<p id="payment"></p>
<label>\u0421\u0443\u043C\u043C\u0430 \u0438 \u043A\u0443\u0440\u0441 \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u044B <input id="paid" type="checkbox" required></label>
<button id="issue">\u0412\u044B\u0434\u0430\u0442\u044C \u043A\u043E\u0434</button>
</form>
<output id="code"></output>
<p>\u041F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0439 \u0432\u0432\u043E\u0434 \u043A\u043E\u0434\u0430 \u0434\u043B\u044F \u0442\u043E\u0433\u043E \u0436\u0435 \u043C\u0435\u0441\u0442\u0430 \u0438 \u043D\u0430\u0431\u043E\u0440\u0430 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439 \u0432\u043E\u0437\u0432\u0440\u0430\u0449\u0430\u0435\u0442 \u0433\u043E\u0442\u043E\u0432\u044B\u0439 \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u0432 \u0442\u0435\u0447\u0435\u043D\u0438\u0435 \u0447\u0430\u0441\u0430. \u041F\u043E\u0441\u043B\u0435 \u0441\u0431\u043E\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B \u0432 Apify \u0432\u0440\u0443\u0447\u043D\u0443\u044E.</p>
</section>
</div>
<section><h2>\u0410\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C \u043F\u043E \u0434\u043D\u044F\u043C</h2><div id="days"></div>
<p>\u0414\u043D\u0438 \u0431\u0435\u0437 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438 \u043F\u0440\u043E\u043F\u0443\u0449\u0435\u043D\u044B. \u041F\u0440\u043E\u0434\u0430\u0436\u0430 \u0443\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u043F\u0440\u0438 \u0432\u044B\u0434\u0430\u0447\u0435 \u043A\u043E\u0434\u0430. \u0417\u0430\u043F\u0443\u0441\u043A\u0438 \u0432\u043A\u043B\u044E\u0447\u0430\u044E\u0442 \u043E\u0448\u0438\u0431\u043A\u0438 \u0438 \u043F\u043E\u043F\u0430\u0434\u0430\u043D\u0438\u044F \u0432 \u043A\u0435\u0448. \u0421\u0443\u043C\u043C\u0430 Apify \u0432\u043A\u043B\u044E\u0447\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B \u043F\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u044B\u043C \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u043C.</p></section>
<section><h2>\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 25 \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432</h2><div id="recent"></div></section>
</main>
<script>
const el=id=>document.getElementById(id)
let secret='',stats
const usd=c=>'$'+(c/100).toFixed(2)
async function request(data){
 const res=await fetch('/api/admin',{method:data?'POST':'GET',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,cache:'no-store',redirect:'error'})
 const value=await res.json()
 if(!res.ok) throw Error(value.error||'\u041E\u0448\u0438\u0431\u043A\u0430 \u0434\u043E\u0441\u0442\u0443\u043F\u0430')
 return value
}
function table(id,head,rows){
 const t=document.createElement('table')
 for(const [i,row] of [head,...rows].entries()){
  const tr=t.insertRow()
  for(const value of row){
   const cell=document.createElement(i?'td':'th')
   cell.textContent=value??0
   tr.append(cell)
  }
 }
 el(id).replaceChildren(t)
}
const cents=id=>Math.round(Number(el(id).value)*100)
function calculate(){
 const plan=stats.plans[el('plan').selectedIndex]
 const parts=[stats.actor*plan.count,stats.ai*plan.count,cents('fee'),cents('other')*plan.count]
 el('payment').textContent='\u0420\u0430\u0441\u0447\u0451\u0442\u043D\u044B\u0439 \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u043F\u0440\u0438 \u043F\u043E\u043B\u0443\u0447\u0435\u043D\u0438\u0438 \u043E\u043F\u043B\u0430\u0442\u044B \u2014 '+usd(stats.fx)+' \u0437\u0430 \u20AC1. \u041F\u0440\u0438 \u043C\u0435\u043D\u044C\u0448\u0435\u043C \u043A\u0443\u0440\u0441\u0435 \u043D\u0435 \u0432\u044B\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u043F\u0430\u043A\u0435\u0442.'
 const left=plan.price-parts.reduce((a,b)=>a+b,0)
 el('margin').textContent=usd(left)+' \xB7 '+(100*left/plan.price).toFixed(1)+'% \u043E\u0441\u0442\u0430\u0442\u043A\u0430'
 el('margin').style.color=left<plan.target?'#ff9b88':''
 el('save').disabled=cents('fee')+cents('other')>stats.maxCosts
 el('limit').textContent='\u041C\u0438\u043D\u0438\u043C\u0443\u043C '+usd(plan.target)+'. \u0414\u043D\u0435\u0432\u043D\u043E\u0439 \u0440\u0435\u0437\u0435\u0440\u0432 API \u0434\u043E '+usd(el('daily').value*(stats.actor+stats.ai))+'.'
 el('budget').replaceChildren(...parts.concat(left).map((v,i)=>{
  const bar=document.createElement('i');bar.style.flex=Math.max(0,v);bar.style.backgroundColor=['#ce865e','#e9c398','#a58c77','#716258','#a6c89e'][i];return bar
 }))
}
async function refresh(){
 stats=await request()
 const {config:c,days,recent}=stats
 const sum=k=>days.reduce((a,d)=>a+Number(d[k]||0),0)
 el('plan').replaceChildren(...stats.plans.map(p=>new Option(p.name+' \xB7 \u20AC'+(p.eur/100).toFixed(2)+' \xB7 '+p.count,p.name)))
 const reserve=sum('credits')*(stats.actor+stats.ai)
 const residual=sum('revenue')-sum('expenses')-reserve
 el('cards').replaceChildren()
 for(const [name,value] of [['\u041E\u0431\u0437\u043E\u0440\u044B',sum('previews')],['\u041F\u0440\u043E\u0434\u0430\u0436\u0438 \u043F\u043E \u0440\u0430\u0441\u0447\u0451\u0442\u043D\u043E\u043C\u0443 \u043A\u0443\u0440\u0441\u0443',usd(sum('revenue'))],['\u0413\u043E\u0442\u043E\u0432\u044B\u0435 \u043E\u0442\u0447\u0451\u0442\u044B',sum('done')],['\u041F\u043B\u0430\u043D\u043E\u0432\u044B\u0439 \u043E\u0441\u0442\u0430\u0442\u043E\u043A',usd(residual)]]){
   const section=document.createElement('section')
   section.append(name,Object.assign(document.createElement('b'),{textContent:value}));el('cards').append(section)
 }
 el('detail').textContent='\u0412\u044B\u0434\u0430\u043D\u043E \u043A\u043E\u0434\u043E\u0432 \u2014 '+sum('sales')+'. \u0422\u0435\u0441\u0442\u043E\u0432\u044B\u0445 \u0437\u0430\u043F\u0443\u0441\u043A\u043E\u0432 \u2014 '+sum('tests')+'. \u0420\u0435\u0437\u0435\u0440\u0432 API \u0441 \u0442\u0435\u0441\u0442\u0430\u043C\u0438 \u2014 '+usd(reserve)+'. \u0420\u0430\u0441\u0447\u0451\u0442 \u0434\u043E \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u0438\u0440\u043E\u0432\u043A\u0438 \u043F\u043E \u0441\u0447\u0435\u0442\u0430\u043C. DeepSeek \xB7 \u0432\u0445\u043E\u0434 / \u0432\u044B\u0445\u043E\u0434, \u0442\u043E\u043A\u0435\u043D\u044B \u2014 '+sum('tin')+' / '+sum('tout')+'. \u0421\u0435\u0433\u043E\u0434\u043D\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E '+(days[0].attempts||0)+' \u0438\u0437 '+c.daily+'.'
 el('health').textContent=(c.enabled?'\u0412\u044B\u0434\u0430\u0447\u0430 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u0430':'\u0412\u044B\u0434\u0430\u0447\u0430 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0430')+' \xB7 '+(stats.ready?'\u041A\u043B\u044E\u0447\u0438 \u0441\u0431\u043E\u0440\u0430 \u0437\u0430\u0434\u0430\u043D\u044B':'\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u0438')+' \xB7 '+(stats.deepseek?'\u041A\u043B\u044E\u0447 DeepSeek \u0437\u0430\u0434\u0430\u043D':'\u0428\u0430\u0431\u043B\u043E\u043D \u0431\u0435\u0437 DeepSeek')
 el('issue').disabled=!c.enabled||!stats.ready
 el('daily').value=c.daily;el('enabled').checked=!!c.enabled
 for(const k of ['fee','other']) el(k).value=(c[k]/100).toFixed(2)
 calculate()
 table('days',['\u0414\u0430\u0442\u0430','\u041E\u0431\u0437\u043E\u0440\u044B','\u041E\u0442\u0447\u0451\u0442\u044B \u0431\u0435\u0437 \u043A\u043E\u0434\u0430','\u041A\u043E\u0434\u044B','\u0417\u0430\u043F\u0443\u0441\u043A\u0438','\u0413\u043E\u0442\u043E\u0432\u043E','\u0421\u0431\u043E\u0438','\u0411\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438','\u041A\u0435\u0448','\u041C\u0435\u0441\u0442\u0430','\u041E\u0442\u0437\u044B\u0432\u044B','DeepSeek','\u0412\u043E\u043F\u0440\u043E\u0441\u044B','Apify $','\u0418\u0437\u0432\u0435\u0441\u0442\u043D\u043E \u0441\u0443\u043C\u043C'],
 days.map(d=>[d.day,d.previews,d.reports,d.sales,d.attempts,d.done,d.failed,d.blocked,d.hits,d.places,d.reviews,d.ai,d.questions,(d.actual||0).toFixed(4),d.known]))
 const labels={ready:'\u0412\u044B\u0434\u0430\u043D',running:'\u041D\u0430\u0447\u0430\u0442',failed:'\u0421\u0431\u043E\u0439',done:'\u0413\u043E\u0442\u043E\u0432'}
 table('recent',['\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F','\u0412\u044B\u0434\u0430\u043D','\u0417\u0430\u043F\u0443\u0441\u043A','\u0421\u0442\u0430\u0442\u0443\u0441','\u041C\u0435\u0441\u0442\u0430','\u041E\u0442\u0437\u044B\u0432\u044B','Apify $','\u0422\u0435\u043A\u0441\u0442'],recent.map(r=>[r.ref,r.issued,r.started||'\u2014',labels[r.status],r.places,r.reviews,r.cached?'\u041A\u0435\u0448':r.actor_usd??'\u2014',r.ai||'\u2014']))
 el('login').hidden=true;el('panel').hidden=false
}
function bind(id,event,fn){
 el(id).addEventListener(event,async e=>{
   e.preventDefault();el('notice').textContent=''
   const btn=e.submitter||e.target
   btn.disabled=true
   try{await fn()}catch(err){el('notice').textContent=err.message;window.scrollTo(0,0)}
   finally{btn.disabled=false;if(stats){calculate();el('issue').disabled=!stats.config.enabled||!stats.ready}}
 })
}
bind('auth','submit',async()=>{secret=el('key').value;el('key').value='';await refresh()})
bind('refresh','click',refresh)
el('logout').onclick=()=>location.reload()
el('settings').oninput=calculate
el('plan').onchange=()=>{el('paid').checked=false;calculate()}
bind('settings','submit',async()=>{
 await request({action:'config',enabled:+el('enabled').checked,daily:+el('daily').value,fee:cents('fee'),other:cents('other')})
 await refresh();el('notice').textContent='\u041B\u0438\u043C\u0438\u0442\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B'
})
el('buyer').oninput=()=>{el('verified').textContent='';el('paid').checked=false}
bind('verify','click',async()=>{
 const buyer=el('buyer').value.trim()
 el('verified').textContent=''
 await request({action:'verify',buyer})
 if(el('buyer').value.trim()===buyer) el('verified').textContent='\u0410\u043A\u043A\u0430\u0443\u043D\u0442 \u043D\u0430\u0439\u0434\u0435\u043D. \u041D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F '+buyer
})
bind('order','submit',async()=>{
 const issued=await request({action:'issue',buyer:el('buyer').value.trim(),plan:el('plan').value,ref:el('ref').value.trim(),confirmed:el('paid').checked})
 el('code').textContent=issued.code;el('order').reset();el('verified').textContent='';await refresh()
})
<\/script></html>
`,
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "atlas.svg": {
    "body": '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">\n  <title>Atlas</title>\n  <rect width="96" height="96" rx="20" fill="#262320"/>\n  <path fill="#f3a176" fill-rule="evenodd" d="M12 79 40 14h16l28 65H67l-5-13H34l-5 13zm27-27h18L48 29z"/>\n  <circle cx="48" cy="74" r="6" fill="#fff5df"/>\n</svg>\n',
    "type": "image/svg+xml",
    "encoding": "utf8"
  },
  "css/style.css": {
    "body": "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",
    "type": "text/css; charset=utf-8",
    "encoding": "base64",
    "inflated": true
  },
  "css/theme-print.css": {
    "body": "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",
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
    <title>Atlas \xB7 \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0440\u0430\u0439\u043E\u043D \u043F\u0435\u0440\u0435\u0434 \u0430\u0440\u0435\u043D\u0434\u043E\u0439</title>
    <meta name="description" content="\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u043E\u043C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435, \u0443\u0437\u043D\u0430\u0439\u0442\u0435, \u0433\u0434\u0435 \u0431\u043B\u0438\u0436\u0430\u0439\u0448\u0438\u0435 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u044B, \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438 \u0438 \u043F\u0430\u0440\u043A\u0438, \u0438 \u0441\u0440\u0430\u0432\u043D\u0438\u0442\u0435 \u0434\u043E \u0442\u0440\u0451\u0445 \u0430\u0434\u0440\u0435\u0441\u043E\u0432 \u043F\u043E \u0440\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u044E \u0434\u043E \u0440\u0430\u0431\u043E\u0442\u044B.">
    <link rel="icon" type="image/svg+xml" sizes="any" href="/atlas.svg">
    <link rel="stylesheet" href="/css/style.css?v=41">
    <link rel="stylesheet" href="/css/theme-print.css?v=41">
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

            </div>

            <nav class="header-nav" aria-label="\u0420\u0430\u0437\u0434\u0435\u043B\u044B">
                <!-- \u0422\u043E\u043B\u044C\u043A\u043E \u0442\u043E, \u0447\u0442\u043E \u0440\u0435\u0430\u043B\u044C\u043D\u043E \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442: \u0440\u0430\u0437\u0434\u0435\u043B\u044B \u043F\u043E\u0434\u043F\u0438\u0441\u0430\u043D\u044B \u0442\u0435\u043A\u0441\u0442\u043E\u043C,
                     \u0438\u043A\u043E\u043D\u043A\u0430 \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0443\u0437\u043D\u0430\u0442\u044C \u0438\u0445 \u0441 \u043E\u0434\u043D\u043E\u0433\u043E \u0432\u0437\u0433\u043B\u044F\u0434\u0430. -->
                <button class="nav-btn" id="rail-prices" data-label="\u0422\u0430\u0440\u0438\u0444\u044B" title="\u0422\u0430\u0440\u0438\u0444\u044B" aria-label="\u0422\u0430\u0440\u0438\u0444\u044B" onclick="showPlans()"><span aria-hidden="true">\u20AC</span></button>
                <button class="nav-btn" id="rail-districts" data-label="\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B" data-icon="layers" title="\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0440\u044F\u0434\u043E\u043C" aria-label="\u041A\u0432\u0430\u0440\u0442\u0430\u043B\u044B \u0440\u044F\u0434\u043E\u043C" onclick="openDistricts()"></button>
            </nav>

            <div class="header-right">
                <button id="help-btn" onclick="toggleHelp()" title="\u041A\u0430\u043A \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F" aria-label="\u041A\u0430\u043A \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F">
                    <span data-icon="help"></span>
                </button>
                <form class="search-box" role="search" autocomplete="off" onsubmit="return false">
                    <span class="search-icon" data-icon="search"></span>
                    <input type="search" id="search-input" aria-label="\u0410\u0434\u0440\u0435\u0441 \u043A\u0432\u0430\u0440\u0442\u0438\u0440\u044B" placeholder="\u041D\u0430\u0439\u0442\u0438 \u0430\u0434\u0440\u0435\u0441 \u0434\u043E\u043C\u0430 \u0438\u043B\u0438 \u0440\u0430\u0431\u043E\u0442\u044B" class="search-input" name="q" autocomplete="off" spellcheck="false" enterkeyhint="search" data-1p-ignore data-lpignore="true" data-bwignore>
                    <div id="search-results"></div>
                </form>
                <button id="theme-toggle" onclick="toggleTheme()" title="\u0422\u0435\u043C\u0430" aria-label="\u0422\u0435\u043C\u0430">
                    <span class="icon-dark" data-icon="moon"></span>
                    <span class="icon-light" data-icon="sun"></span>
                </button>
                <div id="user-info" style="display:none;">
                    <span id="user-provider" class="user-provider"></span>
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
                <aside id="geo-notice" hidden aria-label="\u041C\u0435\u0441\u0442\u043E\u043F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u0435">
                    <span data-icon="compass"></span>
                    <p role="status">\u041F\u043E\u0434\u0435\u043B\u0438\u0442\u0435\u0441\u044C \u043C\u0435\u0441\u0442\u043E\u043F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u0435\u043C, \u0447\u0442\u043E\u0431\u044B \u0443\u0432\u0438\u0434\u0435\u0442\u044C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435 \u0440\u0430\u0439\u043E\u043D \u0440\u044F\u0434\u043E\u043C \u0441 \u0432\u0430\u043C\u0438.</p>
                    <button id="geo-share" class="btn-primary">\u041F\u043E\u0434\u0435\u043B\u0438\u0442\u044C\u0441\u044F</button>
                    <button id="geo-close" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0435">\xD7</button>
                </aside>
                <!-- \u041E\u0434\u0438\u043D \u0431\u043B\u043E\u043A \u043D\u0430 \u0432\u0441\u0451 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043A\u0430\u0440\u0442\u043E\u0439: \u0437\u0443\u043C, \u043E\u0431\u043B\u0430\u0441\u0442\u044C, \u043F\u0440\u0430\u0432\u043A\u0430,
                     \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435. \u041A\u043D\u043E\u043F\u043A\u0438 \u0441\u043E\u0431\u0438\u0440\u0430\u044E\u0442\u0441\u044F \u0432 buildMapControls(), \u0447\u0442\u043E\u0431\u044B
                     \u043D\u0435 \u0434\u0443\u0431\u043B\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0440\u0430\u0437\u043C\u0435\u0442\u043A\u0443 \u0438 \u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043F\u043E\u0434\u0441\u0432\u0435\u0442\u043A\u0443 \u0440\u0435\u0436\u0438\u043C\u0430. -->
                <details class="map-controls" id="map-tools">
                    <summary title="\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B \u043A\u0430\u0440\u0442\u044B" aria-label="\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B \u043A\u0430\u0440\u0442\u044B"><span data-icon="layers"></span></summary>
                    <div id="map-controls" role="toolbar" aria-label="\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043A\u0430\u0440\u0442\u043E\u0439"></div>
                </details>
                <div id="map-legend">
                    <p class="legend-title">\u041F\u043B\u043E\u0442\u043D\u043E\u0441\u0442\u044C \u043C\u0435\u0441\u0442</p>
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
                <section id="rent" aria-label="\u041E\u0431\u0437\u043E\u0440 \u0434\u043B\u044F \u0430\u0440\u0435\u043D\u0434\u0430\u0442\u043E\u0440\u0430">
                    <div class="rent-label">\u041F\u0415\u0420\u0415\u0414 \u0410\u0420\u0415\u041D\u0414\u041E\u0419</div>
                    <h2 id="rent-title">\u0427\u0442\u043E \u0440\u044F\u0434\u043E\u043C \u0441 \u0434\u043E\u043C\u043E\u043C?</h2>
                    <p id="rent-note" role="status">\u041D\u0430\u0439\u0434\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 \u0438\u043B\u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u043D\u0430 \u043A\u0430\u0440\u0442\u0443.<br><br><b>\u0414\u043E\u043C</b> \u2014 \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0440\u0430\u0434\u0438\u0443\u0441 \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB, \u0447\u0442\u043E\u0431\u044B \u043D\u0430\u0439\u0442\u0438 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u044B, \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438, \u0430\u043F\u0442\u0435\u043A\u0438 \u0438 \u043F\u0430\u0440\u043A\u0438.<br><br><b>\u0420\u0430\u0431\u043E\u0442\u0430</b> \u2014 \u043F\u043E\u0441\u0447\u0438\u0442\u0430\u0435\u043C \u0440\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043E\u0442 \u0434\u043E\u043C\u0430 \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439.<br><br><b>\u041E\u0431\u0437\u043E\u0440 \u2014 \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E.</b> \u0420\u0430\u0437\u0431\u043E\u0440 \u0441 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0430\u043C\u0438 \u0438 \u0441\u0432\u043E\u0434\u043A\u043E\u0439 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0445 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u2014 <b>\u043E\u0442 \u20AC4,99 \u0437\u0430 \u043E\u0434\u0438\u043D \u0440\u0430\u0437\u0431\u043E\u0440.</b></p>
                    <button class="plans-link" onclick="showPlans()">\u0412\u0441\u0435 \u0442\u0430\u0440\u0438\u0444\u044B \u0438 \u0441\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u0435 \u0446\u0435\u043D \u2197</button>
                    <div id="work-info"></div>
                    <div id="rent-controls" hidden>
                        <label>\u0420\u0430\u0434\u0438\u0443\u0441 <select id="rent-radius"><option value="400">400 \u043C</option><option value="800" selected>800 \u043C</option><option value="1200">1,2 \u043A\u043C</option></select></label>
                        <button id="rent-save" hidden disabled>\u0421\u0440\u0430\u0432\u043D\u0438\u0442\u044C</button>
                        <div id="rent-list"></div>
                    </div>
                    <div id="rent-compare"></div>
                </section>
                <!-- \u041C\u0435\u0442\u0440\u0438\u043A\u0438 -->
                <div id="scores-panel" style="display:none;"></div>

                <!-- \u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F -->
                <div id="actions-panel" style="display:none;">
                    <div class="btn-with-info">
                        <button id="analyze-btn" class="btn-primary" onclick="openAnalyzeModal('free')">
                            <span data-icon="activity"></span> \u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430
                            <span class="btn-tag tag-free">\u0411\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E</span>
                        </button>
                        <button class="info-tooltip-trigger" aria-label="\u0427\u0442\u043E \u0432\u0445\u043E\u0434\u0438\u0442 \u0432 \xAB\u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB" aria-expanded="false" aria-controls="details-free">
                            <span data-icon="help"></span>
                        </button>
                    </div>
                    <p id="details-free" class="plan-details" hidden>\u0411\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E. \u041F\u043E\u0441\u043C\u043E\u0442\u0440\u0438\u0442\u0435, \u0433\u0434\u0435 \u0431\u043B\u0438\u0436\u0430\u0439\u0448\u0438\u0435 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u044B, \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438, \u0430\u043F\u0442\u0435\u043A\u0438 \u0438 \u043F\u0430\u0440\u043A\u0438. \u0420\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u044F \u0441\u0447\u0438\u0442\u0430\u0435\u043C \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439. \u0414\u043B\u044F \u043C\u0435\u0441\u0442, \u0441\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u0445 \u0441 Google Maps, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u043C \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u044E\u044E \u0432\u044B\u0431\u043E\u0440\u043A\u0443 \u0437\u0430 \u0441\u0443\u0442\u043A\u0438. \u041E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0431\u0435\u0440\u0451\u043C \u0438\u0437 OpenStreetMap.</p>

                    <div class="btn-with-info">
                        <button id="analyze-pro-btn" class="btn-outline" onclick="openAnalyzeModal('pro')">
                            <span data-icon="plus"></span> \u0420\u0430\u0437\u0431\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430
                            <span class="btn-tag tag-pro">\u043E\u0442 \u20AC4,99</span>
                        </button>
                        <button class="info-tooltip-trigger" aria-label="\u0427\u0442\u043E \u0432\u0445\u043E\u0434\u0438\u0442 \u0432 \xAB\u0420\u0430\u0437\u0431\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB" aria-expanded="false" aria-controls="details-pro">
                            <span data-icon="help"></span>
                        </button>
                    </div>
                    <p id="details-pro" class="plan-details" hidden>Single \u2014 \u20AC4,99 \u0437\u0430 \u0430\u0434\u0440\u0435\u0441. Compare \u2014 \u20AC9,79 \u0437\u0430 \u0442\u0440\u0438, Relocation \u2014 \u20AC19,49 \u0437\u0430 \u0441\u0435\u043C\u044C. \u0412 \u0440\u0430\u0437\u0431\u043E\u0440 \u0432\u0445\u043E\u0434\u044F\u0442 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438 \u043C\u0435\u0441\u0442 \u043D\u0430 Google Maps \u0438 \u0434\u0432\u0430 \u0432\u043E\u043F\u0440\u043E\u0441\u0430 \u043F\u043E \u043E\u0442\u0447\u0451\u0442\u0443 \u0432 \u0442\u0435\u0447\u0435\u043D\u0438\u0435 \u0447\u0430\u0441\u0430. \u0412 \u0440\u0435\u0436\u0438\u043C\u0435 \xAB\u041E\u0431\u0437\u043E\u0440 \u043E\u0442\u0437\u044B\u0432\u043E\u0432\xBB \u0434\u043E\u0431\u0430\u0432\u0438\u043C \u0441\u0432\u043E\u0434\u043A\u0443 \u0431\u0435\u0437 \u0438\u043C\u0451\u043D \u0438 \u0444\u043E\u0442\u043E, \u0435\u0441\u043B\u0438 \u043E\u0442\u0437\u044B\u0432\u044B \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B. \u0414\u043B\u044F \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u043D\u0443\u0436\u043D\u044B \u0432\u0445\u043E\u0434 \u0438 \u043A\u043E\u0434 \u0437\u0430\u043A\u0430\u0437\u0430.</p>

                    <button id="report-btn" class="btn-outline" style="display:none;" onclick="generateReport()">
                        <span data-icon="pdf" id="report-icon"></span> \u041F\u043E\u043B\u043D\u044B\u0439 \u043E\u0442\u0447\u0451\u0442
                    </button>
                </div>

                <!-- \u0411\u044B\u0441\u0442\u0440\u044B\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u044B -->
                <div id="quick-questions" style="display:none;">
                    <button class="btn-chip" onclick="askQuick('\u0427\u0442\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u043D\u0430 \u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440\u0435 \u043A\u0432\u0430\u0440\u0442\u0438\u0440\u044B?')">\u041D\u0430 \u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440\u0435</button>
                    <button class="btn-chip" onclick="askQuick('\u041A\u0430\u043A\u0438\u0435 \u0435\u0441\u0442\u044C \u0432\u043E\u0437\u043C\u043E\u0436\u043D\u044B\u0435 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0438 \u0448\u0443\u043C\u0430?')">\u0428\u0443\u043C</button>
                    <button class="btn-chip" onclick="askQuick('\u041F\u043E\u0434\u0445\u043E\u0434\u0438\u0442 \u0434\u043B\u044F \u0441\u0435\u043C\u044C\u0438?')">\u0414\u043B\u044F \u0441\u0435\u043C\u044C\u0438?</button>
                    <button class="btn-chip" onclick="askQuick('\u0427\u0435\u0433\u043E \u043D\u0435 \u0445\u0432\u0430\u0442\u0430\u0435\u0442?')">\u0427\u0435\u0433\u043E \u043D\u0435\u0442?</button>
                </div>

                <!-- AI \u0427\u0430\u0442 -->
                <div id="chat-section">
                    <div class="chat-section-header">
                        <span class="spark-icon" data-icon="chart"></span>
                        <span>\u0412\u043E\u043F\u0440\u043E\u0441\u044B \u043E \u0440\u0430\u0439\u043E\u043D\u0435</span>

                    </div>
                    <div id="chat-messages"></div>
                    <div class="chat-input-box">
                        <input type="text" id="chat-input" placeholder="\u0421\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043F\u0440\u043E \u0440\u0430\u0439\u043E\u043D..." class="chat-input" autocomplete="off" name="question" readonly onfocus="this.removeAttribute('readonly');">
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

    <dialog id="plans" aria-labelledby="plans-heading">
        <form method="dialog"><button aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u0442\u0430\u0440\u0438\u0444\u044B">\xD7</button></form>
        <h2 id="plans-heading">\u0422\u0430\u0440\u0438\u0444\u044B</h2>
        <p>\u0420\u0430\u0437\u043E\u0432\u0430\u044F \u043E\u043F\u043B\u0430\u0442\u0430 \u0431\u0435\u0437 \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0438. \u041E\u0434\u0438\u043D \u0430\u043D\u0430\u043B\u0438\u0437 \u043E\u0445\u0432\u0430\u0442\u044B\u0432\u0430\u0435\u0442 \u043E\u0434\u0438\u043D \u0430\u0434\u0440\u0435\u0441 \u0432 \u0440\u0430\u0434\u0438\u0443\u0441\u0435 \u0434\u043E 1,2 \u043A\u043C.</p>
        <div class="plans-scroll" tabindex="0">
            <table>
                <thead><tr><th scope="col">\u0422\u0430\u0440\u0438\u0444</th><th>Explorer</th><th>Single</th><th>Compare</th><th>Relocation</th></tr></thead>
                <tbody>
                    <tr><th>\u0426\u0435\u043D\u0430</th><td>\u0411\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E</td><td>\u20AC4,99</td><td><strong>\u20AC9,79</strong></td><td>\u20AC19,49</td></tr>
                    <tr><th>\u0410\u043D\u0430\u043B\u0438\u0437\u043E\u0432</th><td>\u0411\u0430\u0437\u043E\u0432\u044B\u0435</td><td>1</td><td>3</td><td>7</td></tr>
                    <tr><th>\u0426\u0435\u043D\u0430 \u0437\u0430 \u0430\u043D\u0430\u043B\u0438\u0437</th><td>\u2014</td><td>\u20AC4,99</td><td>\u20AC3,26</td><td>\u20AC2,78</td></tr>
                    <tr><th>\u0410\u043D\u0430\u043B\u0438\u0437 \u043E\u0442\u0437\u044B\u0432\u043E\u0432</th><td>\u2014</td><td>\u2713</td><td>\u2713</td><td>\u2713</td></tr>
                    <tr><th>\u0421\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u0435 \u043A\u0432\u0430\u0440\u0442\u0438\u0440</th><td>\u2014</td><td>\u2014</td><td>\u2713</td><td>\u2713</td></tr>
                    <tr><th>\u0412\u043E\u043F\u0440\u043E\u0441\u043E\u0432 AI</th><td>\u2014</td><td>2</td><td>6</td><td>14</td></tr>
                    <tr><th>PDF</th><td>\u2014</td><td>\u2713</td><td>\u2713</td><td>\u2713</td></tr>
                </tbody>
            </table>
        </div>
        <p>\u0412 \u043A\u0430\u0436\u0434\u043E\u043C \u043F\u043B\u0430\u0442\u043D\u043E\u043C \u043E\u0442\u0447\u0451\u0442\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0434\u0432\u0430 \u0432\u043E\u043F\u0440\u043E\u0441\u0430 \u0432 \u0442\u0435\u0447\u0435\u043D\u0438\u0435 \u0447\u0430\u0441\u0430. \u0421\u0432\u043E\u0434\u043A\u0430 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u0437\u0430\u0432\u0438\u0441\u0438\u0442 \u043E\u0442 \u043D\u0430\u043B\u0438\u0447\u0438\u044F \u0434\u0430\u043D\u043D\u044B\u0445.</p>
        <p>\u041F\u0435\u0440\u0435\u0434 \u043E\u043F\u043B\u0430\u0442\u043E\u0439 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442. \u041E\u043F\u043B\u0430\u0442\u0443 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u043C \u0432\u0440\u0443\u0447\u043D\u0443\u044E. \u041A\u043E\u0434 \u043F\u0430\u043A\u0435\u0442\u0430 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0435 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F.</p>
        <p id="buyer-status" role="status" hidden></p>
        <button class="btn-outline" id="buyer-start" hidden>\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F</button>
        <button class="btn-primary" id="plan-next"></button>
    </dialog>
    <div id="auth-modal" style="display:none;">
        <div class="modal-bg" onclick="toggleAuth()"></div>
        <div class="modal-box">
            <button class="modal-close" onclick="toggleAuth()">\xD7</button>
            <h2>\u0412\u0445\u043E\u0434</h2>
            <p class="modal-sub">\u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0434\u043B\u044F \u043E\u043F\u043B\u0430\u0442\u044B \u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u0430 \u043A \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432. \u0411\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0439 \u043E\u0431\u0437\u043E\u0440 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0431\u0435\u0437 \u0432\u0445\u043E\u0434\u0430.</p>

            <div class="auth-providers" id="auth-providers">
                <button class="btn-social" id="auth-telegram" disabled onclick="loginTelegram()">
                    <svg class="social-mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#229ED9"/><path fill="white" d="M5 11.6 18.1 6c.7-.3 1.1.1 1 .8l-2 10.7c-.1.8-.6 1-1.3.6l-5-3.6c-.5-.4-.4-.7 0-1.1l5-4.6c.3-.3.1-.5-.3-.2l-6.7 4.3c-.4.3-.9.3-1.4.2l-2.5-.8c-.5-.2-.5-.5.1-.7Z"/></svg>
                    <span class="social-text">Telegram</span>
                    <span class="social-note" id="auth-telegram-note">\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 \u0431\u043E\u0442\u0430</span>
                </button>
                <button class="btn-social" id="auth-google" onclick="socialLogin('google')">
                    <svg class="social-mark" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5 5 0 0 1-2.2 3.3v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.07Z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.68l-3.57-2.76c-.98.66-2.23 1.04-3.71 1.04-2.86 0-5.29-1.93-6.16-4.53H2.16v2.84A11 11 0 0 0 12 23Z"/><path fill="#FBBC05" d="M5.84 14.07a6.6 6.6 0 0 1 0-4.14V7.09H2.16a11 11 0 0 0 0 9.82z"/><path fill="#EA4335" d="M12 5.4c1.62 0 3.07.56 4.22 1.65l3.15-3.15A10.58 10.58 0 0 0 12 1a11 11 0 0 0-9.84 6.09l3.68 2.84C6.71 7.33 9.14 5.4 12 5.4Z"/></svg><span class="social-text">Google</span>
                    <span class="social-note">Gmail</span>
                </button>
                <button class="btn-social" id="auth-x" onclick="socialLogin('x')">
                    <svg class="social-mark" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.9 2h3.4l-7.5 8.6L23.6 22h-6.9l-5.4-7-6.2 7H1.7l8-9.2L1.3 2h7.1l4.9 6.4zM17.7 20h1.9L7.4 3.9H5.3z"/></svg><span class="social-text">X (Twitter)</span>
                </button>
            </div>



            <div id="auth-error" role="alert"></div>
            <a class="btn-link" href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>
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
            <details id="sun" hidden>
                <summary>\u041F\u043E\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0441\u043E\u043B\u043D\u0446\u0430</summary>
                <div class="sun-controls">
                    <input type="date" id="sun-date" aria-label="\u0414\u0430\u0442\u0430">
                    <input type="range" min="0" max="23" value="12" id="sun-hour" aria-label="\u0427\u0430\u0441 UTC">
                </div>
                <p id="sun-result" role="status"></p>
                <small>\u0412\u0440\u0435\u043C\u044F \u0443\u043A\u0430\u0437\u0430\u043D\u043E \u043F\u043E UTC. \u0420\u0430\u0441\u0447\u0451\u0442 \u0434\u043B\u044F \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0433\u043E \u0434\u043E\u043C\u0430 \u043D\u0435 \u0443\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0441\u043E\u0441\u0435\u0434\u043D\u0438\u0435 \u0437\u0434\u0430\u043D\u0438\u044F, \u044D\u0442\u0430\u0436 \u0438 \u043E\u0431\u043B\u0430\u0447\u043D\u043E\u0441\u0442\u044C.</small>
            </details>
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
                <b>1. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u043E\u043C.</b> \u041D\u0430\u0439\u0434\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 \u0438\u043B\u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \u043D\u0430 \u043A\u0430\u0440\u0442\u0443 \u0438 \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \xAB\u0414\u043E\u043C\xBB. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0440\u0430\u0434\u0438\u0443\u0441 400 \u043C, 800 \u043C \u0438\u043B\u0438 1,2 \u043A\u043C \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB.<br><br>
                <b>2. \u041E\u0442\u043C\u0435\u0442\u044C\u0442\u0435 \u0440\u0430\u0431\u043E\u0442\u0443.</b> \u041D\u0430\u0439\u0434\u0438\u0442\u0435 \u0432\u0442\u043E\u0440\u0443\u044E \u0442\u043E\u0447\u043A\u0443 \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u0420\u0430\u0431\u043E\u0442\u0430\xBB. \u0420\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0438\u0437\u043C\u0435\u0440\u044F\u0435\u0442\u0441\u044F \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439. \u0420\u0435\u0430\u043B\u044C\u043D\u044B\u0439 \u043C\u0430\u0440\u0448\u0440\u0443\u0442 \u043C\u043E\u0436\u0435\u0442 \u0431\u044B\u0442\u044C \u0434\u043B\u0438\u043D\u043D\u0435\u0435.<br><br>
                <b>3. \u0421\u0440\u0430\u0432\u043D\u0438\u0442\u0435 \u0432\u0430\u0440\u0438\u0430\u043D\u0442\u044B.</b> \u041F\u043E\u0441\u043B\u0435 \u0440\u0430\u0437\u0431\u043E\u0440\u0430 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u0421\u0440\u0430\u0432\u043D\u0438\u0442\u044C\xBB. Compare \u043F\u043E\u0437\u0432\u043E\u043B\u044F\u0435\u0442 \u0441\u043E\u043F\u043E\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0438 \u043A\u0432\u0430\u0440\u0442\u0438\u0440\u044B, Relocation \u2014 \u0441\u0435\u043C\u044C.<br><br>
                <b>\u041F\u0435\u0440\u0435\u0434 \u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440\u043E\u043C.</b> \u0412 \u0440\u0430\u0437\u0434\u0435\u043B\u0435 \xAB\u0420\u0430\u0437\u0431\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB \u043C\u043E\u0436\u043D\u043E \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043E\u0442\u0447\u0451\u0442 \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0430\u043C\u0438 \u0438 \u0441\u0432\u043E\u0434\u043A\u043E\u0439 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u043E \u043C\u0435\u0441\u0442\u0430\u0445 \u043F\u043E\u0431\u043B\u0438\u0437\u043E\u0441\u0442\u0438. \u0414\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u043D\u0443\u0436\u043D\u044B \u0432\u0445\u043E\u0434 \u0438 \u043A\u043E\u0434 \u0437\u0430\u043A\u0430\u0437\u0430.
            </p>
        </div>
    </div>

    <!-- Mobile chat handle -->
    <div id="mobile-handle" title="\u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430" role="button" tabindex="0">\u0420\u0430\u0439\u043E\u043D
    </div>

    <!-- Mobile chat overlay -->
    <div id="mobile-overlay">
        <div id="mobile-content">
            <div id="mobile-header">
                <span>\u0412\u043E\u043F\u0440\u043E\u0441\u044B \u043E \u0440\u0430\u0439\u043E\u043D\u0435</span>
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
<script src="/js/app.js?v=41"><\/script>
<script src="/js/rent.js?v=41"><\/script>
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
  "js/rent.js": {
    "body": `// Address selection shares the existing circle, report and district workflows.
const rentEl = key => document.getElementById(key);
if (new URLSearchParams(location.search).get("tools") === "1") rentEl("map-tools").classList.add("tools-enabled");
let rental, housePin, workplace, workPin, commuteLine;
const comparisons = [];
const initialNote = rentEl("rent-note").innerHTML;
const needs = {
    "\u041F\u0440\u043E\u0434\u0443\u043A\u0442\u044B": ["supermarket","convenience","greengrocer"],
    "\u0422\u0440\u0430\u043D\u0441\u043F\u043E\u0440\u0442": ["bus_stop","station","subway_entrance","tram_stop"],
    "\u0410\u043F\u0442\u0435\u043A\u0438": ["pharmacy"],
    "\u041F\u0430\u0440\u043A\u0438": ["park","garden"],
    "\u0428\u043A\u043E\u043B\u044B \u0438 \u0441\u0430\u0434\u044B": ["school","kindergarten"],
    "\u0411\u0430\u0440\u044B \u0438 \u043A\u043B\u0443\u0431\u044B": ["bar","nightclub","pub"]
};

function resetRental() {
    rental = null;
    updateCommute();
    if (housePin) map.removeLayer(housePin);
    rentEl("rent-controls").hidden = true;
    rentEl("rent-title").textContent = "\u0427\u0442\u043E \u0440\u044F\u0434\u043E\u043C \u0441 \u0434\u043E\u043C\u043E\u043C?";
    rentEl("rent-note").innerHTML = initialNote;
}

function selectRental(lat,lon,name) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    previewRequest?.abort();
    clearAreaLayers();
    const radius = Number(rentEl("rent-radius").value);
    const center = L.latLng(lat,lon);
    const layer = L.circle(center,{radius,color:"#cd815d",weight:2,interactive:false,fillOpacity:.07});
    drawnItems.addLayer(layer);
    const b = layer.getBounds();
    Object.assign(state,{drawnLayer:layer,areaShape:"circle",circle:{lat,lon,radius},
        bbox:[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()].join(","),
        areaName:"",changes:null,brief:null,alerts:[],reportCache:null,scores:null,organizations:[],scrapedData:[],orgText:"",lastCategories:null});
    for (const l of [state.markersLayer,state.heatLayer,state.scrapedMarkersLayer]) if(l) map.removeLayer(l);
    for (const id of ["scores-panel","report-btn","quick-questions"]) rentEl(id).style.display="none";
    rental = {lat,lon,name,radius,center,bbox:state.bbox};
    housePin = L.circleMarker(center,{radius:7,color:"#fff",fillColor:"#b75532",fillOpacity:1}).addTo(map);
    housePin.bindTooltip("\u0414\u043E\u043C",{permanent:true,direction:"top"});
    updateCommute();
    map.fitBounds(b,{padding:[22,22]});
    rentEl("rent-title").textContent = name.split(",").slice(0,2).join(",");
    rentEl("rent-list").replaceChildren();
    rentEl("rent-controls").hidden = false;
    rentEl("rent-save").hidden = true;
    updateChatInputState();
    rentEl("actions-panel").style.display = "flex";
    rentEl("sun").open = false;
    if (isMobile()) { showAnalyzeToolbar(); openMobileChat(); }
    else rentEl("sidebar").scrollTop = 0;
    rentEl("rent-note").textContent = "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0440\u0430\u0434\u0438\u0443\u0441 \u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB \u0438\u043B\u0438 \xAB\u0420\u0430\u0437\u0431\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430\xBB.";
    rentEl("rail-districts").classList.remove("nav-ready");
    renderChangesBlock();
}

function previewUnavailable(message) {
    if (!rental || rental.bbox !== state.bbox) return addBotMessage(message);
    const retry = document.createElement("button");
    retry.textContent = "\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C";
    retry.onclick = () => runFreeAnalysis(state.lastCategories || []);
    rentEl("rent-note").replaceChildren(message + " ", retry);
}

function showRental(places,data) {
    if (!rental || rental.bbox !== state.bbox) return;
    const rows = {};
    let nightlife = Infinity;
    rentEl("rent-list").replaceChildren();
    for (const [label,tags] of Object.entries(needs)) {
        const distances = places.filter(p=>p.status!=="CLOSED_PERMANENTLY" && p.types?.some(t=>tags.includes(t)))
            .map(p=>Math.round(rental.center.distanceTo([p.lat,p.lon])));
        const nearest = Math.min(...distances);
        if (tags.includes("bar")) nightlife = nearest;
        rows[label] = distances.length ? distances.length+" \xB7 "+nearest+" \u043C" : "\u2014";
        const line = document.createElement("div");
        line.append(label, Object.assign(document.createElement("b"),{textContent:rows[label]}));
        rentEl("rent-list").append(line);
    }
    rentEl("rent-note").textContent = (nightlife < 250 ?
        "\u0420\u044F\u0434\u043E\u043C \u0435\u0441\u0442\u044C \u043D\u043E\u0447\u043D\u044B\u0435 \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0448\u0443\u043C \u0432\u0435\u0447\u0435\u0440\u043E\u043C \u0438 \u0443\u0442\u043E\u0447\u043D\u0438\u0442\u0435, \u043A\u0443\u0434\u0430 \u0432\u044B\u0445\u043E\u0434\u044F\u0442 \u043E\u043A\u043D\u0430. " : "") +
        (data.demo ? "\u0414\u0435\u043C\u043E\u043D\u0441\u0442\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435. " : "") +
        "\u0412 \u043A\u0430\u0436\u0434\u043E\u0439 \u0441\u0442\u0440\u043E\u043A\u0435 \u2014 \u0447\u0438\u0441\u043B\u043E \u043C\u0435\u0441\u0442 \u0438 \u0440\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439 \u0434\u043E \u0431\u043B\u0438\u0436\u0430\u0439\u0448\u0435\u0433\u043E. \u041F\u0440\u043E\u0447\u0435\u0440\u043A \u043E\u0437\u043D\u0430\u0447\u0430\u0435\u0442, \u0447\u0442\u043E \u0434\u0430\u043D\u043D\u044B\u0445 \u043D\u0435\u0442.";
    if (data.synced) rentEl("rent-note").append(" \u0414\u043B\u044F \u0441\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u0445 \u0442\u0438\u043F\u043E\u0432 \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u044B \u0442\u043E\u043B\u044C\u043A\u043E \u043C\u0435\u0441\u0442\u0430 \u0438\u0437 \u0432\u044B\u0431\u043E\u0440\u043A\u0438 Google Maps. \u041E\u043D\u0430 \u043C\u043E\u0436\u0435\u0442 \u0431\u044B\u0442\u044C \u043D\u0435\u043F\u043E\u043B\u043D\u043E\u0439.");
    if (data.fallback) rentEl("rent-note").append(" \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0437\u0430 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 \u0441\u0443\u0442\u043A\u0438.");
    if (data.area?.locality) {
        const name = document.createElement("strong");
        name.textContent = data.area.locality;
        rentEl("rent-note").prepend(name, document.createElement("br"));
    }
    rental.rows = rows;
    rentEl("rent-save").hidden = !currentPaidRun() || !(state.paidReport.capacity > 1);
}

rentEl("rent-save").onclick = () => {
    if (!rental?.rows || !currentPaidRun() || !(state.paidReport.capacity > 1) || comparisons.includes(rental)) return;
    if (comparisons.length >= state.paidReport.capacity) {
        addBotMessage("\u0423\u0431\u0435\u0440\u0438\u0442\u0435 \u043E\u0434\u0438\u043D \u0430\u0434\u0440\u0435\u0441 \u0438\u0437 \u0441\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u044F, \u0447\u0442\u043E\u0431\u044B \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043D\u043E\u0432\u044B\u0439.");
        return;
    }
    rental.owner = currentUser.id;
    comparisons.push(rental);
    drawComparison();
};
function drawComparison() {
    const box = rentEl("rent-compare");
    box.replaceChildren();
    if (!comparisons.length || comparisons[0].owner !== currentUser?.id) return;
    const table = document.createElement("table");
    const header = table.insertRow();
    header.insertCell().textContent = "\u0410\u0434\u0440\u0435\u0441\u0430";
    comparisons.forEach((p,i)=>{
        const btn = document.createElement("button");
        btn.textContent = p.name.split(",").slice(0,2).join(",")+" \xB7 "+p.radius+" \u043C \xD7";
        btn.title = "\u0423\u0431\u0440\u0430\u0442\u044C \u0438\u0437 \u0441\u0440\u0430\u0432\u043D\u0435\u043D\u0438\u044F";
        btn.onclick = () => { comparisons.splice(i,1); drawComparison(); };
        header.insertCell().append(btn);
    });
    for (const key of ["\u0420\u0435\u0439\u0442\u0438\u043D\u0433 \u043C\u0435\u0441\u0442","\u041C\u0435\u0441\u0442 \u0432 \u0440\u0430\u0437\u0431\u043E\u0440\u0435",...Object.keys(needs)]) {
        const row = table.insertRow();
        row.insertCell().textContent = key;
        comparisons.forEach(p=>row.insertCell().textContent=p.rows[key]);
    }
    if (workplace) {
        const row = table.insertRow();
        row.insertCell().textContent="\u0414\u043E \u0440\u0430\u0431\u043E\u0442\u044B \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439";
        comparisons.forEach(p=>row.insertCell().textContent=distanceToWork(p));
    }
    box.append(table);
}
rentEl("rent-radius").onchange = () => {
    if (rental) selectRental(rental.lat,rental.lon,rental.name);
};
drawnItems.on("layerremove",e=>{ if (rental && e.layer === state.drawnLayer) resetRental(); });
map.on("draw:edited",resetRental);
function distanceToWork(home) {
    const meters = home.center.distanceTo(workplace.center);
    return meters < 1000 ? Math.round(meters)+" \u043C" : (meters/1000).toLocaleString("ru",{maximumFractionDigits:1})+" \u043A\u043C";
}

function updateCommute() {
    if (commuteLine) map.removeLayer(commuteLine);
    const info = rentEl("work-info");
    info.replaceChildren();
    if (workplace) {
        const clear = document.createElement("button");
        clear.textContent = "\u0423\u0431\u0440\u0430\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443";
        clear.onclick = () => {
            map.removeLayer(workPin);
            workplace = null;
            updateCommute();
        };
        info.append("\u0420\u0430\u0431\u043E\u0442\u0430 \xB7 "+workplace.name, document.createElement("br"));
        if (rental) {
            commuteLine = L.polyline([rental.center,workplace.center],{
                color:"#94bcb2",weight:2,dashArray:"5 7",interactive:false
            }).addTo(map);
            info.append("\u0414\u043E \u0440\u0430\u0431\u043E\u0442\u044B \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439 \xB7 "+distanceToWork(rental),document.createElement("br"));
        } else info.append("\u0422\u0435\u043F\u0435\u0440\u044C \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u043E\u043C.", document.createElement("br"));
        info.append(clear);
    }
    drawComparison();
}

function choosePoint(lat,lon,name,search=false) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const center = L.latLng(lat,lon);
    if (search) map.setView(center,16,{animate:false});
    const box = document.createElement("div");
    box.className = "point-choice";
    const title = document.createElement("strong");
    title.textContent = name;
    box.append(title);
    for(const role of ["\u0414\u043E\u043C","\u0420\u0430\u0431\u043E\u0442\u0430"]) {
        const button = document.createElement("button");
        button.textContent = role;
        button.onclick = () => {
            map.closePopup();
            if (role==="\u0414\u043E\u043C") {
                rentEl("search-input").value=name;
                selectRental(lat,lon,name);
            } else {
                if (workPin) map.removeLayer(workPin);
                workplace = {name,center};
                workPin = L.circleMarker(center,{radius:7,color:"#fff",fillColor:"#39786c",fillOpacity:1})
                    .bindTooltip("\u0420\u0430\u0431\u043E\u0442\u0430",{permanent:true,direction:"top"}).addTo(map);
                rentEl("search-input").value=rental?.name || "";
                updateCommute();
                if (rental) map.fitBounds(L.latLngBounds([rental.center,center]),{padding:[50,96],maxZoom:16});
                if (isMobile()) openMobileChat();
            }
        };
        box.append(button);
    }
    L.popup({maxWidth:245,autoPanPaddingTopLeft:[32,110]}).setLatLng(center).setContent(box).openOn(map);
}
map.on("click",e=>{
    if (activeTool || circleState || (state.drawnLayer && !rental) || e.originalEvent?.target !== map.getContainer()) return;
    const {lat,lng} = e.latlng;
    choosePoint(lat,lng,lat.toFixed(5)+" / "+lng.toFixed(5));
});
rentEl("mobile-handle").onkeydown = e=>{ if (e.key==="Enter") openMobileChat(); };

// NOAA fractional-year approximation. UTC prevents the browser's timezone
// from being mistaken for the property's timezone.
function updateSun() {
    rentEl("sun-result").textContent = "";
    const date = rentEl("sun-date").valueAsDate;
    if (!rental || !date || !rentEl("sun").open) return;
    const hour = +rentEl("sun-hour").value;
    const D = Math.PI/180, {sin,cos} = Math;
    const year = date.getUTCFullYear(), start = Date.UTC(year,0,1);
    const g = 2*Math.PI*(date-start+(hour-12)*3600000)/(Date.UTC(year+1,0,1)-start);
    const eq = 229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g));
    const dec = .006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)-.002697*cos(3*g)+.00148*sin(3*g);
    const h = (hour*15+eq/4+rental.lon-180)*D, lat = rental.lat*D;
    const elevation = Math.asin(sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(h))/D;
    const az = Math.atan2(-sin(h),Math.tan(dec)*cos(lat)-sin(lat)*cos(h));
    const degrees = Math.round((az/D+360)%360)%360;
    const direction = ["\u0441\u0435\u0432\u0435\u0440","\u0441\u0435\u0432\u0435\u0440\u043E-\u0432\u043E\u0441\u0442\u043E\u043A","\u0432\u043E\u0441\u0442\u043E\u043A","\u044E\u0433\u043E-\u0432\u043E\u0441\u0442\u043E\u043A","\u044E\u0433","\u044E\u0433\u043E-\u0437\u0430\u043F\u0430\u0434","\u0437\u0430\u043F\u0430\u0434","\u0441\u0435\u0432\u0435\u0440\u043E-\u0437\u0430\u043F\u0430\u0434"][Math.round(degrees/45)%8];
    const result = rentEl("sun-result");
    result.textContent = hour+":00 UTC \xB7 "+(elevation<=0 ? "\u0421\u043E\u043B\u043D\u0446\u0435 \u0437\u0430 \u0433\u043E\u0440\u0438\u0437\u043E\u043D\u0442\u043E\u043C" :
        direction+", \u0430\u0437\u0438\u043C\u0443\u0442 "+degrees+"\xB0, \u0432\u044B\u0441\u043E\u0442\u0430 "+Math.round(elevation)+"\xB0");
    if (elevation>0) {
        const arrow=document.createElement("span");
        arrow.setAttribute("aria-hidden","true");
        arrow.textContent="\u2191";
        arrow.style.transform="rotate("+degrees+"deg)";
        result.prepend(arrow);
    }
}
rentEl("sun-date").valueAsDate = new Date();
rentEl("sun").ontoggle = rentEl("sun-hour").oninput = rentEl("sun-date").oninput = updateSun;
`,
    "type": "text/javascript; charset=utf-8",
    "encoding": "utf8"
  },
  "privacy.html": {
    "body": '<!DOCTYPE html>\n<html lang="ru">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438. Atlas</title>\n    <link rel="icon" type="image/svg+xml" sizes="any" href="/atlas.svg">\n    <link rel="stylesheet" href="/css/style.css?v=25">\n    <link rel="stylesheet" href="/css/theme-print.css?v=25">\n</head>\n<body class="doc-page">\n<script>\n    (function () {\n        var t = localStorage.getItem("qp_theme") || "dark";\n        document.body.setAttribute("data-theme", t);\n    })();\n<\/script>\n<div class="doc-wrap">\n    <div class="doc-head">\n        <span class="brand">Atlas</span>\n        <a href="/">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0443</a>\n    </div>\n\n    <h1>\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</h1>\n    <p class="meta">\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u044F \u043E\u0442 7 \u0434\u0435\u043A\u0430\u0431\u0440\u044F 2026 \u0433\u043E\u0434\u0430</p>\n\n    <p>\u0417\u0434\u0435\u0441\u044C \u043E\u043F\u0438\u0441\u0430\u043D\u043E, \u043A\u0430\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 Atlas \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u0442, \u0437\u0430\u0447\u0435\u043C \u043E\u043D\u0438 \u043D\u0443\u0436\u043D\u044B, \u0433\u0434\u0435 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F\n    \u0438 \u043A\u0430\u043A \u0438\u0445 \u0443\u0434\u0430\u043B\u0438\u0442\u044C. \u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0441\u044F \u043A \u0441\u0430\u0439\u0442\u0443 portrait.tgmg.workers.dev \u0438\n    \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u043C \u0441 \u043D\u0438\u043C \u0434\u043E\u043C\u0435\u043D\u0430\u043C.</p>\n\n    <h2>1. \u041A\u0430\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u043C\u044B \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u043C</h2>\n    <ul>\n        <li><b>\u0423\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.</b> \u0418\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430, \u0438\u043C\u044F \u0438 \u0430\u0434\u0440\u0435\u0441 \u044D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u043D\u043E\u0439 \u043F\u043E\u0447\u0442\u044B, \u0435\u0441\u043B\u0438 \u0438\u0445 \u043F\u0435\u0440\u0435\u0434\u0430\u0451\u0442 Google, Telegram \u0438\u043B\u0438 X. \u0414\u043B\u044F \u0440\u0443\u0447\u043D\u043E\u0439 \u043E\u043F\u043B\u0430\u0442\u044B \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u043C \u043D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F \u0438 \u0445\u0435\u0448 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440\u0430 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.</li>\n        <li><b>\u041E\u0431\u043B\u0430\u0441\u0442\u044C \u0430\u043D\u0430\u043B\u0438\u0437\u0430.</b> \u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438 \u0441\u043F\u0438\u0441\u043E\u043A \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439.\n        \u042D\u0442\u043E \u043D\u0443\u0436\u043D\u043E, \u0447\u0442\u043E\u0431\u044B \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442 \u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0441\u043B\u0435\u043F\u043E\u043A \u0440\u0430\u0439\u043E\u043D\u0430.</li>\n        <li><b>\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432.</b> \u041F\u043E\u0441\u043B\u0435 \u0432\u0445\u043E\u0434\u0430 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 20 \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u0432 \u044D\u0442\u043E\u043C \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E \u0434\u043B\u044F \u043A\u0430\u0436\u0434\u043E\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.</li>\n        <li><b>\u0422\u0435\u0445\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.</b> \u041E\u0431\u0435\u0437\u043B\u0438\u0447\u0435\u043D\u043D\u044B\u0435 \u0436\u0443\u0440\u043D\u0430\u043B\u044B \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432 \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435\n        \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430: \u043A\u043E\u0434 \u043E\u0442\u0432\u0435\u0442\u0430, \u0432\u0440\u0435\u043C\u044F, \u0440\u0435\u0433\u0438\u043E\u043D. \u041E\u043D\u0438 \u043D\u0443\u0436\u043D\u044B \u0434\u043B\u044F \u043E\u0442\u043B\u0430\u0434\u043A\u0438 \u0438 \u0437\u0430\u0449\u0438\u0442\u044B \u043E\u0442\n        \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0437\u043A\u0438.</li>\n    </ul>\n    <p>\u041C\u044B \u043D\u0435 \u0437\u0430\u043F\u0440\u0430\u0448\u0438\u0432\u0430\u0435\u043C \u043F\u0430\u0441\u043F\u043E\u0440\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435, \u043F\u043B\u0430\u0442\u0451\u0436\u043D\u044B\u0435 \u0440\u0435\u043A\u0432\u0438\u0437\u0438\u0442\u044B \u0438 \u043D\u0435 \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u043C\n    \u0434\u0430\u043D\u043D\u044B\u0435 \u043E \u0437\u0434\u043E\u0440\u043E\u0432\u044C\u0435 \u0438\u043B\u0438 \u043F\u043E\u043B\u0438\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0445 \u0432\u0437\u0433\u043B\u044F\u0434\u0430\u0445.</p>\n\n    <h2>2. \u0413\u0435\u043E\u043B\u043E\u043A\u0430\u0446\u0438\u044F</h2>\n    <p>\u041F\u0440\u0438 \u043F\u0435\u0440\u0432\u043E\u043C \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0438 \u0431\u0440\u0430\u0443\u0437\u0435\u0440 \u043C\u043E\u0436\u0435\u0442 \u0441\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0430 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u0438\u0435\n    \u0433\u043E\u0440\u043E\u0434\u0430. \u0420\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E: \u043C\u043E\u0436\u043D\u043E \u0443\u043A\u0430\u0437\u0430\u0442\u044C \u0433\u043E\u0440\u043E\u0434 \u0432\u0440\u0443\u0447\u043D\u0443\u044E \u0438\u043B\u0438 \u043F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C\n    \u0448\u0430\u0433. \u041A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430 \u0432 \u044D\u0442\u043E\u043C \u0441\u043B\u0443\u0447\u0430\u0435 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E\n    \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u043E\u0440\u043E\u0434\u0430 \u0434\u043B\u044F \u0441\u0442\u0430\u0440\u0442\u043E\u0432\u043E\u0439 \u0442\u043E\u0447\u043A\u0438 \u043A\u0430\u0440\u0442\u044B.</p>\n\n    <h2>3. \u0417\u0430\u0447\u0435\u043C \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u0434\u0430\u043D\u043D\u044B\u0435</h2>\n    <ul>\n        <li>\u043F\u043E\u0441\u0442\u0440\u043E\u0438\u0442\u044C \u043E\u0442\u0447\u0451\u0442 \u043F\u043E \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u043E\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438;</li>\n        <li>\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0440\u0430\u0439\u043E\u043D\u0430;</li>\n        <li>\u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0438\u0442\u044C \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0438 \u0438 \u043D\u0435 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0433\u0440\u0443\u0437\u043A\u0443;</li>\n        <li>\u0438\u0441\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043E\u0448\u0438\u0431\u043A\u0438 \u0432 \u0440\u0430\u0431\u043E\u0442\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u0430.</li>\n    </ul>\n    <p>\u041C\u044B \u043D\u0435 \u043F\u0440\u043E\u0434\u0430\u0451\u043C \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u043C \u0438\u0445 \u0434\u043B\u044F \u0440\u0435\u043A\u043B\u0430\u043C\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F.</p>\n\n    <h2>4. \u041A\u0442\u043E \u043E\u0431\u0440\u0430\u0431\u0430\u0442\u044B\u0432\u0430\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0435</h2>\n    <ul>\n        <li><b>Cloudflare</b> (Workers, KV) \u0445\u0440\u0430\u043D\u0438\u0442 \u043A\u043E\u0434, \u0441\u043D\u0430\u043F\u0448\u043E\u0442\u044B \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0438 \u0436\u0443\u0440\u043D\u0430\u043B\u044B.</li>\n        <li><b>Supabase</b> \u0445\u0440\u0430\u043D\u0438\u0442 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u0438 \u0441\u0435\u0441\u0441\u0438\u0438.</li>\n        <li><b>Apify</b> \u043F\u043E\u043B\u0443\u0447\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043A\u043E\u043E\u0440\u0434\u0438\u043D\u0430\u0442\u044B \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439\n        \u0434\u043B\u044F \u0441\u0431\u043E\u0440\u0430 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0445 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u0439 \u043E\u0431 \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445. \u0414\u0430\u043D\u043D\u044B\u0435 \u0432\u0430\u0448\u0435\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0442\u0443\u0434\u0430\n        \u043D\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u044E\u0442\u0441\u044F.</li>\n        <li><b>OpenStreetMap</b> \u043E\u0442\u0434\u0430\u0451\u0442 \u043A\u0430\u0440\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0443\u044E \u043F\u043E\u0434\u043B\u043E\u0436\u043A\u0443; \u0437\u0430\u043F\u0440\u043E\u0441 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442\n        \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0442\u0430\u043D\u0434\u0430\u0440\u0442\u043D\u044B\u0435 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0442\u0430\u0439\u043B\u043E\u0432.</li>\n    </ul>\n\n    <h2>5. \u0427\u0442\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u0442\u0441\u044F \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435</h2>\n    <p>\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u043D\u0430 \u0432\u0430\u0448\u0435\u043C \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0435 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F: \u0432\u044B\u0431\u0440\u0430\u043D\u043D\u0430\u044F \u0442\u0435\u043C\u0430, \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0439 \u0433\u043E\u0440\u043E\u0434,\n    \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432 \u0438 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u044B\u0435 \u0444\u043B\u0430\u0433\u0438. \u042D\u0442\u043E \u043D\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u0451\u0442\u0441\u044F \u0442\u0440\u0435\u0442\u044C\u0438\u043C \u043B\u0438\u0446\u0430\u043C \u0438\n    \u043E\u0447\u0438\u0449\u0430\u0435\u0442\u0441\u044F \u043A\u043D\u043E\u043F\u043A\u043E\u0439 \xAB\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u044C \u0432\u0441\u0451\xBB \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435 \u0438\u043B\u0438 \u043E\u0447\u0438\u0441\u0442\u043A\u043E\u0439 \u0434\u0430\u043D\u043D\u044B\u0445 \u0441\u0430\u0439\u0442\u0430 \u0432\n    \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435.</p>\n\n    <h2>6. \u0421\u0440\u043E\u043A\u0438 \u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F</h2>\n    <p>\u0421\u043D\u0430\u043F\u0448\u043E\u0442\u044B \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u043D\u0435 \u0434\u043E\u043B\u044C\u0448\u0435 30 \u0434\u043D\u0435\u0439 \u0438 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E\u0431\n    \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445, \u0430 \u043D\u0435 \u043E \u043B\u044E\u0434\u044F\u0445. \u0423\u0447\u0451\u0442\u043D\u0430\u044F \u0437\u0430\u043F\u0438\u0441\u044C \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F, \u043F\u043E\u043A\u0430 \u0432\u044B \u0435\u044E \u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0435\u0441\u044C.\n    \u0416\u0443\u0440\u043D\u0430\u043B\u044B \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432 \u0445\u0440\u0430\u043D\u044F\u0442\u0441\u044F \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F \u043D\u0430 \u0441\u0442\u043E\u0440\u043E\u043D\u0435 \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430.</p>\n\n    <h2>7. \u0412\u0430\u0448\u0438 \u043F\u0440\u0430\u0432\u0430</h2>\n    <p>\u0412\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043A\u043E\u043F\u0438\u044E \u0441\u0432\u043E\u0438\u0445 \u0434\u0430\u043D\u043D\u044B\u0445, \u0438\u0441\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0438\u043B\u0438 \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430,\n    \u043D\u0430\u043F\u0438\u0441\u0430\u0432 \u0432 Telegram: <a href="https://t.me/olekksiy" target="_blank" rel="noopener">@olekksiy</a>.\n    \u0423\u0434\u0430\u043B\u0435\u043D\u0438\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430 \u0443\u0434\u0430\u043B\u044F\u0435\u0442 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u0443\u044E \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432.\n    \u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u043C\u043E\u0436\u043D\u043E \u0443\u0434\u0430\u043B\u0438\u0442\u044C \u0441\u0430\u043C\u043E\u0441\u0442\u043E\u044F\u0442\u0435\u043B\u044C\u043D\u043E \u0432 \u043F\u0440\u043E\u0444\u0438\u043B\u0435.</p>\n\n    <h2>8. \u0414\u0435\u0442\u0438</h2>\n    <p>\u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u043F\u0440\u0435\u0434\u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D \u0434\u043B\u044F \u0434\u0435\u0442\u0435\u0439 \u043C\u043B\u0430\u0434\u0448\u0435 14 \u043B\u0435\u0442, \u0438 \u043C\u044B \u0441\u043E\u0437\u043D\u0430\u0442\u0435\u043B\u044C\u043D\u043E \u043D\u0435\n    \u0441\u043E\u0431\u0438\u0440\u0430\u0435\u043C \u0438\u0445 \u0434\u0430\u043D\u043D\u044B\u0435.</p>\n\n    <h2>9. \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u0438</h2>\n    <p>\u041F\u0440\u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0438 \u043F\u0440\u0430\u043A\u0442\u0438\u043A \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u044D\u0442\u043E\u0442 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0438 \u0434\u0430\u0442\u0430\n    \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438. \u0421\u0443\u0449\u0435\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u043E\u0442\u043C\u0435\u0447\u0430\u044E\u0442\u0441\u044F \u0432 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0435.</p>\n\n    <div class="doc-footer">\n        <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>\n        <a href="/privacy.html">\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</a>\n        <a href="/">\u041A\u0430\u0440\u0442\u0430</a>\n    </div>\n</div>\n</body>\n</html>\n',
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "terms.html": {
    "body": '<!DOCTYPE html>\n<html lang="ru">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F. Atlas</title>\n    <link rel="icon" type="image/svg+xml" sizes="any" href="/atlas.svg">\n    <link rel="stylesheet" href="/css/style.css?v=25">\n    <link rel="stylesheet" href="/css/theme-print.css?v=25">\n</head>\n<body class="doc-page">\n<script>\n    (function () {\n        var t = localStorage.getItem("qp_theme") || "dark";\n        document.body.setAttribute("data-theme", t);\n    })();\n<\/script>\n<div class="doc-wrap">\n    <div class="doc-head">\n        <span class="brand">Atlas</span>\n        <a href="/">\u0412\u0435\u0440\u043D\u0443\u0442\u044C\u0441\u044F \u043D\u0430 \u043A\u0430\u0440\u0442\u0443</a>\n    </div>\n\n    <h1>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</h1>\n    <p class="meta">\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u044F \u043E\u0442 7 \u0434\u0435\u043A\u0430\u0431\u0440\u044F 2026 \u0433\u043E\u0434\u0430</p>\n\n    <p>\u042D\u0442\u043E\u0442 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u043E\u043F\u0438\u0441\u044B\u0432\u0430\u0435\u0442 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u0440\u0430\u0431\u043E\u0442\u044B \u0441 \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C Atlas (\u0434\u0430\u043B\u0435\u0435 \xAB\u0441\u0435\u0440\u0432\u0438\u0441\xBB),\n    \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u043C \u043F\u043E \u0430\u0434\u0440\u0435\u0441\u0443 portrait.tgmg.workers.dev \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u043C \u0441 \u043D\u0438\u043C \u0434\u043E\u043C\u0435\u043D\u0430\u043C.\n    \u041E\u0442\u043A\u0440\u044B\u0432\u0430\u044F \u0441\u0430\u0439\u0442 \u0438\u043B\u0438 \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u044F \u043E\u0431\u0437\u043E\u0440 \u0440\u0430\u0439\u043E\u043D\u0430, \u0432\u044B \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442\u0435 \u044D\u0442\u0438 \u0443\u0441\u043B\u043E\u0432\u0438\u044F.</p>\n\n    <h2>1. \u0427\u0442\u043E \u0434\u0435\u043B\u0430\u0435\u0442 \u0441\u0435\u0440\u0432\u0438\u0441</h2>\n    <p>Atlas \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u0441\u0440\u0430\u0432\u043D\u0438\u0442\u044C \u0430\u0434\u0440\u0435\u0441\u0430 \u043F\u0435\u0440\u0435\u0434 \u0430\u0440\u0435\u043D\u0434\u043E\u0439. \u041E\u0442\u043C\u0435\u0442\u044C\u0442\u0435 \u0434\u043E\u043C \u043D\u0430 \u043A\u0430\u0440\u0442\u0435,\n    \u0447\u0442\u043E\u0431\u044B \u0443\u0437\u043D\u0430\u0442\u044C, \u043A\u0430\u043A\u0438\u0435 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u044B, \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0438 \u0438 \u043F\u0430\u0440\u043A\u0438 \u043D\u0430\u0445\u043E\u0434\u044F\u0442\u0441\u044F \u0440\u044F\u0434\u043E\u043C.\n    \u0415\u0441\u043B\u0438 \u043E\u0442\u043C\u0435\u0442\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443, Atlas \u043F\u043E\u043A\u0430\u0436\u0435\u0442 \u0440\u0430\u0441\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0434\u043E \u043D\u0435\u0451 \u043F\u043E \u043F\u0440\u044F\u043C\u043E\u0439.\n    \u0412 \u0440\u0430\u0441\u0448\u0438\u0440\u0435\u043D\u043D\u043E\u043C \u043E\u0442\u0447\u0451\u0442\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0440\u0435\u0439\u0442\u0438\u043D\u0433\u0438 \u0438 \u0441\u0432\u043E\u0434\u043A\u0430 \u043F\u043E \u0432\u044B\u0431\u043E\u0440\u043A\u0435 \u043E\u0442\u0437\u044B\u0432\u043E\u0432\n    \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445. \u0423\u043F\u043E\u043C\u0438\u043D\u0430\u043D\u0438\u044F \u0432 \u043E\u0442\u0437\u044B\u0432\u0430\u0445 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044E\u0442 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u043F\u0440\u043E\u0436\u0438\u0432\u0430\u043D\u0438\u044F \u0432 \u043A\u0432\u0430\u0440\u0442\u0438\u0440\u0435.</p>\n    <p>\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u0434\u0430\u043D\u043D\u044B\u0445: \u0441\u043A\u0440\u0430\u043F\u0435\u0440\u044B \u043A\u0430\u0440\u0442 (\u0441\u0435\u0440\u0432\u0438\u0441 Apify) \u0438 \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435\n    OpenStreetMap. \u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u043A\u0430\u0440\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u0447\u0435\u0441\u043A\u0438\u043C \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C, \u043D\u0435 \u0437\u0430\u043C\u0435\u043D\u044F\u0435\u0442\n    \u043E\u0444\u0438\u0446\u0438\u0430\u043B\u044C\u043D\u044B\u0435 \u0441\u043F\u0440\u0430\u0432\u043E\u0447\u043D\u0438\u043A\u0438 \u0438 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442 \u044E\u0440\u0438\u0434\u0438\u0447\u0435\u0441\u043A\u0438 \u0437\u043D\u0430\u0447\u0438\u043C\u044B\u0435 \u0441\u0432\u0435\u0434\u0435\u043D\u0438\u044F\n    \u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0439.</p>\n\n    <h2>2. \u0410\u043A\u043A\u0430\u0443\u043D\u0442</h2>\n    <p>\u0414\u043B\u044F \u043E\u043F\u043B\u0430\u0442\u044B, \u043F\u043B\u0430\u0442\u043D\u043E\u0433\u043E \u0440\u0430\u0437\u0431\u043E\u0440\u0430 \u0438 \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0430\u043D\u0430\u043B\u0438\u0437\u043E\u0432 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 \u0432\u043D\u0435\u0448\u043D\u0438\u0439 \u0441\u0435\u0440\u0432\u0438\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438.\n    \u0412\u044B \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442\u0435 \u0437\u0430 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F, \u0441\u043E\u0432\u0435\u0440\u0448\u0451\u043D\u043D\u044B\u0435 \u043F\u043E\u0434 \u0432\u0430\u0448\u0438\u043C\n    \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u043C. \u041E\u0434\u0438\u043D \u0447\u0435\u043B\u043E\u0432\u0435\u043A \u043C\u043E\u0436\u0435\u0442 \u0438\u043C\u0435\u0442\u044C \u043E\u0434\u0438\u043D \u0430\u043A\u043A\u0430\u0443\u043D\u0442; \u043F\u0435\u0440\u0435\u0434\u0430\u0432\u0430\u0442\u044C \u0435\u0433\u043E \u0442\u0440\u0435\u0442\u044C\u0438\u043C\n    \u043B\u0438\u0446\u0430\u043C \u043D\u0435\u043B\u044C\u0437\u044F.</p>\n\n    <h2>3. \u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u043E\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435</h2>\n    <ul>\n        <li>\u0410\u043D\u0430\u043B\u0438\u0437 \u0440\u0430\u0439\u043E\u043D\u043E\u0432 \u0434\u043B\u044F \u043B\u0438\u0447\u043D\u044B\u0445 \u0437\u0430\u0434\u0430\u0447, \u0438\u0441\u0441\u043B\u0435\u0434\u043E\u0432\u0430\u043D\u0438\u0439, \u043E\u0446\u0435\u043D\u043A\u0438 \u043B\u043E\u043A\u0430\u0446\u0438\u0438 \u0434\u043B\u044F \u0431\u0438\u0437\u043D\u0435\u0441\u0430.</li>\n        <li>\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u0435 \u0432\u044B\u0433\u0440\u0443\u0437\u043E\u043A \u0438 \u043E\u0442\u0447\u0451\u0442\u043E\u0432 \u0441\u043E \u0441\u0441\u044B\u043B\u043A\u043E\u0439 \u043D\u0430 \u0441\u0435\u0440\u0432\u0438\u0441.</li>\n    </ul>\n    <p>\u0417\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E: \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E \u0432\u044B\u0433\u0440\u0443\u0436\u0430\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0435 \u0432 \u043E\u0431\u0445\u043E\u0434 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430,\n    \u0441\u043E\u0437\u0434\u0430\u0432\u0430\u0442\u044C \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0445 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u0432 \u0434\u043B\u044F \u043E\u0431\u0445\u043E\u0434\u0430 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0439, \u043F\u0435\u0440\u0435\u043F\u0440\u043E\u0434\u0430\u0432\u0430\u0442\u044C\n    \u0434\u043E\u0441\u0442\u0443\u043F, \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u0441\u0435\u0440\u0432\u0438\u0441 \u0434\u043B\u044F \u043C\u0430\u0441\u0441\u043E\u0432\u043E\u0433\u043E \u0441\u0431\u043E\u0440\u0430 \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u043B\u044C\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445,\n    \u043F\u044B\u0442\u0430\u0442\u044C\u0441\u044F \u043D\u0430\u0440\u0443\u0448\u0438\u0442\u044C \u0440\u0430\u0431\u043E\u0442\u0443 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u0438\u043B\u0438 \u043E\u0431\u043E\u0439\u0442\u0438 \u043B\u0438\u043C\u0438\u0442\u044B.</p>\n\n    <h2>4. \u041B\u0438\u043C\u0438\u0442\u044B \u0438 \u043F\u043B\u0430\u0442\u043D\u044B\u0435 \u0444\u0443\u043D\u043A\u0446\u0438\u0438</h2>\n    <p>\u0411\u0430\u0437\u043E\u0432\u044B\u0435 \u043E\u0431\u0437\u043E\u0440\u044B Explorer \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B. Single \u0432\u043A\u043B\u044E\u0447\u0430\u0435\u0442 \u043E\u0434\u0438\u043D \u0440\u0430\u0437\u0431\u043E\u0440 \u0437\u0430 \u20AC4,99,\n    Compare \u2014 \u0442\u0440\u0438 \u0437\u0430 \u20AC9,79, Relocation \u2014 \u0441\u0435\u043C\u044C \u0437\u0430 \u20AC19,49. \u041F\u043E\u0434\u043F\u0438\u0441\u043A\u0438 \u043D\u0435\u0442.\n    \u0414\u043E \u043E\u043F\u043B\u0430\u0442\u044B \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u0435 \u043D\u043E\u043C\u0435\u0440 \u043F\u043E\u043A\u0443\u043F\u0430\u0442\u0435\u043B\u044F \u0432 \u0440\u0430\u0437\u0434\u0435\u043B\u0435 \xAB\u0422\u0430\u0440\u0438\u0444\u044B\xBB. \u041F\u0440\u0438 \u0432\u044B\u0434\u0430\u0447\u0435 \u043A\u043E\u0434 \u043F\u0430\u043A\u0435\u0442\u0430 \u043F\u0440\u0438\u0432\u044F\u0437\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u043A \u0432\u0430\u0448\u0435\u043C\u0443 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0443.\n    \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0430\u0434\u0440\u0435\u0441\u0430, \u0440\u0430\u0434\u0438\u0443\u0441\u0430, \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0439 \u0438\u043B\u0438 \u0440\u0435\u0436\u0438\u043C\u0430 \u043E\u0442\u0437\u044B\u0432\u043E\u0432 \u043F\u0440\u0438 \u043D\u043E\u0432\u043E\u043C \u0437\u0430\u043F\u0443\u0441\u043A\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u0443\u0435\u0442 \u0435\u0449\u0451 \u043E\u0434\u0438\u043D \u0430\u043D\u0430\u043B\u0438\u0437.\n    \u041A\u0430\u0436\u0434\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u0432\u043A\u043B\u044E\u0447\u0430\u0435\u0442 PDF \u0438 \u0434\u0432\u0430 \u0432\u043E\u043F\u0440\u043E\u0441\u0430 \u0432 \u0442\u0435\u0447\u0435\u043D\u0438\u0435 \u0447\u0430\u0441\u0430. \u0412 Compare \u0438 Relocation\n    \u043C\u043E\u0436\u043D\u043E \u0441\u0440\u0430\u0432\u043D\u0438\u0432\u0430\u0442\u044C \u043A\u0432\u0430\u0440\u0442\u0438\u0440\u044B \u0432 \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u0432\u043A\u043B\u0430\u0434\u043A\u0435.</p>\n\n    <h2>5. \u0422\u043E\u0447\u043D\u043E\u0441\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0445</h2>\n    <p>\u0421\u0432\u0435\u0434\u0435\u043D\u0438\u044F \u043E \u0437\u0430\u0432\u0435\u0434\u0435\u043D\u0438\u044F\u0445 \u043C\u0435\u043D\u044F\u044E\u0442\u0441\u044F \u043F\u043E\u0441\u0442\u043E\u044F\u043D\u043D\u043E: \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u0438 \u043E\u0442\u043A\u0440\u044B\u0432\u0430\u044E\u0442\u0441\u044F,\n    \u0437\u0430\u043A\u0440\u044B\u0432\u0430\u044E\u0442\u0441\u044F, \u043C\u0435\u043D\u044F\u044E\u0442 \u0447\u0430\u0441\u044B \u0440\u0430\u0431\u043E\u0442\u044B. \u0414\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043C\u0435\u0447\u0435\u043D\u044B \u0432\u043E\u0437\u0440\u0430\u0441\u0442\u043E\u043C (\u0441\u043A\u043E\u043B\u044C\u043A\u043E \u0432\u0440\u0435\u043C\u0435\u043D\u0438\n    \u043F\u0440\u043E\u0448\u043B\u043E \u0441 \u043C\u043E\u043C\u0435\u043D\u0442\u0430 \u0441\u0431\u043E\u0440\u0430), \u043D\u043E \u043D\u0435 \u0433\u0430\u0440\u0430\u043D\u0442\u0438\u0440\u0443\u0435\u0442\u0441\u044F \u0438\u0445 \u043F\u043E\u043B\u043D\u043E\u0442\u0430 \u0438 \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C.\n    \u0420\u0435\u0448\u0435\u043D\u0438\u044F, \u0432\u043B\u0438\u044F\u044E\u0449\u0438\u0435 \u043D\u0430 \u0434\u0435\u043D\u044C\u0433\u0438, \u0437\u0434\u043E\u0440\u043E\u0432\u044C\u0435 \u0438\u043B\u0438 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u044C, \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0439\u0442\u0435 \u043D\u0430\n    \u043E\u0441\u043D\u043E\u0432\u0430\u043D\u0438\u0438 \u043F\u0435\u0440\u0432\u0438\u0447\u043D\u044B\u0445 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432.</p>\n\n    <h2>6. \u0418\u043D\u0442\u0435\u043B\u043B\u0435\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u0430\u044F \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u044C</h2>\n    <p>\u0418\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441, \u0442\u0435\u043A\u0441\u0442\u044B \u0438 \u043A\u043E\u0434 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u043F\u0440\u0438\u043D\u0430\u0434\u043B\u0435\u0436\u0430\u0442 \u0435\u0433\u043E \u0430\u0432\u0442\u043E\u0440\u0443. \u0414\u0430\u043D\u043D\u044B\u0435 \u043E\u0431\n    \u043E\u0440\u0433\u0430\u043D\u0438\u0437\u0430\u0446\u0438\u044F\u0445 \u043E\u0441\u0442\u0430\u044E\u0442\u0441\u044F \u0443 \u0438\u0445 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u0438 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u044E\u0442\u0441\u044F \u0432 \u0440\u0430\u043C\u043A\u0430\u0445 \u0438\u0445 \u0443\u0441\u043B\u043E\u0432\u0438\u0439.\n    \u041E\u0442\u0447\u0451\u0442\u044B, \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u0432\u044B \u0441\u0444\u043E\u0440\u043C\u0438\u0440\u043E\u0432\u0430\u043B\u0438, \u0432\u044B \u043C\u043E\u0436\u0435\u0442\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u043E.</p>\n\n    <h2>7. \u041E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0441\u0442\u0438</h2>\n    <p>\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0440\u0435\u0434\u043E\u0441\u0442\u0430\u0432\u043B\u044F\u0435\u0442\u0441\u044F \xAB\u043A\u0430\u043A \u0435\u0441\u0442\u044C\xBB. \u0412 \u043F\u0440\u0435\u0434\u0435\u043B\u0430\u0445, \u0434\u043E\u043F\u0443\u0441\u043A\u0430\u0435\u043C\u044B\u0445 \u0437\u0430\u043A\u043E\u043D\u043E\u043C,\n    \u0430\u0432\u0442\u043E\u0440 \u043D\u0435 \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u0437\u0430 \u0443\u043F\u0443\u0449\u0435\u043D\u043D\u0443\u044E \u0432\u044B\u0433\u043E\u0434\u0443, \u0443\u0431\u044B\u0442\u043A\u0438 \u0438\u043B\u0438 \u0440\u0435\u0448\u0435\u043D\u0438\u044F, \u043F\u0440\u0438\u043D\u044F\u0442\u044B\u0435 \u043D\u0430\n    \u043E\u0441\u043D\u043E\u0432\u0430\u043D\u0438\u0438 \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445, \u0430 \u0442\u0430\u043A\u0436\u0435 \u0437\u0430 \u043F\u0435\u0440\u0435\u0440\u044B\u0432\u044B \u0432 \u0440\u0430\u0431\u043E\u0442\u0435 \u0438\u0437-\u0437\u0430 \u0441\u0431\u043E\u0435\u0432\n    \u0443 \u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u043E\u0432 \u0434\u0430\u043D\u043D\u044B\u0445, \u0445\u043E\u0441\u0442\u0438\u043D\u0433\u0430 \u0438\u043B\u0438 \u0441\u0435\u0442\u0438.</p>\n\n    <h2>8. \u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0443\u0441\u043B\u043E\u0432\u0438\u0439</h2>\n    <p>\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u043C\u043E\u0433\u0443\u0442 \u043E\u0431\u043D\u043E\u0432\u043B\u044F\u0442\u044C\u0441\u044F. \u0414\u0430\u0442\u0430 \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0432 \u043D\u0430\u0447\u0430\u043B\u0435 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430.\n    \u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C\u0441\u044F \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C \u043F\u043E\u0441\u043B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0439, \u0432\u044B \u043F\u0440\u0438\u043D\u0438\u043C\u0430\u0435\u0442\u0435 \u043D\u043E\u0432\u0443\u044E\n    \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u044E.</p>\n\n    <h2>9. \u041A\u043E\u043D\u0442\u0430\u043A\u0442\u044B</h2>\n    <p>\u0412\u043E\u043F\u0440\u043E\u0441\u044B \u043F\u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u0430 \u0438 \u043F\u043E \u044D\u0442\u0438\u043C \u0443\u0441\u043B\u043E\u0432\u0438\u044F\u043C: Telegram\n    <a href="https://t.me/olekksiy" target="_blank" rel="noopener">@olekksiy</a>.</p>\n\n    <div class="doc-footer">\n        <a href="/terms.html">\u0423\u0441\u043B\u043E\u0432\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u0438\u044F</a>\n        <a href="/privacy.html">\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438</a>\n        <a href="/">\u041A\u0430\u0440\u0442\u0430</a>\n    </div>\n</div>\n</body>\n</html>\n',
    "type": "text/html; charset=utf-8",
    "encoding": "utf8"
  },
  "vendor/chart.umd.js": {
    "body": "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",
    "type": "text/javascript; charset=utf-8",
    "encoding": "base64",
    "inflated": true
  },
  "vendor/fonts/ibm-plex-mono-cyrillic-400-normal.woff2": {
    "body": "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",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/ibm-plex-mono-cyrillic-500-normal.woff2": {
    "body": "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",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/ibm-plex-mono-latin-400-normal.woff2": {
    "body": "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",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/ibm-plex-mono-latin-500-normal.woff2": {
    "body": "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",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/stix-two-text-cyrillic-400-normal.woff2": {
    "body": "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",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/stix-two-text-cyrillic-500-normal.woff2": {
    "body": "d09GMgABAAAAACcUABAAAAAAUBAAACazAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGkIbokQcgVQGYD9TVEFURACBKBEICuls1GELgg4AATYCJAOEGAQgBYUaByAMBxthQyXjmCluByAVpTlHFOWKFEZRNflb/P/HBClylOa5pjN44RCuu3QlJEzqIsIiBlFZXS92VkRt3SWXcsDjEA69js+PtiHoMu1a9+/jW2PHdY2LWeWym/NFy6F1slfP949pYXa7pkCZigE4Zm+zxWHDMQ3KdMwZOM5HzYX/7/fjt/Y+98k3gSwmyUybhqbTqQxdI57JNDwRmskZIt1qEkJLOgRS2mTSNq1Q6hEIoYVapQpdiA2Vrp6cgIqloWKpWPqf2M+reo3zLchhqeXfQbq1iDcSdIke/+Dfs7O/v7Z6TzyQxJPwAwcUhRG1D63FnN/9t6mSs0l2kPEgBFvx7ZmyOisgGEJcwm/fWDBr2BLom7uvFiTSlVbtu8u822jA1q5KNYah+43j3wfA4NSBMUg/69DTNxv8vnuypAAWmmGhAaKKFwnQgU1eTl4mJ5NJeTKJVCqVSCXSBgQQ4Px/S006f//JWUkp2lNqu9YBSW0A5wjZnRlrNPpaS5ZsP6/WVUqTfa3YTl3piktKaSjsgkpzWisozDmWwNJRWN4BEpgXwEJpUOkA08Dztkyp3xXulQEyc6ABS4V8bnZd3v0rMPpagEZGKR21hlgIKhVGAajz6GbhEqH99DEJEkTk3vaEP911NSIkpIkTCRHpa8c7TS+Va5fgIbPlUJ57bRmb78YHqUSO8Esi8FBpeopBwj0JPgJcENMFjrlJOL4F6KZh5DzCLXB6XaODCIEGzbrohbBytSMD9J7YOuvAojOzilqw9GJ1SgNYCfnCKWcD6Or5h98/sMDs1+9O9xMCjwd41ssBATo4IoERbFiDXa99sBX2wtFWEIIL2VEZ5z3BhPWfcFobfcs65JPWci/vud2LAFmYbXDFcwyg4DEGjxvEo7vgDglc/WinR207Brdt2aOzJq4V3+Y8s6UZdomU5vqKyOH8q5GO9c2celftNuQzRxlmH3vCb+292RWabcejWK2rnSjQ0zTnp81YHYq7KR6Ev0pwlRRPyuK4UG1xbPmvakopLcl9nXO1I/lkmKQWi09xJn4LJ56dD77yUvBdNRAAtObr5AYZIGmHVlVyNbcyP0OGRLL+ynqtHVkGPVc2lGipaBLlhRGvfpHeK6JrJyNL1KCKrpq3Rr6uIOiOQrR6E2F/m6APOW8ip6zRvYyrrG6mslE8CQyaooPzl7FXKsjw5njnx2fcy/5/f90ModYZLZ478tLxtz747Jt+g3qYEx8ZwGdzuHyBUDQ/W6x2+8MJovUZjQcwlZVkeXZfnIe/ub0//N2/4PexIBG2WI6nMJWb/zrv8rBvvfUf/0XofEVwo2tqbFq3aqmr7ha0tNXIpPVt9XGV/63P7iNvv+WPTPbCJiSlYrA/K1SkWEky5Ck2UR2nZm3mOGq+Re5Ybo2NpW23x6Es7btP+8Ufzht1bR737kdekM3r7+yugTKtde+A2ALgLbyrlxhaFodQS6FpjhMiw2ZjV4AVSdgSlopVIJpPEE6qyy6N1WyxItVEFQKX0Hal4yJwbaySKnzSwrh6iVcLm68stmlT+JIgFWTOsrW2UtfGVS0J0kMrQp3Wsex6LTBlNTiAtY4yWREhtJW6azmX6Cdg3cuJ1Dltp9UYC1NHYn1zCiVJDBlHXIW7aMVCw44DRCee8SKZq2bTWjehm6aooJKKW5UAuYqnymLQDJy6hQjdmgNpu/M1bxrNuwSN7WC1kCiCez8dVajXWKMVHixkPR5I4j1Io+hS9kpN22GwOoPIMuq/D3pKBwaYdD8qi3DWXHd14wNMtY0EeZLUWvejiEZhsdop8yGqCiItEaJDdJEx1N2/C43qRy5gyy5IcRes9MdDlKsSqlYdqwaNojhNZj8OGasZEXd2Iv52N8j7hv5YHScKTa1HsxYQECMdmbwQRBGmLFixvnFTOWBK8ux8C6rq77V2xNri5lOphkymFkrGBTktlq7EzWo8sJbo2gcaRJKqPEIpey1puXJbEKN8qEo0+rAXeNWgVuMBFng8eDvOt2lznHErsC5DkpOmxePMD7Uni7COTerCFIpwsX5KxLx2WI0vZKmGPr9U8OzoJBGix4eCxkNpiYF2n5pHayD8fOJz4fiVc/1SUADSKEuojkf+GOxQVAwUGC3Gm4fOyLZRtKrxMk9KxZQT72EFN29bK3inRFvLRUS5l4jWojVWTCxNSku35GgeFCxaSpStGKrUqNtc2yqtXeg09kifoSMycTp0BufhYuEKrqNtcluy2z/QavPcesES7ugB4gZWO2yF/WP8nM/5yiVOE20kK5FTWswacyBPoRV7lUDZyogqNetozbZWsUN69sGQEWMmtVLOEPOiMpkFbq07OTsQajsn+brwbbBN7QvMcf5xz93Cz9svaH/OPaHWUtHfbaExIQbAxZGnEe0fa6wEIomSSaTKIpcjl+aoog71vQ0qTGRUlWQ+rWhB//sN0q6LAQjKJHmCFqm4pb90qIFjgcGa20wBJaTWm+Q7I2oJXzr6kP1OXZy4gJ3QuvAssATZpJAFXf4YVda111qVhm1CBxCHbmzjraAOsPdQu/aPSCE/BHa3HQUcVLseoK8SuEEAIoHbb4xADwS3GNedufsASoqyXkyJt1xGIiSvKzT1E/iAretUfzTSskVIPD5CISiVBFGOUyuHMvixUB/PcV8+z8fe+4TfFqQgYss9lGMu5sTFnKhLnap0PzEGDdiC8XgPfbEfG/A3XISTcTbqcBZasRFzjI682YDhOIoRGIIfcDohMCbl+QrGnAjHInyJmBh1pBHQyXNdMRYBf9j4muc+TXLAjzgXr1AokC9gBJZhAPoZPlEeA41vAw6TAQh3SUOAROw23KKMUT+ghi72+Jn+nKKZlkREbZe0CknhhWfu2CqI4AnG9i0KxqIDU65PBsKJE/WNILyv/d4DDKQRYHkGgDmABf2XZFwHiusyZEyz+SAThEAITy4M4tdTC3JGwGhS4Ui3TEy0zEy1LHQ+Hj8I1uoNrgDfdg6ADZdr1GFM0mA7XlrnNw7YcYvLAacDJx7pT+nFJwJLw6MA7i4A9Nb9AEaBPy2Ap+EbNq547UzVlCvxn08Ow7kC3LdCYtky7g130ojXMdsAQCHEGXywCCwt9EOf3meIQCPoS3KZUPpH++ZXemZA6C+GklIivug+/vEAfwf+IgB8HgvJoxKfxM0/a3tOm/tx9fgDQSQcCfmi3sVqOVtv9ofj+XI97eDWPkdR0QfgOgBN4A4YeILhK9AdaANAYUFvYFAmngWo54HB53rk2GUvDXAINq7Fp+qJQiIdN7KrJVSTKgmJys9q5MBhNQAHsfYKV2t3uYNMSuBTSVK1hY10dIqIGsKXMBhhSOJLFpCpFDnVJKLTzcG+ZLLrH8h/PuRCKlfh6dQo7TI2g01nqC2WIBFNQGMLaIhA41P1ZG6ghODnRwukBchoPAqJrfBwyiXRIqFFzg+k03SmoIhPOp/K5lPFBCqfoiFxbH/YEAs1iCqVyrgEMrme3tCaHX0jhy5ziIB50WPonSZ0/fFRQ9+IDgDTgCG+OuZ42qDAu7s7MGj4prQu7jkOWZIGvYn+5av4dlK7tzR2AySP6YMyJA17ETv9y0qaRfxqsAyvrDJafzahb3ZCx4XZKxw7OiISA0R2dKxxtOccDy8G/LfNEApte424KGYPCqfK+99KdYQWtE8EsUnBBLf16Fic5tJkBC6uUejMQVmpJVY+LSxcT5NALVbE4UaM1Q06z8FO/20dTOaV4RdhwN5dvSbedbAJ7mKgwWmBTkxTL3H2qwYsFbSMUEYx+lGJQp4G5Xfdgmh59jQ7OXos1dbXXTdOylDYpqXj9IfomT33gnzPcp3j6sUyWUwyDouktpzz50+KDrKVtau7cesBNkfBpDrF1IpOheCsmrOw8KKxSmmssiMZ870XkADivo8c07HvZvQTXtm7cWoJSWMCIHlNKmR19oFOkZqcG1cyEXr+XdOicCQjCm6luQE/Mrh7wEF7xewNRCnQE83wSlh4K31cAG055qGhvf4qbUkSLQsLO6dLcczyJ8vL+sAWtBuX6dPf+kVMJVcfbBOmZ58XRTyhjrGugHWeNUboMUcIApmTee1mZ8BJzj+KODcUw4umAbKUZtOz1k5hQPNw7wQKYL9fJzSejyTrsTGxMAdviz3PSK5I+jC5T+Z0wr2/EMFxJxmHvcaa8/EeylI7u0iK/hC3S8ebkugJk9u4BxO+APsxCR7yNsuWDR+QYNymmpISuWw3SwfkDTfp2m3IJhO65ts5w31wZwQAHnIId01eccqMd7uAP1tI53BnqiRsEEiZG48t2cKyaNpJi9wQm2w4rKT2+zNibi8U5NstVYbNAMYuaYXeBmFniGoEUkJBrvNj1c1uP1+uag54SgRYnYWuwgAkIaGZlMlU3Mw1LR7dO1uYeiRsRIZEdnRBiY5QwdCNv/b9YOirveunaY9xeIECVyQisUaU0HuO8f7Yx3bPBk+vRha5Oqs/fudwgUCkNohC8BzMBja1ydOsJQMg12RPnKEIksxuHSS896AYMCIl7ho6U49SNUGfj00okcoJTbrposrVh3AgW2/jZq+WBD1bm/lmtcQ5204sTwM+iBbfFLTcC9rUiEGZnCXXO58PmlUveYvBHNZcrW3xRzB6NYnb8v0mr7N+Kquz37jMbjMQye1HUHRJnTNS70QCa0uQX/dZSMZtJ6fZ0QARUV5Q/UVg+3LQe6htVAJBmF4bN1GCXIkGm6Msv0RJP6hzskj6DcSSulazcfUrKwfOykZn1Lz+q6CCmNQSbFX+zsWUsaDSv+yfnNUu17s87ToZOSuOcWHGyddFdKUo9f/M9bABolIPbtWw7bbZcRAzPrCusUuPeceYR4cc9MX0gIdlFnIsX4YZx7pNMuHDKLTmEdfcIRhOd8R4TwlHoosdDq3iUgEWJo1eC2NJX7dTSmA+LYN9oQjXJeZqedZ9nZ+1L6LyobshpxYAo/2xGtaLoBMqlJTjBh60/DsPhMBSiS8tmUcF1yBvLbJSjVQ/f3LBZqrf0iFEVdVRa1gFY0DnfFOgM2g858z7pWhVGvbj8Xd48kGkm6GQ/Nn+6cZynPym7lBDyfKTvCupgEss5bDeXnvbPdyiR+8IckB2CgdztlPHH4lfSLCPaBcZdqEWLEeJOcbNK+jgiDAzuVPMzCu6z6N26IU7km+9ok/CuO35U44wshyK3tkSIabMOCx1m8psAYZNDMP4TwnRcBZtJcFcj2CP4dgJnl2jLGJqum8x2UqM296wPkzOgAyCWQz0HhTBdPlqSj6U9aAobWMj3CsuO8mHnmKYqGy+2kTn3igixMmj/KRG+zNc+3biGIr4vYHXuKiqafW16FER49SZjYde72NQzQOnuZSggpj9qt8qHmImnD8167Ux58ifGdILrtECLFzzXUpx7dSop3Zj2qSCzu6032CTWveiF0uA3WNx1N/1cpiJLJV4a/HeELn3wkOXt246fO1WjVbyYR6uSn4yw/Xj0G0R7DS0451D4nSC+pGopE+/jlLGWayffnV0uuXvp0CFSEMEO55SqDwud2RzPO8jUyQdpwSdtPr3oWnAgDV3YdXowFU1jiqEBITwYqMiRx62UwlNLqq6XVrca8DSuEDWfcMlmfIo3Oge0Pcq1VIxlHuMKUJlPDySIQYA6/ZNYSzB0ZELxurgX0V5D2+42edJkFZdDomnjKojqkIgpGU3jovZGuSWGcc0BVXWsrJyxTgrpRd1Ou8wD/nK8Z7JmgMo6k+7DNl2peI6QCwY3HIaQqVeom/jA8bmb2MxyIPa98tEL8suGISz5teuTjhjhIe9phe5/1u5FVagfrzqzX1NrS2TM3JrghCwT+sA3W8AjGlb/c4RUnz3sB7zqBslRhmUr7IJpP8eWrcOH4fGkE/ANx/v//6+v728/5A/h7tpt9KumTGuIt/bzcemC5lm0Kxj0fs3erM2e5ntYYUOhzFdaLZaNDDu+SeSGIxdRjz6+aiLn8PuslNWyZEAUW8nMUgdc+V5FbVsl0b2VHV1yAyq7xfJm8P0zy9AKxJhfaPYUuxiD4ZQXo1UF2WMSokaIWxNklpsQVkdeZsx+L3nYX0wxeGrjvIGOGPg2/CsR1EhUeHZlH2ghljdkxW9smRSxsplSSV+N6wU6qF69EhOn1Cen1hZu3RuacDMiUH2mDLz7uVn4yIr5MCOkHz+G85q+eVWJWK7bpdP2ngrdMG7geHpB0z2QKZ699hQR2oLsJFat47JQKoWaVp2aroUvZ1apEO6zjWKTaGbFGuadEiP9J09WJd6Z58W6ZG2b0B9MPSgZqhPA1J0SLtgSN21DPrNdZ29ioc7tEANWkniQamQs4bFLHty9TVVIPDvcYb7DSNT1bRLUW/hW6VWMiC/RMrW0+Z2+S8NGLp77qHb2YcXkaTokmxAcrdQgvhIUXhYstn1Nl95j+fabR6plwEnuWJRqmNlbWXiyoXpFRULUxOWVNQ41i7MKtWWly5bmW/qyLOFFVSv+K6vbD3IMyKsfrtqk+75HyXdmEe1S7BIc4g6KV5f5G2iWzZtVr7/XWOSWWxsSUSwLc6eQt3w8qnjAEikSDwuy+hR2hgrRy8t+yzVjMappi5PMOniAvwtMbmyILXgGpn0OVzoek7CzLQ7ooGlViNbYlNk4CJlxTBSGxKQWqr8xvyXkES6CUbMSN07ph0LDqicuVVGHA5xH5ZtnZkdGDSmPbdGDTZoxZ6iWXT6+fDgAg1j4HbDmUSElIjEb2FQ0NYloRXgBL1rm3EY3hN3kL92qXeM9MkbBiLo1EElerXwiI5WvuDAEyq5R4oeo5sLMsBa96CIEIsy5rCdHcXYposoUSmKtdwjLMZDPv9AijAgKzEu5YboHzq1YQg3m6lRLo8uGhqy8/fIZWwhW7G9mlK24DnYsjoJM9oSFMERBUGm6tgkv8lVEQ5HZpiWM8xizzt/fhsvMDg7IzeqLsl0CXzyjCgN8G9IyQipL/MLy6pswtdGup93+2au2N+UnWlTZEVhKizK+ib5X+av94D3eyj+t51PEzewiDeBeC5PMUOw8PNPC5Fv4fEkApE3j8cE1EeW9wqflT4+04R2LwnFkbJQTOCRvQCax8PupKgmphoJS3wFtr2YSGj+vyQLcPOsb26fFetfXxkWWzetrSEzwDkxKEIlV7DykgpC6sP8Q0oKJ4dVA/QvHerXqh4IfuEQU4H4W54kgxAbp9Ga4vyUZfbM4OayiFABr4jQBl8OKPDjxm+Kqgr8002yaTdx3x3PBN34fZAafypA9gz6Umj3fl71syI8J9KOeXvg3bj4AUi3L9WiQaGwavcvn30wIymFrdeIA1xiwJu7kBtPIc8Kyp7/v/Fqjx07fOBDkY7lvqmEP/jpur/wqSBetAtyXXs7175jJNSse0/wVLAf1jjnj1CP5/9LJvFZop2QEwBSHsEdQvZhb+63FNrbiwwybf73/ZbixTz4QCxuoRCXxxf9fcO9iMUUEGhX2HAvFA7v2rhMEB9cFKkBjDdQcU95MEmbxOf9ySTjgbhPKOsa0A50u0xLUGu1znNEu3Q3tlcH30L0ZytnNUaMjFXws3WfOQOPIfB6Zz6UD/OCzPfmcr34Aq++wXsIYQrxr4oL2Oyhap3rWwqah/3WVHFqwEMPVfRAmS8gDlsmdtZyQIMKp+DNF8xSH2dRF4E9H+8Uz4vDxTvx1F6fZmsBSNIg1cCvqkXY5QUq9CPSLjyi6NGODqiQBslnXNFdlV5XHWlRghQMqcu+NTsV39dj6Cvme0X5jBXBHc/6nfyuqRXJhd3lK9SCHeRRfWKxNcl7ZB/HC+SbETbpqHwh3h/d1+7nFb3c6D9CJv2rePhcAxQnZfjH619FtjyW5wpqmXXEEgl3V4ICMZBi9VfRQdXMkQ7Xh3JqAjdtUBYp6+Omxm52CzbtATGMVeJl5i7wn2EEs6dfwmxBE66lu4VzbCcO/MOg8BPp3H6mlCyWQUJiHSN6ryZxi6K3SYcUSFfSq9iSqB1kRNclEqBM/EXKbOLRE/kU+s0DJzi2cLeyE8ETsOh7lZV0dBRFGgtUCdMvLuShg6rVC9VIgTStO9UHxbzBi9NVCcYCwCTHd1oVkd/n5iv9sUjfOZqIQnshN9DL4vA9YjIH2cKi4wrImVLcmLAR/8HBjwydAAMjjdj9NwGVhP/ezaGoTcqYaE26D0jVIW3f6myR0sE+6z9OJiFkqvvJVk0eaFYNtROme9VbhzR5LqHTSH/3KEGyBKmSZym7sBaDBiGkSe1VbMmELat3tyQyI2RispTZyZdxGK+bZ3ZzbTq3tGNhOnXspXmVEJ2yTAXqXyPtfM1Bzc4WFYghqe7zffq59Fl1NPrlm8/Z5cxpnlP0mjN+iI4Ce83bpD+tUSEDwnresB5uxkVQvmPO5jV5DsZZwTaaViLy/ZvlfX2EzlJ8bJm0pJhu861/unWc6csQoatIfF5mc87mTQ7MSwzsxRmqL64625QiRr5Iep3BcIt1LANubiqk6juPzsDrPSqkRuq+U6JfRPt7VccaiIWE2YH2qviY6MrZIYUurAzXCXl5E3Jqdxk8XiWp5TnROcXF6W6sAvwcP3tZrCO6zlsCoydlzrOWyNkI++4df0DOHJAhLVK3b5XcQ49FmxvVSIuwXXck21XzT3eA2X5I++eYZhuensEyRScrYZyuVDXrqxR5IAmtR51q6/Rnx3jq9ip6rSokR4amFkWXavVCDWC8QLq+IfM9cgOSIZW1RTH2dkzRa1QiH4QZ6xSjb0Z3QZ3W2zI5KB9HBP2UnJrASRtURNBgL0ItrIW93HCNkVb0+P36W4LU6cvNpyMDJ85YJvP4/gRSDX4v3ZDq5GdWa42plglzypaqBTOenNU7CqwJPqcbOeAHECcO34Vk2wY1yHDGfp2wJI2fVqk1TNdVtlDNzx3f8bhyrHG+6zs4L27mqXVI23pU06XY1bC4TZ6ogCBAcMImpzCrTmvOd5ftYlf0jh/qRNa+RRz6TaAklrakVM9b2WCwR5YaLVPLZZcdZem0UjnhjrjlHoXcb2P4F/TaUvomVSesX5TfaEs3pIFh8rL1h7ZVJSztSSkq+y41bklFTdzanqxzZE1bBVrW+1NgkLTuoGZ1n6YGFE9YtjLf2JFlCw7KitJ3FPQVrwcHj0rQnuD4h4qod2qXHBumibZExMV1CFM+ixWFe/lblb/ly5ASqdf8qtytFx689KBqoyzpAFtNvUGnJCeEh/nrI5L46ex2zMFD3KgehfufaPIGMElBTyFrO5Odd4Djzf6HbNXG2lMThMFnDSNI3zGgvBJQq4w4q/th2eYZWYFRroUJXtqyxtKCIInjpJ0JaomVvekxKyc2ZaxYmlDs94+VTLnYKr4ro5WWpyfUV/X3V/hNKTHZouv13fNmdSYJbKmGVDD7stjJIiV+eY8gZc995QrF2wEFUiFlw1b5bek96eEijH261QO/yJeof1ujxqW8+RIhs5ri3SB9NbubnIKOKRVJRXPLZgEMKVPX6/4aDPuvtVsAfxX5rN4xwepg7evggH9AiqbZ3WSjZeN96RpXErY6nYKOqWVJhd9OoPwda1ij2W85pBlq1cz1FKwk/aJPKIpI9P3B04v+D/hRrjrwgO/+a/UAGUx1WLwcRRvy1LOoCLkg9LRFkxBmtrAfjm9V9hiUwN2zdtrAxgLlzHhHuXpNBM3qHSNwcccTzWvtjICYOL6fzTNyoifHXvpNeHh+gKkqIfObhmq/GigVZsQ7hDnRIpQhyIgtCakFKgoUjq7mcwTzL4vgh4n5QRbTj1zCoW171REVYZ1yYSVTpWbniwIOjyxSzNthjPhsUEdFerAAH0DNDg1N2PIbhPNdDkgO5TcrkhI0H0wA2yvDX4xYVHzoNIr3zSZly1grORI4BGXjVrEn8iuWEy7JtntHz/7ydFle6+MIW0649m0rsNG7sRaweq3o9GGwPkZl/fmZi53YXpxBJn3iUVkzmcxAIkN+f7juQqDU3MBrPc6DtyDveB+vwSLF7rTseM/yehTLZM5kUdSfSOSMxknELJf//6y2BqwHP+8TrWXIo2RW3WAgjT9T2HaED29DwfY24UweLXBQKLfKo8AfniET9GvLjkfylQLqHWSwKwOgnhsy4odtMvrpI3aLcOs5dvyyKf7J+SFB4nHeWUJgXLCfPP2UjQrIL6D6PxiPN39UBJ9DwW8zBQ/xN15JnUr4DPIf7BYxsV8w+BRi32L38DeeC5djgPIcikbbhBRe/R9w9b5Ex1t5DX4y7E7d8HsO45M0Jo03CcXW2M61sxh2ETYY8jCdOzJ/E4JID2kjj72CwTpEpzqXH/OKpyS6WX3kQj3cCJVnoEm0VA1fQvUmUaFTQ+/gTS0Iqgfnz0D4sV/qyV/9QARPLo4h9MUcgapfVFxZtw6+gHBHDYfnsrFZtKPJFS/d8FAAqK8hvLJGSBK1jSFIHuEfDYLK8UpB0XExfAUlT4oEHqIFDyH5KMTDRaIZ4zNEDWfhrwONH08KhxtEsf+NvftJLlDscRLGItnKyr0i1x2nbh9W0cJ53TJJLDzJhuDDvzixaZ1qGaH0gSw8MUYyKTRR35AaYpY+MLlsFLYwKFYg6oZSEgE1y0yJQepaEK/zzlHH2lRGydlIwnLBKbWUMu5jWVvgvWqrSLSRmRtipBfW+UkraLkBobSCMglkV3pPGQMJez3zVZ5MZq+B/PvnhFABZfANlN+RIRGT2caKFkH5ZiV8AVWHEEJ+xTJAfy2S5jWowf8R5YWF3a+D6XyJGl6HCjFMUOssPoF1zYKkNSL4TAGGpwlCuvj3zwrFLMZ7CMWHZJJn513MKkMSxSIxHINojkwsljJLfKJFYvkcCbzP9BOTYgdUwPxin/SId/TkL+xFhHAC6xh9BYpDzNDSdxGh6BQ5KH0OdbVYolC2vWqdyHV7LhQ/6BWW3SjlxmSIW5TWCke7QlAQpPSP0JmpTetPn4aA9BSPGJGefnsa/4WTHZ0uLhi/3DFTwXNwvGtmCu52BD5XvITwbIuIKCz6HUFSEI0vsPtVn4WA/opYF93JicnkvYuJnoXaX35YDeCSZ2S2/1f5n1ECQ2xYbpnVO+8bs8UWRIwVuWzm5bhsWelnLTH7V6fHG52lEcZ7v2p+BULP2smdbXb/mvKw6OoprU2p/s7ykHTPN47okB7jbYKqLlXXNPqBuwK9gMyNlZdYFFgfagkuLmkMqwKbh0RAuZexMTrR5c5wqdJ4qNg74AnSbEAS4bH3n/AjFN9vEUxn+Fauzf6IpU7/W3SwiUcOn4/5JWsg8TDBw93C5ayvld/Fb5C67r38JnCuo0kv2KwdPr7L+dN8YRF9xbfRnpW5KkGO4DF0XpXAt+Mrg/fLgwOwTyTvWq1d3e1SnqDVm/dyk90mGILcm9kNhpw0M/jaxpWGmurjkgMmVQcnpGV8o2Yd8WFNO3/zEh/75JMLYkqj0uxaG+/PqHCRjQsf/KX+Cxh+gx2+pCLWVxwUPtgp5PCvXOLDN5D3cAdPyHfzbWMHCLn8VWcF8CUUXtnOZfEWjEHoCtwLST5NQMPar/U3Bk2lIlEnL9c566D6EHS+SOPZM8V1SmuZo/YV1CwTFtSpaa3cKY6Qjn6DoECp9P+/hVqy7/QIPaGwtpqxxyF+PJNT+7KEG5MBZ2ER5Y7a57DCxljb7xmVu6AgUOkXobVQi/efuEEH43RlIjNMLk7hem/yoew7QXQ/ECaThh1wI504RfXdyGS3I3lYIhOMn1AkMaECpbGZm31op/4kexxMlMq1B90pJ05TfQ55c1IlCn2SD1jrHlIoFCeOf+Ki05prrn+ICYle8fWRMjP7+D7oG3yM4jvvh1EKe4xqI6RiUXM4f+6D4gQfdvfIKJl9hBpJSMZikpO5b3XupaJsu1+QgST0E/bkxGdmZsRl5sYnpGYkZGZm20QYLylcaldLi8KTFFEA7wZwANsjHggxOVAuRgPm4Bsm5AHoip4IkYguSCaKBEp9AV5MIeGQPLzcF+EVT/1JmnEeXkVuE3SLi3Ar0d1Vi2OeazGKBqQSfY558dl4NnoT8xlpxHoi3wXM9Pm4nyikH5KLuxgT4i5dmhr4KMS5eBdkIIe8WFgQ5+PeEXuCrNLsTl+Pafe5/fyKzEcJ/bCoXs0DwB5v642XIwV4v/sHOAaSY6fLBB4gLk3hb29DvvYhrwVZ+KKVwEXWW7cBDQ4BDu5pDC1jI1RcDQsHgfKVbqykWswICmubplGfHfkg/79brdVgTx9hfswXXhiNSPODXugu4nynH4P45uk4CY/L3im1GzUEO3Y3+fQxwL1NAH1FGH7LfW8RUbD8NuT5Vm2itIX9yIc8lLcBmujtOZA+XPQQQoAnBI+lZbnPqLy6+BfgAHj0Wu7BtmwCI/Rbi3d5AID32QEA8OF1dOqv439PxSggcu+ASf7GbtY1fGL+G+d0sI2s6y6E6FFcPAupN2FwK9IQItUUkDYB4i4838HgNJQGYIzroXkTOD1Hqj+BuoFYavjyzQFTgNgY3lqFXM+TXuVLZ+IjVd4G/D8ocBiewA/G9FK4A2TCbwMzogOKvwdg5tZGkqWIQ4Kk6+PdqP1Lzhg3ys1xEW6QOxCw6Kz86NtIjN5DuALkbXgWM+Kig/cU2gceslO61iEtYufOiiuPhmAlf8Fr0INRAGCMCjcgtlKYAm0z3IwZx/sUBtLwwkuZX96rvZGbDAQ6Dd8I3IZuM8hf/6dh2G6G390XROjAfO+z0N0Eb3N+Jbzt8a36/+IBhcfINlnvqkFvDYTIhRf5prcDoj8i1CcpjyII2BR4+Ul5Sw3BL9qGz1DURcSBFF0BzwAPiyMPTJhhX4phghcURwfQ3D2zFOaHvFy363RDZjNu6aFCNveyB3cArngCwGMAMQYHxj6NH4ZGx7gQ6d4uCWNcQcLGuCFV/Bgq/moYQ4erzTszIOtkPQ4gdK4/fgquoUuvhRsg6hZRJmk0g1O1SlWmgJgwYMCI9glMHiRjABU6HVacHG3f64aVnny9FE6na2ZUJuNZTS26iuS8IUzem6LRecHo069UzbPH5VI6yq5XT3/1lJYabxJUe7OJev2UJpwSn26SX6FZWyfSK1f9hVcvzejKc891SjiZ0GHEDKT06ABmQuTUpZRVN7vWQhZ3RNWGhoCXKy1VcRdOobL9U6NH0qn4dXTbuyEr6Ulm53AevIHsRJA6TrwSddYvk7Zh+/HkiDa7/GFm0Sf6Ovcxtg8AAAA=",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/stix-two-text-latin-400-normal.woff2": {
    "body": "d09GMgABAAAAADn0ABAAAAAAfkgAADmUAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGjobrjQchhIGYD9TVEFUSACEHhEICoGsNIGIXQuEMgABNgIkA4hgBCAFhHwHIAwHGydpRUdr2DgABLEMRFHBiouignNB9v8pQYshA7Tjza1EatUwh4ZWPUI19EV31IfQdtAlzWksy7AMi4cd46/T+FtoYsPkJ9/PvS8apwj/118j13GcPWfgOB81l4f/3x/fPvdDGECJanSS26xpcGjjTqRJxurTqDc8P7feiljm/3+dMDbYWDFqwIgcnVaeYmMUYvSF1ad4pVdh9SncqWfGnZ7qG/tpXsvJb+sGbsJN7SY0yQKSG8YmdjehgCwQ/yRD3PvXOeOrmtoaQ9AEYdeSHmdwAos+qu8PrGcfpCIa1jsR/4TaNUttrgN8ghP7n//fVueiW+fAJqA8nGlAxYnOvfddhzfFVHztfrX+Pn6NxCiijGxAE6dGzpmyrIyqay3ASvjzN/EkAX+ZTF4mk0glUjmpFL5SiUQigT+JtAD+J9fKr62wnY5HoczVHkIWOVk+wAUK/P827W3f1fgZA37RR1pgO9juBADLcNFp7ow08/T0DJLP7sizrCVZS4IF2c7ZkUb2Gckfdtm7CVdQIdr6ZAf9N0BU5vThokQok6JLCW0FBEVZ5YSgfq+zbNIlwhGJcV36/x/1KE0lXb+JiqRXJXAOYxXw70ao79s2g3FQF44wREomQWbOt94de+v02n1n8LuCMcF1hRBCDSJ1r/uri25WkgrugZSdXJNr136+SQZjrni59vdKE1TEQt8FLCkU0Mguee8J2OwVUOr13my2xWxDHGxygNKbIAp4vcqp4KEkwE54c54l99/49ZR8n9a9Cf1i2B5zyoBd82EdY9hiXbFioImoKJgZ0H/lYIDYYIsNzMui/Y+UKIoCis5goKo/Sn9dtl/9CCOHiEFiJbGEMo8YIi8mriDmkb8lVlJ1nzvup9lIPtrS8RCI39P+J4euQyzBNjdOKiH5QlVtKW4ldhPrKcfIL37tCcQ7F06avagJlFfEOdR71I3ECzeezNdd9QmbTCCBpZBm2tTYfIdUQjaMuUhDpDeUkjbiG01xauOph7hC35iQiGQm8RNSJwkhmUgzyJ2k1SSrEeh7FcACzBf6dioyxwN/yCIQ8Q+eTYxylPg+u6ZXxGTW6NZZ9Q5pjSrkwB/WZFIaDGYhObtRfv0Ip8suSh9q8tYxMNe9aohFTj2Te9MHfHrFwjgtXWUEuS3zjdKsma9Nni4CSUbzshrH6IlxyB4TK/cS9o9HMCtjtA4PneYMHIMpwSzMNEIppm/HM+EhOi/F1ziuqZhihPJx8u6/BwEAuur+3q60rOtyib7oWiJSH+7YI+lBhZkbnpPmr7HcPTLhcG+rxgmL6qnej5eS1tUHgQ4wmN1ba0x7Qzu0OOJhnYEzb4PX5q2Uw/32Axg62ugw93xUSPoAhF/DEFL3zW2o3DydyHOvm/NIfB5JIw9oZ3cOG7Cwcl1A9WDGQhUjG8SXuuNOB0A3Plcjkhw8vCbdO6UDJ4bfkr4eR3tk3GzePArlNY3GRziCq7jdrMfwer05Da2ycrfK5xTxgvKwMLlNjHSM6Hu8m6Gaqbchynrb+Jjj/VHV9AnC6yPvmPiBMeKR6rGJHqNwFMegKdhMptXKOwbZzI85wHQ1i+dxFK25OfZof6ZwScIqMztzCF6y7oYqpsn6SL3Em6G854JhQRqEJIFfVMQu3bRKL0fqZcmR4dOiZHSa8PCy4ph16Nt5DIoN5UItBCL652oCHxtl6DgeZW1n12ZX9x0yKBtybhDzB86BbxXVtZ/oOTSRr0HB3Mdm9/FijKpHrc60kFLGcDX+ltuBzRH3SdfFQnG/Oa0rNVdtzKpPiL0oWvAt+BZ8Gz4Pp7+0f5MHZ2/AuQW3/J7+QVkPy/nucfU2HMl59jruAs8JOAJ3qOr/nrsTH+HojrNSrcnf8NXtNjw8onKJws6D63jBVwgiHErVRpUJm5qgID7c4kokxVBtg7XsCYNbj87ZaPuq/e5APlIMhqO+eB9jQFrNd0/3uvseFLiRxG8SUynOykeLHlFSj+IeJUSpKxNRruIBk392N687WnCldPYOwBN5Jzl/KowoUowhxnrnILxDPnd44ch0tJQkPsVRglJlIspV3PNikBRWZIwxxphddJ2DDbun/0qCYhGAF8FTL6iRShP5gLDfyX8oc3fGPbnvQeJBRETEd7RrB4dkPespzsOPml8YQMAMAAAAICTkcPBBF7nB93ShO2OjhPYQd9099z14cZLV2xFHyXNU0KlqxNyK6JyT3mlk/h3eH965i+me+x50+VCFLXJj6bJEfenXu3oqDYtFks5cEJa1MTUvaJrBQSMEsjSJnxezrsLDwyv6/1+foCFQUIAcWChRYmEQkUWjYsJjE6CASbHIqUD0nESSuBh4+JkEpbJJly1eWFiSPIVcilXwqlIrTYseIWOMVWi8CYpNMUWpaaYp06tXxAYblNtsswqf+lSlLbaoss9+1Q76Sq0b7miHxoIRC8ikSqJIfSjoZmY2qZBwfohDtuICz9BaAS26heUoJUqZUp6ssGOwSrtYlT2iWgLUFB9XBy0ZBhYNxzBiGQaNYTAYBosRsBkFp3MMLh4SviJgVJCgG5uMJiONYWC7k3ESqtwhRpXUOYqbB5qX0fgYR7AzW7oMWJkMLcSwshhaNsPKYXhhFiuX4eQxRD5jKWB8hYyoSJA3i0WpTKI1WxqrVffMjDAazqQk0bgxFdpEk9HMtgjK4jYVw0abwDb7mNAnjYl8xqR2MshuBtkrIAuBmz6M6QiMZ5BxHWU8XzCur5nYN0ziGBM7Pq/EXQ+gOCblOCXp0HOlBPdrbwYhp0uhCXt9hlgUUUhIRG72465mYdBhKLjzUuiTMaIcKnS8qsAC5JLiHaDKqAPq/GLRCE9ZIQ5YDLbmYsFGNVgqSgMvJEJbhe/7K/g7TbyZk4F6h08JrsCRkcPQydOm8b1y5ZRyTrmUfQ3N787FN0I3PfAC/I/CRmnUBiVLl62kAoVw/zsXM5iS+78hu72Q9lC/jwYt5H08LTpTxP8cPVsj6cB/Pw8JPryL3APcATwDoivUrHdnBygbFCDcFCUGKmZEOocuo6vl1lZ5FPwIAOT6pdwdYCfE0O10K71O18P3AMTypMQqQIkCPDpVRDsF8gR6nOfjgOyDSLmSjLEQ6HEpWBDRfkbBdFCuuWzoHTwoF6QUQvoIeParRPY9J/ta0sqf4QmGYsSgYSMs68VgxSKh4+wn2M6m+qj+QVgTTDHNdJjEx10774cClBTQqCyH0jTKGKiiAJBl6+BTypVyKKEZogJQTw2sEkoEZmUr80JnzrsO3DuPvG7j6IIITspEMXkv5rv4pUp75N6UT3rhcOAPxwDwE4WKLzH1azEckPZNCWB6ftKxhCWdyxvdBfQAlPgAzHx/UqRjRD8W+s2m3mA5DT4B1FGAeD1LAB2hoaDEQANqZ9J1yI5Pwy0A8E/R4sDxazlgOqaIOAKkG7oNs9CRDzikigBtApUZNhVPNIUHTgwjh2XKVGvZpu/d3zjphvs+oF7Lny/nx7ky157QojPRhehRxBchIolIIbKKnKKAaJRop1gioUtYHz4gHZk4eUXUaDXRRsecMuRB5vLmC5ILH0RcEXTXLSJH+jSQfeudr364BgBZBYwl9lfo3+/vfnh36F1imDlMHj4f+gMAZg9NHnp/jZ05tG1o3FD3xvbrL69fAihpgFWA9QC2mgC4BHgC+A4O9/u9B/5PXfjEfuecCqfXPjvsdKAoGxy02VabbIwYJVHmM7/aZZvdfvSLufbYbq+foH3qtDNOOOtn31ngtyiORXbIHxZGK8Y9982L6VvfW+xuVMdDR07k2sJJz8DIxMxSLKs48ewSOCTqUa9BoybjtGjVpl2HzvC6jDDSKKONMd5YNt2OGPSlo77wFRRU9kEGIBoB0kAgRgDNHwA6fgHILQfSBQC5ABIMFDTUMwXtx9SNtn1RWbz7IXsMUehgELlvAKvtwvQxDJ+ZKkLNELfRUJbTnMzJQ2NEOa4aiBBWZEZEeCS6Kt7NEkXjQWu+drcZVjtYUVlDA7DuVePkXZrJc6XS7ZGRNvdGl1gsXP4EukMJ/R5qHPeKPB3PdqXOtbEos9gmJ9Yu6Fobdjt5N0nm+hWAsZIieMz3iut0bbeHU4lQLyjV6aDNUq1eYjvgOo83lXG7W2yKbAuniqqvROrggJV9oEkYcC7D8XSWV1eyKqY3JjLGR920Wb6vSnZ9RZO7bxha0NzMQbBem+YfiCrcYbBcEQUlvOi3k5aMKkL9UEAIa2g7LtFDew7p4aWkVOjsYtMvMb1LdqEMiyhvr2IDDrLd3FOyF89l7loCvRmn673p+57QH/vuX/DqMlODXAPip29N8SoydSYnt5j2aBAsKoGI9k0ZOUkBPPb+YMEiPOo8otGz9oQoYC60MV0qquLBwmxeMgccFYw7yBTAgzoW1m0PItXr3ITu/LZVfc/FTqZ9Gjn06D0H8jGmFA14dZpmyrbI3/3kqywCTmc2BtJOZGy/oI7gZKdUxzJUWOqZ0cGTHpkzS7mf0gNvzuSw0U5tJtkPxJkQ89kckuB9BzuljOnNHqd/G5opd6ZbrZta+rhuGkGacKPEPAshEyFzeOYw8CzJYA3ExC4KpmjTTcTQj4CIF7v+9lnL6Z8YU4VcqqwMkhsvH645NDXQGpKjmW/mcRKhB7cvl78NoqKOuMBUTz9WUWBTZqmeHInEn6NqAYYmfV5PSYk0AnMl3yHMVXyOO3IomuEn3B+SW3l5PcrQ44Aq1sF6eO5iNSkunH36ScOoN6RIw8toTgM5Tc2m0Hyr+rvKBm4HZsNxvDzdjS1QN5v3WySMrw9O7T758hGRpvZR0MJ6CSKKiHiCTsSUKh4Vkikfm2WTQ+S6ZoEqpWwvXsTtddnpo+I63lvIZ1kkcDPXS4ADpwbJ8ninIbmN9qDNy3y2V2InShckC7h0qACXwsE17HtfBpUNSxH24nO/btAdQTP490T4fq18VWKDjiCQKPiKnu2q0rP2y8ICGmgyIA/+gDl/4vOO9PizM0Twc6XAn+ygcJuvXlbUGK/NOrBrtKhN+Gmj6NhLZM/BqFueQ16ihnTegO8nWS1Ydyg5NLkC5DsuA60SrgW/BPjLGeIF3GxoZycyYWh4bCdemmAI5Csm9xCwZNnogflEwpSEbkaU4D+64jbwIWVATW3Pmp7dK54v37/Jf/9U+72pz4SL6Xl2d5AE+vUBSCjixhJ3antfZlMpGua/OCnceUKPkaWK2FM+GElkv/LAmht4dX5uofdMr6v5LlTxBU3FXi5vsSZw9QtyIcsSidH07VbWhZckSeoWbhgDcO4FGeR9AcL2N60TV7xEGzOUDJWIfBBibWCqfO2IvIosmDHAKr8/hGTLG/Fknecg1gMB/QXKRIWXQFlk/IJVX+TOqLo0d33sRYRxO/npCGDvVYzaHRX50Fw1nDXZ4w35PSiyxVoWM+GEVC4/ldNpB9PrBZQjsIZVMloUzszg16gVmRivXtKom+WVzCuANE1O1tW/s+47ra1ph24H+h1Qat117vsG1V5dDsh7UM//hHChmgkcX7o8K6VRbrxqV2xSoubJdoVFlZ/s+kULpZij4QeBccCwqq7rkXO9KvQanHkQgAm5LTJlcPJvPaUkicemvrWrxqXbSyY1t2/pbEgEpRaiwdYxnVoB2icJL5UpkOmvY7DN1KvPvHsSQ7tt/ROLoWjTUukcUh5xAvar6Ew88iykD6CVuThza4OmWrhNS9ifYXVevxTujonGUscaV0bd1/JOVUBfEdfseziBVhYSf06ZjS6V+tkRTvblH/t07nlGyyss+wo3xl/3LNdVotcNYzueDWLYqTRzXp4LihYdjlRKdeTRgDxyeqB2j5AMJXFyA7exzimqbvVX7SBPJvw48bmvHYG4D+2CU+KfHSGAABtuNXJFZBnoshV1m2f1kzfuhKJfmqGxcznnRU+VjNCIyI8pDtERQ9tiztfTR1zZ7q/GfNN+hUCTa4TA2u9l6JUGdjTvkI8FHXhQ5Jb7kJeIkN1e4fmN4YxBoYe2aiFjG52d+vFtxVMlC9i+i7TymQSXm12YxEumAAOGBtvQ1X6PaPSey37vAVPr3zZCGAeamJt2v0K4GA++UH22HivIg76GMKvA+56eZZQkUA1MP528GUuiB9Jm9WFMuLDcsLO9tcLtmjybf0FYurUvrhjqnh0a3Y+P4POHfSECEVArlLSUOo6aHVS3DiagTo++suHUaY+PY4BDN1n/sdtS8h0yEW2/8zg39dzEUcLPmGJ4nouu//xSef3ZFL2FDZgy9qfjNCLvpw0dEEKq+72mWQ6RtN8B0Cud1xiECXZa2oTUkUZWfol47260NCea7EJjwz9spcpHdYvTQelKUbuKIP3Y11n091Uy8rsXTEt+L+lWFKz/EjshGRtHMxFmkpn+WTm/naYP79dQ2HQpZbDp1C6P3w2tsPO+ImRh5HbU5HNGTQ6RtiUMrPm9jTU0b5X5nSy+bss3mBvJx2SoWIsglEDfJfoZfq6DFE0ygnZbALYuFWUIgsfVDLskMrto3gt+XFYbSLnD/AWqjBomCTCgxOckPDx02ks5coVFM7Lj7CyeJbF4+ZzZ+K/JBIyJ0c6se5oG2YP6646KnepLtHDAEglat5RQBXx1aaywJj0ZSHdae77PEDr6XCyNXGw+jRkLPY1Z0SMtvHgMrGHybLKzjhU28SIC9wNZjgq1b3X0JqS345N4jnPrFtuSAmtJSihtUZzdfd9Fc4SPaQ71CTm3SfRULS/Gr7Of3t+m0ZPKxazG7+yeWY4tt+HIUnWt/bd7D6+/rMmiiEHo1hwbS4yEh8IVJbSXzwlIewj8m7z4F/XkO5HN60hbMpsTSk6aUO1iuPcqSfxtSJJJvE60YBh8Hpd7Ngg8HGa4WC7ZKwHIEgzaC90d2Nd31cJ8hcdGpsMJVIa2E1N7AQEuxUDqdoDuBqR+FdUcX/8P2ThV5li8q1OszfEQ3s/Dld5eF2v1e0JRLGc4L6t46yc4p23rGpslnAUUdnWZoeXevR7IDkec5opNrZ78NTLpGFnq4mf2i7Y6sxz2kCxbM4zAn3H1xZpezTKWEO8HnxOvc0do+jRqlG251RxkvmSqO9ilzoE+nHxc7b2ofs1UzUkdL7LvoI5FP17aiNm2uSdGKfqANdCiTfcxwO+4A/lCtPQrz5+gjhHBBsSvOiHaC5yX19fN4RTqVEGES4xLMGLoc5DpZWVjI22WRF4XRm0+xwomUX1Mm5RO7NMxbWINNXqCHpS349fFrZadlrlvRQha6XqeWMMMiWxs/cgyidUdd55EuhsjGB9lIRsdoMJ/G3O3Fjnuid+xHQ6cN9iL/X20LWv3f3UQHlOP11Lv8IOAG+ugQIy7oierDmDuYz2KPzDeWNtYuRTXN5H4gY8GuIgevKTZ+gYqslGaBFYtW7GuVRncfxtSuXyBzOI6PWKw3lAk7oVSKa90YuyYbCU4/6yTlAePg9fszONx8fNSjDXtOateeFtzjdaeraGhLhE8egCOSoksln1AHVls9hh3mGSNG6l1C04U3UUY4epNQ3/L5/O+uMrTUqK7Wt4nPVGO30lhT0iqVjnN1mrtBXmiDSEvVt2uppV8R2qtCEe5nl0fMXCF2WP0Yg5ncfSj7vXdUHlFvoTmD5ze8OG6FCPDOnYqAnd9roMEroOSO8DCQlpABA+QeIHNUacL+OLE2x7liYmtY6kyy6Q77D5WbBYct8u8i4q+c5SVhU3WYJ+DCj77IYes0GccIKGHIBP15pAoJg2DpuXNhLtpUdBCg0R78njTWEkkAwxcHeJXQBmc0z/81+WCe6avWzUTRz4dHFsfp+knCMGZJLeEix7Dx2MxxFVrXV/OC9RBIMcpTYD4w5zVM6hTgThh8Tyud0qr1pW+YxHIeIG5dBKcLlIJaTNEWJaJueNCERW39gXtPkyXDDRz7XvJvArte4bLxG0v+SFFxSa1dYRVw/iPFFEYb9HXm7SwLSI933CLqLNidOjc0vcXKDoJpmzrbERunKbsIBmC2Gr91BvEI532FaPMjbm8lDolr4OMClG3Ms7iZw9HWha64DVRUJ4GoJKw84b4cc21k8TiCi1WhVVhn9q3HjhwPFeX8ouGDt6RxJFv9/3HKlRneB3rbN0A8zVG5EouogTebg2rBTR99Zo77FRfDCrygqm+cpsNpP5p58U34XRkzEnf/q+1zFdRojgp92VF/XTxopS9NXIvUax4TAhu8eNtq8ro78hpEYjExYaIFvGOz6iM0Ixvw289iJ/3mYLZvwo8EYMGG/9N6bSWM6nBY4goEoaAJgFiFxlFqcOj1gxFANAwaOQo99iKpDHJj6P1SxT75iBpddm8r098pOboerouMAI1ElR3daPqalE9Xb3UpCSqVe6+s7b6l4nTeVvTj6bT63jwCR73L4h/lsO9gb+V91fedauKr4wwolgBQ+IYk249h7pkM4PzCd0adFWEQuZ8xOq16UTpj9+QGJw/g0C0V+POvsx7gIRnqxASQnleRSO092vq6nrEmFHiOtPIxEYy63/phy/1n3+hxIaoF9xVr1Ld7lMj5NI2mTFg8ef4TmE/y5ZbA/bCKZH1MtHrjFcmR3Ye1xjkUs1x3neBiN8dSMzwlpOHQBu+qa84uKqmI39gWU513NNcIvH7hcgtCaWmsTirfdSqWfVJk9sSgylNlnWjtmS466TAiyC6tUdUH8vpaxQII3uWqC4zYWJ5kWVyZbhXMVoemWZKmdi9aEn/GiLntGvoOHCyEfW8W8pNin8WqBES7mNRzbcemnvZ+9GGD4KR6I5IzXlrGM2Y5gziF2x5IALpckTdd1O+U0rfKUOY3I/2uoeX55k3vBujvYFXSe5I1NHXtGPOSMRXlaAHv2Hj3o1dBSuXZlfaPTQvkfTdBviWhFrXUBhuHbV65qoJK9qMHsH5dtnBcoXotUiz1rikskMG/EJEP3+Hbp5y7TQDMucbl8xXbk3bWgGS3aeap92xTi/31C/Yof0i7QvddmkDnwj71x/VcgRNiCjEmfnR9TowhiCqfibgtLDoefeuosmw0LZUOd9NxkfUPTuVo81TD37FeR+GBUd1/9P+ErdpncjFppJZVOQlsrcjtPXSrwhv1jI5IkaYLC6BdjnZIyoujj2oObpBB/hPEFXHYeWAcrBLhfAQ1ca7yv3i5zqD5bp/3j0RiL6PqKects5UXOhUIb+feZV5+tUIIq28IN8ku1AhQ/CIsuJz2R7sHTn3vgy7zHq6UwG6osXr2BBb/csdDrK95y9cwHh4vBZ5gCgm/GpqfnAPUXWftRwzH7Oc6ZGDbkLdwtzQytbG0MqFBXX1C/Iyl9e1hNYuKK5RtzWvGiiLm14d9Nb0rJ67oPVjEOQjyoojmt26dBPyn6mEHJCqPBanNjvDWMEwUxgjd6ijv1AZVPHpfLnHGchOy6Ucf2rv/gscBWF8FbovN3NFyxCfD7VliYvaI98NWvK72Om2na8mkOnmoKtYkFS8Tew/dgM8RBH5SbML2lOhQl5ljoK8QU+CJSWkmIuN3eivjM/uPi5BPl0Qn1dy9dbtuQJon/rSGm1tXLg2F74Rl5QeyKVSn4IMsjDmopAWMKYF+VZFwXWFLjZTN2tMutWQaouzBgvlNgNykkh8kMyP+glh5qXkZALrFKN8uV+dgvbJuyh6py0nonLaPORsIv4p+EaCaNZe0Q977A3jPxPiD6ijDwg/G1+YkDysv7JWC0YRZo6f0CeWvlyvQkSIZv1FhcArLsnTp9YWlTf9H/f5SA3yEtGO/MT2dM6kOaANq7oJnf7cLECICOl5J4MZM06laMZJ6ia7MkpIzHdS5AzC+rl1GQ+sxAnWrHkqirwd4MMIDglJiN9kNZFEtbiezJzJISLnmRQ5gYhc54lW3klC5//VCBpR7KUyzo6UIvm40SZDCAbLuTAenkilvnS7a7VPlt8YcTMkRdgIAZpEJYoHD7uaHn/J7J3lOQj9CW+EUFN23SSRx21fW0cmTVGJ/1/y1T1S84oDD4mENhlyG3myoABcUyG6nb/plkz5/a9B3UU6QkI0fQRmbOkibVZU71BqHYG8VoFcQY4vSp2z7NUKHf4PDeC/hwfcMYesHnpwQITffRda7os67bjjeiUE315CoADJdvfjjJEE5lEEEaLKq+CaTW02PMGrJDclKtwbQzNqVPGmQ4MxiGHKRuvaz6M+pUYPcOubv25ZQOCQpaCbUL8wL3OlzZE6GbLtaTVp7vA/nvyVf5R9s7bg86UCZ5svz9xblRX8yBVr51bm5LSbPa8tHtBCKJ+fkz3Q0Zi1ckFBjfx2wWzcx8Li7CZ/dNyI963GDwSV+I5YHf3W2MoYK83r3Xf6POOy/qXie+iO2V8ZMvXmxzPaDCX5cSCIILr5PwNs6w75+eL6UMKkaz6pKqdXjrO1mFq63JGpJv+EzqUL+teQWMMou29IgzChua52mIVQj1t4hiJySvjNQBfK0FfQzaRbG1Ua/GOdY49d/IXf6wjkBvJJ1U+5S6aBtVHOkyZV8Icgz08b0Hl/1GtH6jmNLMpnPGhTtjA+z5+Z/bfwNJXcsfpx7zGFNDUQ2fVrDixUyieK+HO3jCTW7QFgznG+BbMhy2axZCSo67ylrvFtrqCnAOZZJH/BxKcAWu1kn3qXa5rJK7ObGAU2k+JXMLBMrzR5U+Xx7tJEY2tKjm1kfXJaatilYwdZ7MbTw5/xXYGSokjGqCzzT+C36IRQorzRk+8a05yczL0fwfaK/4ajxQCaLBEUK4sglmAqm5OCPRIyoFOlz5bEVJ4yJmdFqpp8ZeBVbFJ1gr0zXJDQXhXnzKvrwTSnYO9gOZ6LMqejLD9FG0nVqdVyywv9b/RP+4GQBMt1h5RuBzbt9I+WH2xi4QkOexSNMW7XukY6ZEn+QvnySw1jPk/DA1/f82YIzwh4s8YQzhsv0bTp2lBiGkxgCXSR/bxjBlPM8pvn3TR6sKgmdmng8lo8xaM0JNcTljgspkBYXU0Hs/i/BLetS7FJLPq0XGUcknGezN89TWHQBbJlFgUm1WVNNynvJ3vMQT4jvg2tAbrbsPTPydxdakKgWS18MjuKfD9DrtJ6P4/1CH9S7TFqoL9h5S0N4P/BJKIANFMiqOFPfisBqGFI8nsXxBFVsvHDAJ4s4E+Gp94XdzF4TzmcIT5/iMMZBvh75llixhgmvV5QQJNTssP9YqyASAfINIHgZo6sMdOCzRfwUOx2AR/87oECqL9h/Rz1C9FfPHwPEEyTCAajPpoqGSLi7TByCeGmlXQs5+75YcKd8yz4T5iNjY5ut67dF7VSscUIsLdh8bVO6JWwjUESA0GvhFcBL3wrA4qHsOzdTOmPnl+lUPTUP3so0zNNVn3dBTobEyOZ+V4mhm7Col8XIlyBl0V4CuBJELdcToG+fCNMgP6CJacbkWOGrlqu+H3/JsqcLLUqMSU98ruwcUgCtP9Asgdd0KGkHUs58IWcd9WU3jSjMeCNFJ2AFv0vlgtuLc9cPEGYSTr9XxVTIA6IyIjQ1P9lABXbMmb6+HR7e32Sv2nM1K6ChJ46x0/q0VAkt9zX43ekVFWPDbYC+tV3Ocb1msfwDzx8LoAnC3gFGEeGTmfJSNDU+wqd4+o8SZCuEtsrerpGSbwal1LXXOUqSVD9cga36sYAeHP1WY6647hwL4aYojbbMu3qxpRw4phGb7Ko6+ZGeYVisuYD6GM90f1cVXJmeWU8p3gp4LyBxffmQwzBPAHlKYAmwtwmzPKpTVz4Dz60jUb9iBpFOwDfFH6Y2wcD6B18SuiaXfFeyqU8uX1h9QG5uyTZo3iiQmGZ6JUCSnC5QfJYAlc8vnjthcN4KcTTa8V2dBDISo0a7EiR5Yo/3s6RWzL28Bb2aHr4cWqY+zH4M9YdCDf+Jth6QQB9RGbLrM2z+Yqay9GCiwoR1EfmdulGy/CCKWx2Fm6VrBbE4EzLx51wr2bDZ2G4nYjPdRZc10aFCocxYSLtsgDeA8P3bgM+ztRpuvo2kX2EDZ+GoXJibMAZvsKLcmTfwPhI5KMQvAuGr9zeMtXQP+5E5VE2fBFG2on4GmfRNV50euY3Ii8N/HUa5qeR8K3u6r53HWtjxq9kwRchEyfmUC3hwL9TD2bdh5KgLTCfOX/yx7fJuaPboqNi4nlXuzoXniAZ/IlviQQiF/oU5pWA0D3hWIjzMYM/E09+c19GwPt7l3qqlwrgC4iknYRf4ay5eiy6Wsw04Ch3efB2GDm6c80qKDO+4g3Y8BHMXYiZbQ/WCLFLe2DuIsxk7Ytl68Tgfqw/z5awAptjSPGO0aFtaxH77bQkJIzTPXr/zXofYsyu7cE0x8svYTmen2RWS25up681pJZLXrgw6uvwJLT5gVmV+lkKz0+fnXw1B0bU8jYh/PE3ctLwxTcABJC/V4QCH09DDxQ1K321K5XlNc8/zVsM3jCbM8TjD3HYw9tPFTUeDlCxodpkU09G0JzZPHpax5BTCeRDNv8OrfcM2AUVW43lNfJx67etL78hvnSZF0ms+qEKvIttCLjp4ttrk3zxxYZfsL/l6qzhBbmeGzv8IiUJ8fm5GerKgF6lsuTmHw7oQ6MVtnztV5jPyyy3q4sE5Tk1nnavPVBdOyrQCgpxxusSVhmbVX6BSKW9YHm9LnNRtvmgYdudoOu1BR7eaI77BBYoINE0+XzwbU8IsedFUlNdmZm5LGxBCH6hDMXFCzPK/cyYPXmaPPB/bNPICaODcc21Tp/q8Iw8nD+hq9Tr4Kcf3LF3oTDYFEwZI1ma1eaY0+T5MdHfMj3LXxBI8JdUdXibhaM4vX+yZwLs1fd243rNr/BtHr4GCKZL+DaMOl2nR4s6ieNqPS4oqRIzo2i/Fhecr9JdmqC8fIJbAD7WUwir++knWBbMhmybxZyRoE28W9pdaeb+NFs3YOKdE/SxjxMBCxPVvjKsIU1I0Y56+X2lLMmWxjFmWpYI4sQtwgT3WM1Yq/LlJBlgY5le6dLrP1pex5lfiNmjacxZ+kYG1JNctkuzq2infYCUz98+ytan55NLDWk6L9UPseZw2FP6Z1L4tkX5vp80P1kVF0NSAG5Gpqsoop9gGTH30+XKlLWLCb4DSx+mtM9ZqM8bxe14JwW427D4zy4+VZjKhRTT8Pxx0KK3MkCIUXUWi2MEiGoaXnCDLE0GwC1Yv1JdQD/B/Fj0CgS+JsXaj8GXYV5Cc+fymN0/zGsXMuFrMEtZc5IJoH+Ny6afYFXAUwhSYCGJsTpb0BH2tNy5K8jQOgtTU+1Zia741KxSxb1biT5YMUIh3yGDBTmG0oQyR878BZ44rfCuC//d6W1zCkpzQkZFZmFKQP7oXHxuguZgmlzhYx9ptr310U8tangi91LY7M1S4TWhfDbJz+kDM18avBpF9Qkv7dAMtXGsTMKV0ax0whK2NMfmTbnmOcT7ikQQjD2V2CJB3utb5ym9rH4JBPiMxzO7SYbUBeDis8dN9c1OfXG+KaGgobk0aCrL19ks8anVGdaCBLM9O1TlCIFzTd2XkJT7+WE+k0fDjwTfxCgnzKKXg0CckbKygm63rfT9vCsVjTUgWSOxS0D3BaiQuOLiPQb/Oy6NyyNKwBVmIXwNPCUqDklVC8Ge7oedMWhc18qqBy9InjVn0NA8tZ4FMsm+w7MHNV1z0zrmqlrDoJEp6Bkjhz8ZzaU96+Nvy9EI+kdx6WdAy0/8RSPkyPFpHOaNOfzPs9Xw5h4e4wYYZ3x/43/5mA3GHucNsdmGs/91eNuD2zTtZrP+U63uU4Np80HkW0hwFoa/E0DfgttHtRsNuqU6/VKdYfG3wn18/mkYPs3hgLtaf6xeJgrrIq06MLsUbZe+BsRYpHmmQHCI1/ZNNPrLQnSa5pUiNvgbn7tlN37MyRNi7sE3Md7EKEqaLqRp25fBewbScGPIowlBVw0rGpURVQhSeo8oSzaoXlLgDWzuM4THZEOabSP7wbho5DiP/wKCX/I5z8C6bVKkC2skQoVCeDRCAlSzGD7F4/0NwTd5nGEwySBFOnFCIhQngsfAJCoq9h/OM2hL+E8hDN0EN7Z9L6p109Jny90sVe8KSSzTvvTj38qywYXv/iBCas2lKvnKMiz7rQRmnU5bspn+NuDsl6p2Z0rsZug7LucYBJ/g84ZBpCSBmo/YQUWJneqPD/imq471DmBf93aca/GdTz9ZfHtc0n/taWUn+wfKTgHD4NuO1NJTA/2lJzvS/huXtPj2J58uvgO0g6dXnEaml00HHwYPPzaQ0yB6DWLKQyz+ODExTMwS8EvSOfrqjAgfJmYTwyK7xZcnNCEQe1itYhclSEf1zInKiLWrVq2Qmb0uYBxEtF6XWbZilcoemxE1btooaQK7SKUejoIRc67Q4rOLiGFiNsyPlIX17NISvoCYRQyL4yz+XASU/av4pZgOHr52/vqIf3f4+BMD/OEk9dBZm7aRwcRJdNpQCYl+9td3hNa//XkfnVxGoSSvCgPxtsUMRjeJHKYz92+jgJp5BgqlmMp4dvfqffR8Ut90OqWIQjFOnArI2/czabmAdHnYOwzO/3nEcQQkbby+07ETzDqr6FArD/XOOHckqni7YuTpGHgPi4sC7hNHlMVrZL0r2bDnM0RRoVSvqF2W3RyTv36D+FE0r8frhjkmr8eT/Khu1v4okC6un3soavb+uvcffB4RB/a6vZ6meORQCR6fqFMR3Pms/fljPif7mRdcth4e0XVUO+l5NsPrjDjDKViiD1ultBSm17dVdZP5I/J/UWhkP3TVwutRScAajG1gmqZCUosnw5ObrA0qNJfTYY0rM9kClTMpYQZl4RQyo02q/EqHmBf9NVcaNIi6n0wXJGUFzPBENjGHSZ66kMxYLOXrKAgs7jzVJAloExb8GXNgp1QkM3nSPb6xDa1dsNWRwwV9P8DH9hKce2+Av6cnuDNsTrcvISHZm+hMDoAyW+KBtoSDbUnLDBiQfTCWbtYoFCkCv0AqHWeMRfmWgJzIssGm6Q6Z4w//mAcfpgIrABcHZxyuqzo4KeJc3t7W7ywbtyVSsrml2DS+2OMyrgzj5mVa9IqgRFeSY+SUmdMyNTbZg+ffrTZgcliPOW57d1Nt1vy+UEX9iryC9SNG5G1aU9iRMIL28HeffALSet849mvUYC5TZShnlRm8UPAymEGqWVFcuKa+oe2woqSmbqAkehrqeW8MFJetjlRVlUcijWXitPSYqGHuLOizhTbN9xS/MeDKTNYXjhNVBS0p48tm5mT0Rcoz5tNTVsIO6fPLI+l9fDQDVOJcthSl+BoWitnTOx9hOx5NZMNe6ATbA7M3sUWAfRY7iUKfgo06rBALn7O2sqV08R0F9NWeCA/X6MM2ciN7dsGKO2KJBPwx0hzSabMtVl12SG+ycJo222rpENIxfLlF/pS5fL5wUYr/L5Cp7loq9TCtjTSbRi4SSWDe3wx0EW1+0+hYatwI7toiHFFJ28JElvnx/KlsegYLxMW7qh32amdSfHW13Z1UFWevcruc1VX2fXFt7XM6WjeodUGtKt2gV6cGNXptUKtJ0+k16anakK+5o33248fN7e2zWstb2+e0twEJ0V1siSvnTkzDldkW1uVlK59sioq+sYET84MwtiQ5za3qFofJNeZs4fjUFJclRXy0muFMl6Jx4b4ctCfclwtuRWn8sTO+WQlTS/OCrnCKzWm67BdmyUrdcp8m0JlbpfQQ+j+aDlNC2X6X26c3wFuCKp+Ycst9TelyhpokSKEW0YL/Ut2RJHOLPydxRKs7NZDj1LODLFb9yWPNPtpTV2pluL6iI2iey9cP7ErhcKu13G1acK5MAUWFCaUxeUiSpjbP4VLfVXHZ0ym0Go1jE0ve5lJHB/C5egkpfdYC4UMZfHwdi/36VZ5nllOgGxVKPDn3Oy0n8rakb3Avm99LY6ynM98uI5bMev/a7tV6QW8MpNSvNazt/mXj11k0+AqAJJkE0uNOZwechi34MT2fSHYK4W1w98mxrLrLUxJXelWanlpdbWb7azXYIDSWh57ErPpH9c/AVVNJyJQ/fFN9E7zCJ+XbrBHOWF+VZXFtbpq3JmRf3OThjrZF8uM+TvQsWLzSvdidmLyof0nyYrC9DEpdJ9/Cv8DAW8e8EB+Ph0Xyr1LA3nmSgQG6N0+Ub0vw+ZzmgPrweHZaXU66o1BjCsXpZOG0wpTeSbgUdJ/qOREG24n6JyoSNZFBIVuyGaIx8Wa92ZsnMzEVDMnTBSpdtVF/ZKBd4In4XVn5IYft5EPMRJ9O6dEHMssn6sHE0vWsZNMW1+bGlMb4NOz1OCzYRXT2QbR0BuXEX5Vc2W9ZtgStP11aTqJ+7cLSKeH7/B5GETUImwQBo1NRlOqogQCakFGZppuQXha/oLZ2VnwYDaXEjkzJ6iKmVT/8RplX01Xb2NhdJrEkhKoCSRE3rHiucwuqZoFb0Tn3dTegy8ZTfylXThGClwRnqdgasKounLxOrL/zRZ3MH0h2COMfSMSfBp1etXf0tjSpweQtlNot2dI/VbJlE+4S+6eqfBZLvcm62WDwetO09TdT3Tc0NktamQwUEKFA9EhPqBsfDiO7FXk1nXUNrd2VmZF0zcSMGuuiquqZxrBM57N5krlVjTpzUlZ1MKkIxOCTi2xxEe5YX5VtcWNupr8h5Fjc5OGNjo8UxX2XHFiweKV/sTc5sKh/SWAxqHNBRiLEezcOUKKbxPuP5M9z1k6XLL7Q64s3+0jNOfZ8jTEwSem9FS6/Gb03de5VJJvTqsUBtJhCmG68uoyWIv6b69c2/0u6u9O1E+9704hSGbl68pDuHBn5A3X7cMvJzK9MGO0zuzLDT33d2/8FcTbIwdxHJc46g8ySigegeitIf2tUNjRsqVinVjzSqcrNTnEoweEvSHFL4STPrNIi3PQq0aTTAjD2eZyaQv6XSrDOYLC+uSw35zocNBmVz8YLRcckIjVUWpNmNrhTHFoVJYC7GkyyxbkCdUIQ9zZjxBXHA7vdmuvOfeLFbrmKA3kM27afbOCP52czndJqZ01lR3ZGbVu9XVodSjqhN5eUVBmLjQZjcXnEVAK4b+8I4pZDTyWT22RSew70/Z4pb1XyhoJNotrVauTqS50J6ux4uz/THS8+t3R9iefRWHIaRKHcnPH8PdeorLIpQmOK0k2WkgVWDBe+JpJo+U0/ZDYm+SwKbn7ZatzlczoJZVcGEejeBmt/0l8mWVFBZ/BEEmbuNhwY/dxwnkW+QCdM2nCNpmLrnNmisGyb+qszsZ4D7LYZRB5R4iGEhhXZ9QHw0zM1uzbHpYpkJDUJh/g5uI4wNTU8+6XAGQoG/FnZKYjK5NLONAr9OocuBSx85f+qGDPAaf5pDMwZI4DB4Wf+UrNZ3YYnBAqbxNqAVkpCWOZ6O+7wuZtcQ57F48yyKmSrUgmjhn+DkY1S1QYBFPUli1OYCku7UtjA94yfXyR3BqeHZ78QOEO+QCA/M6MorTInP7Vzql3zjciic0g9VtUJl3YJgDCGD0iTDIWtxh2QKFkYbkESNJH0OJPV4fE4NGWZNpMt3tvyqX75blN9Ge6jR0L6py00TSLNrolkFM5L8CQ7tJ9BnAGeZj8u5nS8ajtS6aYaCvpUabFRgajYeWqw5EZBoADMjQQuxPhjfgv81l5EdLjAXwBqH0XHfK2JNkQ9tlf7PZAM4QI4lIFL4XKpXDadw6ayt3DBk0E0sKSwIFBg7vmuNFfp9XHwPp7/6FUw972P4x28OnjV7+OBltGBy8f8WPDrXF1AqvSbzWpfilir9UsUPrNZ4QtIvzZwzeYUvZ5jMqlqBoDuDgMosHTSLNTL1SvUK9Wr6VoFF1w3KTKa3K+Aerl6BV2tEO58aavUy9Ur6GpJlajUSBqzvyiol6tXqFfS1ZJD4B8N9XL1CrpaCprA6eQLlErS+CX9EdTL1P3qAfUqukZxB9d1RXrI/ZegXqbup6tkXY+/DnSZkhEcGIbMjP77UC9T96sH6CqZS+D/D+pl6n66ylfIZUJZ5eQ7MstBRrkxyu1GkTaidcP5XJvhY60amxfkmfRw8qokppwKDjrdHYnOEV9HZZAOKl/Cl8UgFXgEZNigj+kT+pQ+Czwn5IuTfAn6KvC6l+I/UFDwYYGH9wx1shJ8gsaO8bQtNflmaBAzZzKrTXcoEBtLWK+tX7M+7D/HsAD159+UZIA6CDyCHQqA7N+OADlAunPgzDRw00wTjWd56o2bdWTwOdUygQZu0kQCxLgDJ4j4pB0htsSCNPz+3W+kLe/F9lAGNNBkAia/ThnQwM6mfQukAxwfL5GOU7z/ujabQafTjVNdJn7qdnSL5L1qf6UCOBvRqMedIEIq9ZnpEYa8Ya61b8RpGeSNEHPti1foYRiv0EbOzvlxfmTqpKPzLWQkq2Y6tqlWNGZCd38u8+4kv3dd2v7reCP1kx7DCHpXIkcLxbWa0dy4EM1v+hqjSSozbFLraIFoag0EiKVtJM54ulAj37Lj/LXY0XLS97pqihnvbcH6CVid36ZavvY9wPjmYIY6KQ4TS71CLZteiOeopczva5Gb801LMz74uqecvstQgNTprWPmlGjVTdL/AJ3zHuDt/hgBgHd/c1f+f/d9H452yAHkQwMI4J/j9ODcm+Z3146FcjlJNE4FvPvAzQzSA5i0mmzrWXaFdCMmD/GOOsVysWQ1kDQfSLdIlk5zU0G7Dd4wyxx0Ob2Mtn/PXp8ISvqIua376vbuq62ETrv37fJAHJ4xlbNz7/EipxkMhAGiLiKfJ5pvH8ZSIN6Rw1RLImmIYngxcYt4AuJOkWRF7ybWvNjBROgYnW0yIPgJ5rkConne3miS8bAXS9wkcH2UJZLPidPwPt/DfYy6se/7e1/0KyGPJ5r3A3Ijb2kwEKPl3n0j8rcreKL5lOtmxeYvAQLRO+ZuYqLo1EFtHvQMENs8c4OCZhaTbTZABPFBG4K0mrS9ka3i8xI4ucDkOqSlIpgMc6CSxLZ4fTL4vxtuwlFYALNhCkyCUTCSHuj8HVpF5yWwgxfSJnLfWPUJ5MVvwTWQqXrJmkYaQUvFkHa+sIjI+cYS8Oc1+UJc2QuuJi+R/rwXkLsTkd/TATW3v9fzyfd1ZiU+zzocsab8Cvbuy+Sd7BcdDRFND+F8nQYAOXslHYn9ejBaR7YWqh7DdZCCAchpVBpJ1LkAyAAFJEoSQA8aMDjK0XTNRNRZ/E6T9x9WgzjdyODHzEnCruvN1jaaoDGf9Zeh+2PHt5akQMhGGkHcwny6GvwmkVaE0RiCx8pabsrUua6C9sZrsbd4B+l3ivsmfxHdvJDofCUVqxs1+qS/n8UrqX7m29I9APEVoM8WEEA0moPoE1GjR+QuQ2n7CpiW3CI4YzzOQuHbOwuN7NdZGAGXZmFpgmbhSArOiqKo+SKy+BYuEkBp3PYFXW/kZfTROyIfPt7x69JtvBFaNGk2ioiFiYmZ/h4sSZGCHBp4PixdCQ8e8c4qH2nJsBELb92Kuu6k1+jgzRIjklCRhox3L4OdjIyatKxqlXQtgzpLdjAaH5WJ7hRZrB6nkcWn5tYiOFbXvA3GGSWPNx1N3a7GCBYGZlYitWyzM0s8uU96v5lq6FEpTy3RxIs6qhQtIscSMY+crbxBzkh1myK6lQsDudPOYClv2u2dIyikWMPG8XRP1mhfnTp5hubV6IRxef+y/WCVe6UPMxNdAA==",
    "type": "application/octet-stream",
    "encoding": "base64"
  },
  "vendor/fonts/stix-two-text-latin-500-normal.woff2": {
    "body": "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",
    "type": "application/octet-stream",
    "encoding": "base64"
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
    "body": "H4sIAAAAAAACA+y9C3PbRpYo/FegXhcHGLcoya9NwCC8ii0nyji2V5KTmdXoShDYlBCDAAfdlKyQ+H77V+f0A914UJTt1M6t2lTKIhqNfp4+fd5na7rIE5EWuc+oCJakuPydJYJEkbibs2LqsU/zohR8MGi9mRWTRcbG8s9Q1YuEH4REt1lXnrBpmrPBQP4dxrPJWP70T8+oCMK+fsfq75Av5vFlzBl2wJzHyucsm1LfD6Lv8Z8lWXDmcVGmiSCjm7j0GBWU05Km0fLJ0+ehj89Qkw9LXwSUDye+oMv9hbjen8zSfH+ehtBSyiiWzdODsixKLDvBopdZynKBBbmsVNe4xefD2TxLk1T8WMa5OGKTtGSJqCt9kpXymzhLJy9LNmG5SOOM1zUe2TVOio8sP2J8XuSc1XX2sc77v708wG5eFhN28Cm5jvMrq9JLrHTERHkXX2bsNROJNdojfHvMOE+L/JeU8zS/qt/+jm8/5B/z4javiw+w+DcWf3wfc35blJP63Rv6csFFMXMX5R39sTgpF8xZ37+pQms1S0bfxjfpVSyK8k2RfNxP/rVIS3aSzlixsNbv7zTlrb05VoV1yUdV0jf7Q/W+b/7v1fvuqX6gWZF8PMwFK/M441j2D5rb48ey/66CUVLkXHhlRJ4MXzwf7hIARvL3bTn17cN8WpDw4qoQ5YJt/853Hi3L6qKieUT+vn2soH17f55u/8pKGCmhRbQkT3afPNve3dve3SPhUqQzxkU8m4evYsGG87jkzLeqnOzuhvj/cPe/SUDzeMZCu4WqonEEwyWLXJ7OCdkyJ7hIFjOWC5pES8G4YJNwa4/elqmAVQ239iqa4cfLdOpvxX4QlEwsynxrbyTKOyjUZ9w0eZUVl3F2cp3yYVYkcXYsijK+YubDKolFcu2zYGlK0qmfDGX3qpqXDPUg1BKz6CLjt2L70fKXWFwPyzifFDM/qJrPFziwnkEMOROHgs18RllA+yqVbFbcMFkvoHpk0dYurUcVbe3WE+mrsle1ZlONNBr15Kc4OREtK8qjnN16H47e+CwYpVOfD69jfj0YkP8gURTJp9PdswDmp2oes7hMrt/HZTzjqv6QLy4BSeZX/l4QDKdFeRAn177vM4kbxSk/i1gVBPXw9Sj5kFvtrfmUikqOexGx6PtlxoQnRqoREbHVyrdgzSD/KZzRsT8cDhkcwbKYpRwWmxfZDfODobhmuc+Hl2k+8Tn9dvc/A1Xm+8sJm8aLTISiCqLvhWwjCEJsMqC6TfWiohMYV/v2GQzyRZZtRREbDAgXsVhwkuZQToqP+tfvvMj17/aVx4bwnk6jmN/lSX3lxLdxKrwawAT9+fjd26HciXR65/MgqOi8/gw+kovII/3xlf4Y93+L68MAo0awVs/YtEQEPGieJ49XFb1yO9IdWJAtgmqUZDHn3p0cR7lIRFH6wVLAgZjL7UGQvNNPL616vm4bq6tdjBhVj7DykQAwqwzA39gAz4Z8nqXCJ0OCs326FUVimLH8SlwH4rosbj3oG7GyT37+7cRLuZcXwsOLM8SfsQflckiLksmGtnb+r38ab/+xu/3t+fbZ8lkV/NV/tLJKnlbR2Cl4UvlRFIwfBY92UjzJvjjdOws2GcU8vsuKeKJL09wDjP7i2aLMvGlRzmJB9B3BI2h11N7CmlarV4fs//Dy1cHrH386/Plvb355++79fx0dn3z49be//+O/48tkwqZX1+nvH7NZXsz/VXKxuLn9dPfH7t6Tp8+ev/jPb759vBORERxLJI9oTgsa04RmESH0OtodTYvSZxHAwzyLE+aTbULJYxLUBeeEkh0SjK6/Y2pTRkEeiWGaT9ind1OfDZPruNwX/vXjx0FAi/5Xcf+rpP8Vj/LvvnuyKr7//hktI3/v+aAIvvvu2Sr+/vsnNI38p4M4+O67F6uEZo+jYzxlw2lZzF5exyXQSz4P6ItnW1E8GOxuReVg4PfUKwNZMcGKaX/FNAj05mUVHmcD2LP69PlklzxmQ1EcKxz8IggUSva3nwQVHkvPfHkuMUi0taf3vowMPOgieQo/pLl4+mS/LOM7//kLBPUuLJuUd3NR1J9+ISRtD8//P0LhuCooQKiKCEEYgocy2h2V3z1/MSofPw7448hsJN7L06woSt+5ov8q6pXk5obEYQMGPMJqv8bZgnG4f3HGuBU+o7Ng+HuR5j4hQeUHOJg0Kkd8MPDTxxHZeb9/fPzbu6NX50cHL9/9enD0DxJQifymPqMXj5ai2k6KCdu+YWU6TVl5QVN9QHOFh90tgq1du9Sr1U2RTrzdKIrUJPjiUmRster65oR9Egc5DKE0pE6R8yJjw9sYwOc3dvkSm/H23x9qvMIXc2CY2GToASx6yXWcwX4wb8bEdTHxbtMs89Ql6YnCA1ZpnsVp7qU5FyyeeMXU49fxk+cvhiSgmqgSvVPW730APXvQQ4Y/YGf0xeVMezhJrwCFkuOf9refPH9BqAhoaSD4GwnA3ECAtb1lMJzFc99n0fddBxBufGv3mWniUhSxL2rktfPPxztXlGwTu2gHis7toujxox2KTZW6qdOcllEU5WOCi0dCwmEKZ1XXFRgpEkat5WW083+fnO5ufws3zLa/e7q3/e3Zau90d/vJWeA8f3u2khVXT093t/fO4N5Rd/Gtxz4Jlk+4vHKcm1nSGku+mLMSlh9v2vNzizcC+hNLgQmIiCknslRSPJGQT7CLEbeu5481FruHdHI6RVqpksM/McO/XTN0fGgOVHN8m4312KJ3YNyDgdtIFEUMG1cDO+gfWHNF6yHZ/LEaVlGmV2keZ3K5RaWaf7du3rSsZw4PVjfCmSzXzf1umnvXoM1kOzg6j0vm1ptJ7naLUNLD8xL6bHeXSjRlE2Tvu1exq4Xmgu4/aIhFCRip1ENVI+0VghD63B6v7PFRT4+sXl2yRvjSWAPZ5qe+NqmIAN6bTfcKf5wRy02dMBGnGcd23BJRiQLoP18v/hKZdgMWdMY4j69UiXqgEkhCC2CoajC0W6/03F4+bG790qZ/w7kd9c+tMa0OCRGhouMsHHafha7vm2fhTf9obKxHOiVOMBpyy+KP53NVTALNRMW8yLmD9z50j7LdqjVGvJ1eAUfMhjN+tVoxve7wk0H18wnjSZnOoQ9TuFo1WFgW0LfR6fPdJ/T57lP6fPfZ2ahBzr6G4YFoViAnNoE7u+aijvxX0MYu0q5vh2meZIsJEHlqzzvqmleam0E2uOaYgRn3LRbYYtlUA4FagDTqIm/Y8JrFE1ZyoDz9XDKQwuG7sWQ4wx4ugz6WHLoE+ZyPNKYtk7toc+jwcVUpMU86GKTQO8hC/eD7qDi1pXdnQyP/65DW88GAoygDtsgqxgtzXEbyR7j5dxIa4KPBwIfv64IA7jGghF1gjaKotPbtjf8KWC+9b9SHuUZR5IuID50vA4twFmP5MxQa6oPV6vRMMjnqEjnPC3E+LRZ5q8/fK5Zx5lnCyOZEW8XuUAaDVoEkS1OuyFX3tRlk60P9RnFL/e9LNlkkzEhRWMduiIBu7QZr1rZvVKP6kxP3k9UKUHnZYkN/qSkVOL2pImnj6B0u3DDmPL3K/WVF5XaWer9KfX6CUXyan61WPvxpwTAgokDDgvXx77ciGAz8eAhIrCjTP2IYTnTxA4tLVnqPllilutAsWhIpKtRPo1Zj/1qw8i4YDGTBVhSl4zRcVqN2t6W6uk8K6D0xz+eiiJy3qttMr8NHdsf9JFC7OyZj8rhLEpsEtQAgCFHm0s1naQUWzTVKKiLf7IWREKbRUvJ5IaNqvUM1K+vk6J1YrZZVpRga8uPBCd4F4zT0U12lua3kZZEL0Fec3M0ZCUk8BzoH92IHMOwIOHrORPTh5PX2N0RDQUffNB1eFpO7qHFzlAF1u2zBVRpQEKkEvqAlBTiTGD9GHBtrfO9z2vqyCFr4X3PUiLzgFnBuH1A3xMPi42olW33tx0EbrvPiSMo0f+ZFrrF+bKN8taWtO0i3ygLA8bCXjzO61PsWU6flcH3HFd1tDw1WWHOsbeD+BHLHYNxd7l8H4XISizhsreN1QHG9Qnk7GdzwQ32nS9kPXn1QUGoG3L5ZVREbxknCOD8XQN0PBiBrnJaMX9cF7NM8LRk/T/MKKRmft9ENkgC6YixWK59bj5FfRnY7VMqZ4I7wUVmWF7d+sLPHngaPyyAIqJz6Ut0oIafAlYQapwA5AAU2DhFjEbKqe2X+ZVMSP9QCiS0hIQ8m2bhW2oz1+ouH9V487J6Lp/lekXwd90xvTfald9dg4IshLLnbUNRoGPRJZlH/qMFNMRByz75op36qIVM2x7rr/Wx2dBljyXmW5h9DQdksTrPzQsxDTkHLxiYSjsOSWpdHmFIpV5S48xwWI8yriNEici0yYII8WlYoRcWzBLoDFqgDMC8LUcDXoNJ7d5u/L4s5K8XdMImzzGcUJl6Lzsvgu104PqflWcROS0k2yaXqVmKpXq6YsNo+vptdFhlXFIBSEpTRurpIwX5XatFw+vhxYI3qND3DgbXmNFetHPKDfDFjJbBXZmbwlZzMaXqG84G/gdFRAko9JdbuEErM7hBK7N0hlFi7Qyhp7Q45C1wwU2NLGQ+/JghIRNNxd/UA7I82KlVs5t8c5nK5KLOQoUJH3SyoREaNaMgrpcZblJnWyem7X8mcsGK08LUkbjaNo2WWcvE6hvYV431ulUjNLBQHdMIyJph8oWraRVbVStGaMOV3C4HiByI17yRYtq7TX/x6dJS8f3d8QlBsryZT7WTFVbEQY54UcxYBr3VR3632POnvtyJkjct2a7fSlwCKLuy1N/d3OvWBtQ5suLBqs0rR10xPLc1vUsE+cFb+cHcAUIKTXFafMz3Z1gVdwiUfLhHoQkZxEBKXVrRzujXVikyUfqB47Yd/VMH6Cdb4teqd5xXLWRkL9ibNUVYMs5PIskDJAQ8F4Dr+v7juq+I6tbjkDPQo95DRcJo1RiM5u0VwBAk9aMjKYc5uzxGkFPfENXnIh7qyOtpeaUq0Bu1e2I3BCGxHQwniTQ3IZTfQSuD82QbeFmtRv7sXhi3kjQd2A5hOShbLs6sh+mHnVc4ZOuJ6rmzdXL/KQQSkDEPmhlailqJ/ZM6ll0TLnH0S70HgiiuSxVw+7VJRiDgLd8HAq2uuwDium2rnHJvYliJPHi7negBAvPGolgnJX0zvNpi3XbEeyVDNUttkHx9z4LDnrDx3eklNL2VHL6x83+jI4pS6OwJpAiGV2scfK8Q8maT0lZBGPSmpgWb6M8Uh0oWRXuRR5ggeyadt3I7tpFjkgjj95uM83KUT821sJlY0W0FyKLBnVehZFdrchrqtx+M4PDVWKROF3r4HHDupLcCYEUWICI1WDnPhGwueEQlOd8/0U0SC070zywxtl+6hQYdl8uJ8utf4NBglpxePlryCLbo4QysisMKDBap7Xxh27h6UeB3QJNj8psfzx8PTs3X3oJCX/eFkA6Sx9iDtPFqyXgrmK2KMxXwSaxIFRg338n3I7sMG40aEJ/50hCfvJImlqUBrmXtG/+rgzcHJwWcuvKS9+HWxyCbnvJgKRdyGovqas7KJa5eekuSe+pBX0WfBFXLIh5NqZyq7WA9mLPreV0NX9RvcdFC5rFI9vC8gnR2uwT1M8uvP3dvm5LEsnfRteRV8MS+g9Ey/RUtlxglLmvnBuM/MWFt7skA2qUxHQ21YmfnBYHC/IbMIKlrbdYbsvi8d6+bKskf+1WfItKi56lmI6Ht2Ks5WK3eQyu4VXkXcGYGIvl8qIhLempX5R7ScsMvFVbi15deDGwzWjXYwIGA6DyLs+5aRaO+RoTG3h4ofQXt8ubgigTF4/a91RjZNc5CUu74KYPitGPK/m3b+a9nUqPy31v7+Q3Y/GGihdFZc+eT/6MHumMGGnuth4MWyXw8mQShstPE2AHm2tR77l0UpQIZfFlnGjFhWwDXOpWaxWAhfutGUwxiq+wH93KGZkYFqcuIVC0FAzwqsh2IVrLGZL9VmlOxfC7APY1SSd8sZaijZpyRb8PSGEZpO92/iNJMOCLtV2K4BV3ucheVQ/qioL1e/VH4KUlGJ7SvK7PN3Ac16ZzM2SWPBsjsv1mODOaNi4e/+hQSRNL/y4twzA/WMy4sHbf0S5/EVK3E/PQL3D3FansZpxiYXSFeq8QY1Kc+ie5cWiW1fQsn6OXYPDHSEjDQN1xkqICjxPGJrWlyrxc5e8HR5t9cs93BosD5re2aG9d2g9e6W5Pds4sWoZZeLjUNYgOWR9x8K/rzbVFwXC+FZ0OZxhsaT0AX1QLczn7O45B4gAu+yLG7BhkmZZE6LLCtuoUlxzdzJzFniXQsx5+HOzoTdsAy40uGs+CPNsnhYlFc7LN/+cLwzKRK+8xu73Nl/f7hjtbCjxmhsV7kfVF+MRyaAQ0qpim2rsaCLKVi2ZXdfgLJKlrGYO11V4AOwZdk0r/cZQohXNLw0ntVyGL8pW6Hk/HwWX6XJ+TmhcF2FVi8aBV6nvKJJkU/Tq0WpUUpAzZfDuuvIFGoZSEuaY2rU56DLqwo8F0Guw7Kp3T48g05Q43HGIpTiEgCWcGcHr7Xrgovw22+//ZZQLm+4v7G7sL7c4oW4HirpdrwQxZFUq6ERHXDcc3Ak40LZ8EHJhAmW6ILD/EOZQammglI6zYpbUPyGJFX2bYSqi3oPJN2135/R0P+EH6N7mGDRU/asaQgEPJ68/1pQJu/OkjWvXSXHGCnDsFlR3qkr3jIzQ0TxUtqmzVIhQKANOPiXeC4r2EuSJh9ZaX18k/L0Ms1ScSdbmLyMs+wyTj5adZSWMs2vXrEpK0s2sV6meQoGhekf7L12j7EN4BqrbKxx161htLWnZraYz0vG+Y9MN/JbXOZpfmVqZLXf5MQUzlk+SfOrwxwOYARut1B6WRbxJIm5gInmLLPGmRVXV6yMrKOt58ZFnCfs8FVUsiFIjQ5NCW2VPI72mp8BsREDKefi7l8WmUjnGfNsn1BPf8Y9uW5sAjJhwKQ8njGDaxOwS/gkht6h0HgXLli4V6h3uRASM0tGzbtkXgxyDUD+HND3LL7z5mUBykrPnFLvkl3HN6m+mBacTaCbZFGWLBfZHdYs66GoQ+h9ZHdDUlNg9wgdGJqewU2uF/0VnKhfpGqVR1tbpUSytENkXWr869s7pkoDve/2MY/KRoE+LRqBRKX10D4pgDyislWkKgJnhafsb1LrVALHZRCIMQFSuqdSsmmVGihooOQHjhaq/srRRqmPgxriI0ndrFac9R60sqNQtatwW1SanxucyXLtaypHNG4OMUTo95vCTYtxsQRzdaGW0HURdj2SUCT3AmsA/x3Wv/U6oUIPdZF3SkMnH2w1HsuBY1Cv5YP9epE7FfSjXcV4oqg65tmutLFa0Xy9n09+tYfefmF/dsUE7BOYeyewbPucL0pAL2+A+lJNrK9kayy7TtjYHKCxfbTqcxUCq++8+i30O+6yZeWczejXjkpB8AWf0rjBT//QuAwGg475qcIaSUhRTM9t4rKfzQ78ZlNtrkFaZpHXyPIAzS31MEC1s1uv2SD1ZnCLbIv4UrIKnjRP59LvCa4FRP4WZ1bpY8ijzjnYJ4uvVoDlJgc3LBdvUi5Ag+UTZQdDNHfJtLPrOSJin5QsYekNXCm6cRiK0f174L3kFeIarpP4EpwgErz9kHOUBJFsD7+628+y48Ul2GFfompHWs4wGBRVD8pwiW7tBUBWN4gSP6jU0NAN2qaBWzeQ2m95t/gX9uX8f5RYrb7aK8+HwAWB92jpa0NnMHE8PH6nNSXVBcVOEUKNXrwemTOYFh21Wvk9BJZcexBc2AumWBqgefztPdpdye4+CAI/cBa91ZWWSDqjtvnvrS08WU4XHNwmXmdgZmYuew0e/+E0RSi5ZFcp2KSk3IPPPLiREBbYatVztaltOk+543siewzWSosN1lPtvS6LmRVcILA3pHfI2Kai0YDX1Q49CNofjt4Q0DiTQ/S0EXdAo8VZyeLJnQe6KHR8jPyWrlmdrGC1WvMpYIU4l8cHhLn3NWXPWkoj1cT9gC712kj6zRgA1qY7yAClVVTHMVi7LoZq1QuS5nI5ytrkyEMDI7BstYfG43pgZUBt8ZyB4iWgluKGlXcw6XR8L64gbb9XWgbh/d8dH/749uDV+eFbqF+BdaxeKykId7g3vbY4tP18okhFv/FN09sBBOjjpRaYh7ou+miQDzn7NJdLqWBtgXI0s96IShGjG/mEPZrrOJ9k7NcGZ+dr78heuM4nxDFNOsz38yK/mxULnt05anVLnZ5GG1oFQIuL+Xr1ktEl3KsTVwYgPcQgtNNUiC8rKoU05zMm4nPOkkWZirtwmcRzkVzHynJtjYa8o09LQ66aQSah0jqxH2rbKoWLiipKAdkUq9VW3qMeo/os2rqyojIeCLm59JIoR62OPqHmDXgQ9JwwU2eDC9c+DHFtLIwjTcww4+qBuuT+WbbVYQA3H+Zt8EM/d3SGYdqgxxiqShMxTrU1bVhSbY4FpqdotF1IAYA0HRiR+ccEVSoOizQY+KcFjc8UjJ87VFyTnwwC+pUOQ8v0J9dglg9xake1LZttE+dM2DlL+gRZDTXPCNgKP+iMWG05sE/BM6rmTsKiUXCu/DZi65CgtxLqKXwyvy5yJrfTcvR55JN/FAtvtuACBBg36YR5LMWbEMQfMH+gJvFjL1/MLvEFyLxrH8KRAg+sFIp6tXIDHgWAx1fFaR2ddaI5yyylB30lkkw3X5btL1UV++NyXIaEzzh5wNbaLfagNaXB/F/k9sXI7TD/LRXX2lVVK/xlAKkHo7cU4FdsCr+45+MrIJ/RKjvSLa4H6Y7+N4etVMNW2g1b//qfwQb/c6vZ0f/XXU37pHIFiqVF1pfjjaC3rEJwHa0PIcfTOfb5BueSf+a5rL/rNm2TY5YjMaM2H1VNf9Dx8tZyCw8bbyucb2Dmq/3C7lkYAMj9Pw8zvAMRXcOqddTBhEiy/708DeUxfu+jtTUW0GWLrJBOQ+tJactsHv0LeFhLkTq/tRhR+YE0eJVuoBZ5fR89bX1F+cd0/oPUf2jSx7SUdrdkHYyOryvt7stUVAeI8PC6KDW4soaSrls8Qu+RvCgZcl8XgR5Ef5WlG5No7hKgGvvUNGgzklNATzktzyLlDgA0HiGBti2FYGY9BnZp9flY72PC1mM80Nei/3zIJG2oxxtyi8KAy0/Zdzx82qm6LMxJEeAxYfCUUKhLbIC6xGeiLnEP6mopyERgnVH0kcJNAwJOWhuavbkHMdFWK18BVfU3ug55HcpQNj2uMVQjp5BT7Thm+8iGKc2LPDEOg58LkqnyS7vnIq4Hk9aObN3jecAVbSHTe2QEsVrQpIoKDbfJZpdzUoXxYBDX4BwrCI83gPD4c4nmFoTXM/g3uTvFvOUPYqL09hHWDfoPKPFcCguK+4QFOS02FRYosaucQ7wxui3EfBPivIf/t27FHv5fKp3OzZJHFotq36loX/DSeAo1dUdfgYRtyhHyHjlCUbUFJlabDYFJw2L7HtiKK4iMYDMhDRGChhQOCEo2WdCvvqe6N2dPy7bDWnNP4ero2dO0/fW6PU1Xq/QBe2q12tjThgwjbw+jQ4YB/j4ow6g22z4dUetw0hZoqFfn6cTa5C/iLIck+MoITFoluMjLCD2B/DcOkDIos4GFB1L0tUPY/cS8vY8aeTWFPxvCu5zeWpC/z5YooMtNoDGtqsDGDqVLXhaKSiwwolXejm68ryyrvCJBa6iJV+QeNu3ZLu21FdQa+ZVS1MV6SWMnHEiw7n7e5F621GNsCFTPuEMDFv5bybyOj9/1yPXldSuRg3bd7b10U5pvLKHfVLDLC+3JtQ4SN39aVpRo+vJwgsd2bAjO83QS1oz6oZFDkEkxg5CrsrZ8CNlQ/tCVlnakhS7d2eb4oClzlg9VUEcs+yKtWDDe6MyaJhvksp4vsPPnYB58rkcOtrsNYiHtIRbyKljnmffTfT5saz23ShbX1lSWgcdaGcKDbTiavdRihFb/LZN2ZbTGDWqx7HgslG6MAURVm1AwaSMh58xVVEAr4pxD0JabOui5Y14XuEI4+PJhdFxZOdkdvgoeKxln+cThbD0RNSYHVS7uEeNjPBSX6TDWA+vuVLGRkF61/jVEyn8amZ2vJ7N7lmhz6kNsJID/eiv1mVSqpVFtU6nFF1KpSv+BBjhf+yjUFlVfE+mtQVYgPDVoz25AenG7di7W+9riTDn81NbotSNBnSig7U6gwxy235z2Vt7eOwtbqV0ot+z4FOVn1sVH2zzH7MpteL7g17ZxFEYElO4kVg6bCg38eIfFEkzXv0AL7bYw9YIyare9bjUzy/dxAuk9bOcA0iLARsaA1vXc2DUZjYQfYOSZB02atSatyke9mzKqd/l0OBy2652NZBt65zA+TdDhYYLS9IT5u1QnhAjcFWfGSuv+pdTeYvcvZacDDF5zG/XmWHvZh4y1zk/90hwfS29glBMq9j7kfjHIwNVTMciw0zM6pxN3cG6TzQ/dt/UI2+ujLErXfIqeL8VCcMCnxRRwqYFtaGmLUN9whwF4XiUfA8O1SNen0VqVTetAtCxkbVxKKHGsS9WHmD9CkfpCu8Scp/xXCPJu1BbBmEUifHjrTjof4rKeDSPSIKBbzL06Oq93+G1S/mxt2eEr7aiXsfgucmNUdhgQNzftQs/hOuaPlnxMSEhg/KTyZLuTC0rqHogTPDOgWzwwl4BagGHKj1l5w8pAWmFE653RRjIXzfuy+ASeweh1qdIaRN/7AnKegKnuFgpGfdcT7APX3rKYC0D6gIKrlvHZlTvjeDraewi3vKxSgGOWU6/IMXNB7R7oBx6aznMv0d5haY4kDtvywG0B9nzBvKSYgRcaknLghA3to/OXAhDwz17MPH/BF3CUvaQoPqaMo2wEqsnFQ4JjFud3xhlBE/pD7wNn7UlhLJPAZGe5vU6Ta8/mDjg2D3DmXd6hI1wsTbChWKcO9FSWBRgD5HURxudwjTvhbkCP2DRTkc7U7gWVRuQN2G6E1GzaTzc0qMpbJ84y24/Mb0R/NagyHa85SWkVNt6WjWiJ3di1hekcDKvX3oqvOG4YzKv3of91eVmz6xY5Z43G4l/1iO7jJ+EcrQ9/aKLVhPfzxLVoyuKOU8O1SJ7YyA1dQR/IXlKjIeuWvTgSQHU/rfOz+0qL0FQhgMCoc6iW/LchrHR0DPLBWtm+gD8yNP0aXhzzrzREoU3Phc82CthYufkO4jyhuMmVkG4aUMoEu/xTBEBuP9bJ6RjAxhIg7kqALCyGop7angKDiRhYacl/PHCaVW8fYGetwlVKMcIDza7ts5mocWc94oAPDzkq60Iwdtphb6C12Ng4OpAn1Tl39QnDQHs6xF5tIAuziRJpDddrIrvJQfhwfHB0/uH9q/2Tg1eE5o1jgB24F0/wRcG/zicM1uHn306sSwhyY2qdQU3ysD/pVDld1GfK7VmJDLbcUO6r1VbzNm+fC9EkbWXkeEExRVlq8w55dOO7PciQrkC4Ykx4/EXLiH8XCcxB4pIgPX5v95MglhPcRpIgXjnJYTaT9SEzkEZCWvl24Jy85a4nUVrHipibN42WjqGOW5k68wwb85YxUUt5arBEhqgml5hyg9A6mn7ItwWt2QewV+s7ZukDjWnSBrGJg0pdw9b0IXo5R9S4wfWl1uTPPmetbmz9RXMEG19fQhFrUi/Bgp67TLh3GYtqhVl9p3VrwdAcvaX9cg9Qhzrkq7MF609XWoWuOXfpQpCLtcPNT+zX1590+uEaDAt51evV/OSTt4UJgaI9TVWa5DpGT5uu2FrnK9xoH5Ino9DD0w16aEOITsneosx0f4qGaXbFrAZfug0a32bdjL4Trv3bNJ8Utxi/D00Jrks2xW7kOm8JzFfVbNqDQmchLIBn3fi/x8pYdeBq9+yoerAz3aPUDgRuknQZKcon0CwJqPr0OgWa7U7nGkWxhN94h4EMKCHUCTjcTFHCjIVFv50rgizIdXTeNtGV1U3YubxsaOisTWTwNunWjMHSvEUOkc2Av1C+uvYXRGvxzCCIVf+cyVR3aAdtD6RRDVex0vtrTAbkTcaNBe25e8W17Fbd17l9pxX2jZbYN2CmMOYWZGQrBoN8MMjax1IL4HQ0IeX3rYF8EfWnoKGTOnpxIdMbTaPF48koGQz8af0u0VS+N4+m24vRHnv61/l3kWCN0EoXnRHZFKQruVqZshstWIONVJOHYT9azitOdfCk6/iGeZeM5V6SFYB3ROE9Wk4qbnJvXUXT7closX31fbT3ZHe8QYS+9UO5hSBNnC9ACn3DSm/vyS734quC4lsjtOMihogeV3RKF0G42L6CMPtfs3MVd2q6gBTyY+/lNUs+Stkbu0kTBuuRfJQqio/sVo/ERkF36iDedNNyKaKbGwVKN2o5Z9Hnw7cFzxMbnqctyLfhW9JFd5Kf0eishetifg1JRRoytfb1BYK1JGMxeut3tUJauGzm4jCBllufTeVtZKLffRkabdj1Wly/hTczMjxuMqutjrSZhrCzY4Lc1xH9fGeXeoxsKDHplgiauVaiJbolhTrhyp8lpTEd2sykKlNDYNVGg1lL7q6lcxWk6GLDXtZSv/IBUj/JcS1tMx/hHG+MijbUk8x1tLfBwN869kWwWj3bfQYqK5V5cTB4trvXeH5qPQfu+IUOvUEwAAonMvP2v5OosEEvtxUwlkcX+aT+28Z/nsE/d/pR/0fq1Oynn+7Odq6o35Wyde/FX+UdG+eTYuYHq10tiiafwB50LMKnA7H6xsrBuPcCwiVRHi3TSShoosI+howucq7nGXYYAFivpQrRCj7l6WYkdZROPLkhE9RY9kWr1ASjCEyOxkaomQ5NFuaxuoLAVKCcbfa7vj/OBMbqtq0cvvzwq3Vis1QcyhZqVWyFeRxr7C9XEJEkBIs3foDtb9lDMYIdnaVPV9TmhLFxvxEgrGvtUD0W9NqIy23wyeHbw5PD/TfnxwfHx4fvMJROI/5MqwYxm5hisFytnMYwPPISFCqTpGWP+oCBOmapvQNVZ/mBY1XEvAioG85NyGC/tcWg0M7Hr4vSTYxVZ5Kk5X1+RujUuYl0HNPljh6ew0dZk7eSbjXE17xHfL2ZFV3LIe4hWby+yFJX0aEq0lbKuC/N0NnovoQTODSjtnSZZocwS03bRt3GIul3Oqzf2cImNmZWjpUvzcAGEcN0JLE6f2RjelY4gI3Ri8ypZBMelt8iopVErUhicgU3eYAye12U2lXdbylkduoF2omVFpRd0Huc2e/3Yel3Zr/fH32NM/v9Luj3ObNDAO7RfQlzsg00uoWh7fIo7qLtLBvTPo1uMS6M6X8VIIzrbE4mFguG/dvyN/cy6Jh1MBg0OQClK2v5hC3KzFyexk3XAgcIwdv1UddhEuowiXamtN52dTtCHzNhlL5586A9XGbda14guswLNs/t0zxKMt+LHOl5f+KXP9FEAAHqS3LjKGZ+H3syruXG+P4/uirAtO3UW8+DajgcBhcj+44XXaaNqaWzc1bf55FRm/scw3x3JjNvEG/KTgxoSt+H7W9mIpGUTRBg7pCg8p/s7krKfl7c+k8o395rkCYCyGAdnt2LhWCzucAIlJ/rK++IS8z931CgVeucaH4AxqKMdM4ebffXmAsLrNAMhz5gg3qxH/Pt9DvBKuqsmG7RornBVFh6jO2O0u/2dnZlFsqWcSpXIqet0k8Viae1zACYyHzYYIn1mFtJYHKgwIetcWs3dkQRgyygX6CV67LkEtpwS6GNqmn0aQCunVRb21hgTlD7pCofUuJssS60DCehRB/D7lgzYHuvd/sBN759wzsXe1f0GdF1EQv7gq2CnnilnYMGRlKje6TktWctFZQsykyeJbztOi+x3juMd1xYeJ9w91IyiK0VQlRRpEZg8B9dlcj9WIx/nimy6DM+5gHd6jQ5NhIbr6edhmUxnCoVmSbibhThpqGxUUit0SWkOswNUNrctvJtENl7O7vBd+Xjvd32lF1r4rTDmliKGGZxeZXmYCO+t8sx3ozBA82MARAoy9XpOiI0do9CuPnxCBhAl8lkAT30Id6v3301qDRKcuSxlxf5Nsj/7zDBj8ocgQuubWkN583uMf+u0IjDe1hIr6AVDrcXf+K2NSe7HjXqA9XWrNeu9NJGwFbW681r5zpxQLr9GmhFuJ0MgF78R7vrjSiQ0j27valX2K13N7o/ynUnpdThwtlpyvdVYiGdvPvbwdvzo4PXRwfHP4EZWf21Wa3aZskodW0zoXvWXntTlQEtey/ksnUhG7zo3sbmCla9qjN1v3z5gWLimmnqAzmbhQIttZ4nB28utU+uqG59IxjNv2RAEQCyaBAXa/P7WIvoHK/u+PyQ3wis6ZfWaeisCane+uCfCnpRpw+IPMh7e2EdistW8gYdur/5ZjgvuFDh/f0l+j6EjNbOzTUcnp7RNNovy/huCJed3ytWRA8J7gfBcBbPbeNZywWvFi9iKsoa20kXNpkArA5vZnuYpQEtTcLhwJC3LNodsTrTOnsc7QUuWixP2VmgiMfydPes2xWgtY324W57ftlvAzw/9zpSqCMxXS+VZJbNl3OimiNovCY9Kp1Wdg314a996a36elrzgTFoUH6hvamzRhtk1kJoZio7lBajSErSOreyQDPYitCUA3USc9SSlI6XPqmHItU0GDq+L/+IIQSaX9VKFklOyAD0Go5EXEIumaKmXp07RBRz521Tmd7+3lpuSLCaC1bexJlik6UmpkFoQXIzMBcS4NvbnfiMUWBqOnijjpRTbLjISzYdq79+EHbltXvF8qLzc3ghvwQOvxwMGgWAiLszHWyuiupcAExZUO9LY+FbR7xZoQnmrUUcrUsqBwY5YAFh9qs24W5DiH2nrjl4roltqxnTfvdMH9p8oxXjZN651i0f285aDbfZPm3iLm04N+t9sIRQDxIudukAeaVtuvhqtdVgLrDE4psc6ceGM82NQRhpcG3TrChK3wfbLbuXbRbsmCN7fwcXUnahojA5xltl5Yk0+cgpxDlIk49eFnPBvae7u7u7M061hbMnruFPkU2AIX0qv7kIaPld9NTlQu9lxqqgH5ECGNVdpgZvSjYMKw2l12XKvSz9iJl0PVHGOcd8gLKGm+Zj001Ql3xDTLXls1bu5tWKmcyDxdT7L23ex9z9iJ3J4NLLFQZDMMxBaDJN1ZdCXyKSZdurt68qCagyOHrYJdlMXeVKJtosuqb3GriFbu3VdGf/jd5pAFTkLaTjb+0Z8r9nHqtVzwy6rvH1w3IxW+dwdvvBt2dLnFu/q01XHN9Vo4P2F9Sa3bHMfDwpksWM5WLYeBOouhmqxvtqjf11O91xjUDGqa/g3brcaHD3JA8KG2tjghCAcAaPHJ5G/M4W2OgEoHW20EbHUgLnZUV+pV9mjHqY/TzNrwiKtoOQXKeTCcvXTUEtZP/69tyjbVmwSoprOLELLS+NHi1ZDvYFH44OXxazeZGzXICg/uIMLrC2ltCJZKaYrQsrPFp3g8531YWJdtYKZG41Kgv62lPVoa1uEw4121NGxYZOjpRrU/xjy9Teb7oTXnSOiEEqum5DjYveNQYxupwtt43xwai+tT6W9L227+war1tVd8CcDhwnansTOjXIZkdaUeGiR8vOj2BbYNrV+NGyHP5epLlPBgRmrN1oVU7Pz3RA6rPIbDjyWCKntAo31ulOZYZQ1OXK34f3K3LtIL62ScPG2twv1tt+yYrepx7vGUWu7V2LRmbi5bRMWT7J7s4hG3vIhvr5bTxjVC6qtA/XS3yCRtkqPlkEATbr8rGKH8aG+LcKl2hED2YE8kdXeO8NlbNqs7UWtqAb77IdqvkBu9yMOm4tZ1KFfvcKDAYqN3w8FIWYUwL/tiu1gkhakVDhi748EMo9Byx9sZ4uiS4kPMziK7bDb64ef5plo4WYbn9DHy3dqnDk3T2QAfW/EKhlHNuWHmONhejXwya2fXcbn3xZfN5OHFNH7ZUWATJ/A9rZ1zmKZSRT83g4qeifjZg0yBZtkC2qsDembgMlWB4j/RrGx/mwdjOpaB5sogD45fX++cuf9t+8OXj748H5rwdHh68PHZ/6en8+Gx5rDwOz9P8zUPngO25j6DMTqwFQhRJnOmL4nw9rX3F/TNJun22Ss7be16Vek9BaHnMKeHvleeUEulFIq6sZah3cUAzTCbUOuUmZYycq952xSxdgVhvL9drMir5VE3WcsLaztYKMYLU6PYPoB8NpmglW+j6Lvm9dOniDDwZEOXVM5DvtWULTxuetm239966tb5xhpNVCzMOSSnIg7bTyWJ9w3d/0yG4cuGh0nxsAu+8iQVso14QJI6HnQiaSl4G62Sf7UVWwZpoW+S/IcPCmhbPxSdIsr44DUjbCPdSxZEb5MI4hSEwR4S/5LjY5U/yuKNjSD94CoS4jVRsguve9GRzg9Cww6jqgUCISx9mT2s/PWavCWqh4/Srlw3hWApw3nfDB5qJkQ2jo0CQjj3T8zJRFf6M5GPFV9MmT/wwVcw2WhkNwRqB8OPEFXb5W6oojdgUQgTBFdSGXOc+xNKlL0fsZC8u68DWg8fpNWr/5SYh5/aKoXxyxLL6r38AVnmQx517psU+C5RMu4ytKzFIuYMPQSYK4QwFLkiVfzKUqBcEH6PlIyN8QHo59EhGvKtl8appvNK1bIa+lfFaABBuD5ZbsXwsGoqwChSoHkyvm6UEQSjpWQYrHZIf5vR3iUnjarfym+KgNcHp7qhfP7qm4tyenwTq6oDQGevLpkycBHMMK2P2ZXZTdAVqJR1u2gSsb7ud3EYnzOwituD9/W5TimsVc7EUknm/n+nF7r/H+SeP9E/n+uFiIa/kth5/6Oyyv2+X6sfX+SeM9tvsyfslyUcbZXkSSeDuRD/Lbg0X9ji2a735j2CVbbN8y3ZssfVKXPqlLn9alT6H0OD6Qg+bxdj3eD1yVLrhTqnpbcKs3WfqkLn1CKj8GaSX4DenTkzTOSy0RiCAFDEaUQzjFDO947NMohs2rZKQwRYBFSvikPtfHSX4SpbSm3sDM7nuVqFTfWxFIUS09qVGH4hdjfzgcsiD6vhUOeQhI0OfDyzSf+Jx+u/ufgSrz/eWETeNFJsBgA0yksY0gCLHJgOo21Ysq8Mug4vKiNTYNajZDJ6ZedPEDRvjxQBp0UeEJZMYfS7u7xDShJsSWdDijcaRC3mWRPgt/9e0UZ3rxS6oDeskIYegiA0uW0WvYl6XaigWUL1YrfxFZyx3QBRjr5nfg67oYDPzrU/JpW74jZ9EioBAnoRwMthQ7My8LUcCKg7v5u9v8fVnMWSnu0CIFrD9eAlbMxfYJhgFfrbbAdsDvUmz/kBWXg0FiK4egaLVyitBk5ofFdAq5xq5P3fbP4CSCpzmu9k6RCCa2uShZPCM0i5IgJNIkrgaTpLMVQOQ78wxyYajvOgb8uihnr2IRNwati8dZlIT3DfF3XmAXPx+/ezuUYwNiOQmMBeokuktZptShCIGuMTOCEl3qXV+tFIujAeJBKUOuA+csQqgvCUZZFQwlI4JnsDbdS330HKDTaGJgHjwhEWyy+G5bmsIhET4dDAg46QGFM7XM/3J/Im3lJ8Pio1VeQDnA7pxeRRaR1ejJBbEmwWTvpUlEOSLB6e7ZUJTprHa0mHdsTRRFV2O5AZMhlIBVRi+MObUvs+ISamP/aArmVJuEZLbIRDqPS7EDbgzbQMC5TUwVKPlBqIugNePXO+923etlECv0b/D9RGETsDZMIoUbg8C3fL3BtF4/eVzLUXM/Q0oQ2NC6P+mnYGqndm3czbXVwV0ZcV85EsNJkbMx84U0ewtCcLiVv2lpH7JkLGN7Jr7jnw6WmUCzKuwOMc5y38+ibAh7dueXNAYaNwjkLAJksKsK0H8v6fqTOkiSqjySFJqiYI8Ynxc5Z4p01fcGkpkUD6ukUqtghDM0yFvqpLuwCmfZVOuO4feop57U2gZOCBGMcWKAf3hl2hlejVqpphY5mmML0M5BsGNPhoRQMaFJUPkaBaVRqcQnuf4l780yoEVUDtUK0Tgqh2p9aIK/5epU9MWL3dCGLaCk5YIAutE6vPN0Ni9K8Uqu4mrV4dbEIHz3+TnjvxSTRQa29eayZlU1UghNLpa+i0ChWX9C6BLhSbpAmgn63EcaAKboc/+bvW/AjXmoGo+Q5GmSulJnhrF7TmB13+W4tNHWnsSiEidHTP2gNcUD/7pUDzPiI9lqcs1mMfCB+EMWAiaOGP6hfX2zjkJVOb3KY+hb/pCFKf8lvrtkx2l+lbGIuc+Uyc0eWySYKgr7SS6rcjo0lFRdiP9Ko2I1voYYomtFZURtoLIksEkEZX+lF7Kd5da50OynU3amqM0K8QW2WbPp9T6sVv6pdIklPx3svyJnwzRPssWEcd/a6GDsNE7AEn4utt+XxTTN4Oa3WgzdqvoK66wbSHfcLTUk2dlgIIfSLPW7G+6lPQIVFtTftQjtwNegailKDY1h9Uf7s9w0KBoDwAGV8BdaQFlp0rsrELaVn80J7UsTIyahmfl5wj6hroIBKYE4tmOZmmmumbpWR4RIC3i/UDRgwm+MMt2Q9LivOni2U6gwmVtYA4uz/Df5ZDi/KrkYzrM4fwzdkWAs5MJhIDLwGK5MYDzXiF938b4EE/oe8dIMr9ydpFjkIvLZpzgRK+gsZ5MV4yKdxYJNgp2A5k5eRoe6ShQElWiM0xeIw0rwXWLYtlxLqfZQSmUCq+Wne2fapdRBNoMBQnnUgGdpIp9y/OuDnYVfmKbHfhpJvRB5/+PR8cne3gtCJ0zEacbDiyPGFxnmHshFjPZ6+svKAw099bq3Q16Aj+F4oEAG7f324JMLep3mwsmlFBLYL51IQclv2IR6krjLmOcXpZcXAXZpBCGkagHzs90XNIswiqOEG2ncFhbRXhRFeujj4nT3TGams+LZtiEZw1pGDixRdy3TAOIfPbOkjSjhRMcENaQnu8Bwknd/MwmceLBsfiPPzNiH6s/kDDyFdkgQptFSr5TAAImpOiONzW8pa+3MwXJHe/S19enaxTVGFsDvmgPVfbdvGJsb0ZeWX0fIVdJpqvLt4oEKYyqXAPJYGtwTotB0tP4+W618HnGboarRndOjWbuLR8tmamVLTwFiyGZqZWLJCKvQk987X6m2q4v6yNS98HYvMvtMk70ilToVRIWWtBrpyN6oVOuOqz60UdW5htXyysiucoV37RUmBOXSlA/NrY00/Iu9f38a89nzmsR8Ar+LiPvPn+5qoVq8VqimaAeuWItyvSDtHl6/GL46eL3/4c3JOdyQB0fHQR3DCvsB65SI2/K3skJfJcviUodrbYskzBlAKYE5U1ZmvHsoNZtQqgekpl4Pqgoq+dbaQegyNjRMj62Sar+zxXKeKLGc/DjkQNRDoh2k7iWAppUJo1TU2Xi7FqScJ3pRoHYy4qtVOfaLiI8leRJK6lKtCMiDIUSQCIyCyEfTvSD6vj7j2iPMvDplDQwvgvHF8tFSKJszCpbSF3A+RXUBPPC0KA9iwECmiWXsRtaN53NMOUkxolgQAl0kxUtJJAITbWf9Thol/WDgZ4pgiS4kUfJomYKtjIt3NaFZoPt6bIjMrA8mpKSztZE0zrLi9mA2F3fh1l4VVFXN0MUV/Wbvm1BHeHj4ocbjytdpkIyySGNaW2lE3hdcXJWMC6XtwFcKEUdM/1IrmeYQ8Ab+aF3TBLg1VJNbk+IV/ebJ839/LPjkxZ5RI9RKK4Mkluxfbf4OmJFu2Lxg/xoiTMv1rfIHfp43vr8SD/r8SjS+Zg/8nDnfZw/rPRONr9kDP2/0nn58YAPpx3YL+1n2bvrgZvw4y4JhC2HZ7eZ3n9VuftffbvrgKaetOaefN+n0/lmnnzftdIN584e1yN0ZN6KvWJ7MgMuPIeClvqDAuKGpdoHoMOzWO2JXB5/mPjmlfnBGgqFgHKTD4wsC1yXBywquzaCewWjTAedDHxy5Az1kxQY6026NS4zvazfRCxG2LtsNPm3vRrhRh01pSlA1psUmP9x96cwmnz+zyWfNbLJ2Zihx+PFh6JCXDpiqJh52vvNPWbuRNw8cR2cTDx1Hx2T2J7/HCfpYPKClePK70xK48WTx/EuPQnGjAWaDmn14COQV0mUDyRXAKNP0ymTHrmnsNCJkRKQiDyUAaUTmGQnJ/LqMOavLrklIbtmlHAoWozyA3Br/0DyyZFiEhBcKU2yKW4BqnQr+aJlXzrrOGmFmGvQ86yS5N6ZuqkATOIXQpN2moFRIMmEoQ1soKEAGc1qULL3KT0DaFAqK1DnLEzaRJTwScgu0HJKPL6CRYVFehKQoyUZrVtIL5YWn+lZ8zcNm0ZqBRfrmFX32/wDli0z/er3SfTz/vZYzSnfU4Nw5yzAai2JoRc3HcneDhcOTIsOaR1t7xrdFKeJhXchfa5U6qW/7nX/yHX2VDwZbORwx/y/kL5GMn55HWzkEHDS3+n2XOoTPJnL8hBYB5Q01R4un5JqnTFs8pQyxaUQD6yQD1mLez1pCXtsSl1cuqtDK4JPi7QKsdaOtXXedT89MECh3HsbHrEvQT0XtgqaniwgIRAqynMxSDml+IzUC4mq99GqVNTZuyA3qiEXAdZZsskjqYIjAdeZJLLRA6SO7A0lFENDTM2lqbYWTsTOe13ThmYEUTecFyhu/e+uTIlvMIEIeq4cc6OD8Xvc+KzHFZ202ihPY/Xu+mOs9L/KXRT7N0gQ2Pr3Ki5K9WkjdAuNSeCTBomyARd4AiyI6vUAbtQXai2F+adkeCcmMlVeMVNsT07R0TK1lQgrLdS9jkZ8napR1uPom6BVrQK9+bUCvxJO2WhUPAr3if0Hvi0EPMq9a6MYGIg64pUM3bjaZr8cvvAu/dO0jt/axby32T17+9CcvhkrnoJaC2UshrKUAF/LGzFjPzKDmIufX6VT0rFLHaoj7V0N72P45d1BV0Sf/LyhBXrzYXSv+06SKpPtFTXzwhxMfokF8iGhLfD7xwXugpQtIHkcICd1vZJdRySCuGctFLO3uFV0uDVyWMU9YPknzqxBzysPU+eu05AKoQZtsL1tkexqV9jHIo3SMXMsQG0fKHePPFlH3rEH1n2+wMjlQ5QW0XVT0AlRzcKiA1xiTmCckJJCeCUpdjouPyRDnM4X5kFA9QfwcYon8Zqn4HB7F7gsbIaFkWvDh4v5plfTCQg6S85bsqTMU3hpKGTnUdBpZGmtSTKecybGU1VA+XdDcqVMPt9x8uKkz3L6dIuSxL7bZYx3Su8IoHMdogdP03tTGYsrsCpX0fqfBlTJyici9xhREM8lG7W9a7DD9GN/bCbYZfslYGuZv2sos4Tf3zNXYBimZPyukbfDGC3TFCntN2CeUa/jLOI+zuz9YyIBkvGHlZcGZ5NU4ExAxRVGTl2gBz6U68jbOwhR+gL1wLMJcDpBUxq2g1k+esjFRnRCpYhdjojpSBXxMdGeqpBwT1aEqSMfkNs7kw5lWUv5QFBmLc41YVySgSVTniehYk2YSiPb2jtYs6MUaayoQzYwgYWBEHi2Tiow8FWY7erSMq9GFOteFCc4oQ183/PlYp61VI7gzXD7SkNxQn+Oe60B8inSXDcBVJASxa6gx4pC4C1sNycfzp7uW+fJD72YqmpYACiOZaGrcf773LYgtmvWW5O/b0nlv+zCfFiS8mGu15vbv4FFdDm9YCU6g1QVQJ//57b8ldULF0Khjf1ik2QSpOVN0AiHS4Gx1vHuNsN/x4r8g7kxHuVwud4WV/TFqRdtVDWFkpJfakmTU11/e+KRwhE89gy8aH8WWrnbdasSN7xKLyOtY2ERXpzUMLxtzDs2caecEw7z93plMWLQrNAcexu06+pUZZFXR53vffradABX6AGgHrrqAPBk+ez58Rir67dMnve4HRwf7b04OfzmAmA5v3x68OT8+2T85OEa/gvfUvH1zeHxy8Pb85B/v1buD+h3woz8eHRxjEz8eHOvKB78evD3BysdW5aOD44O3Lw+cSrLJk7rW8Ycfjl8eHf5wYA/nHT1icSbSGVPhkLF0vy6t3XxfmsL3SAAn0oXidytCcgu3kFJ9AqjlyXBvd/iEVOhXgQmilN+c6yt6ijKDnCVwnUW7ZxGpHwmF18Wc5dHeWUTghyyC7LtQ/QlUl7/rF2wSPVXlYMbpp6sVWKGiD5Tjpaoq65pUBbqDIvVDSxWgSP7VJdA7UT+gLGPxDZapH6Ty89XKz3v7BTXIp3P8aXqWZTo0OfYji+AXlEDqxztZhD91z6o1/Alltp985Kb2qPwCrac7xgUqmSL5yEREzE/Hr7RR/2W9b+6mDd/Blun9Gr5Uu2VtFZZZa1/5CXo6Wd6r147QXcnU5bV2DpFTTn6K9ioZHMBRtSE86e+iKLL9EZWs4PwyzePy7pX6OAhC4CCbCvCxZZvLgnBZBVXzQ8fKDvzAfk3ZLYbxxRIwhpR1y2YCEij8QccmV5il6imvBf8YMiPNxTf+HsSrsJ6fBEoP0F6mx0/MHQP2S3LoQ56lCfNzmj8ug2CUP45Kc6l01kprm9n8cZSCm+pUkafFPE0gZTgGU4/pPL7Linhim8l3tMiGl3eCvUF6DEMYKMf1RdPJX+28DjWtVSqAZsqXcZZopQoWGByOJaDTi9TDmu8rzMKoQUx/hUGLdSzm+hNpzAjXiH4XLPuq2gNr5nWyO6t/Pt5zR4uxm93x+nZtWLiG7318CX4DLCLqB5y2y6LIIgL/whMIJiMywZCa8gnZZ1lUqpCeEJkwFs8iIv+akm9UyTdQkubghA7/qqdn+PRMP6l2zU9V/g0W6Ra+qWt9Y2oBbxERyYDJp0v5eAnPsyJndxHBP/CcL2asTJOIqB9QVqSTiBSYjHNYskyuifoBZRgKQrJh8ISvzbt0xriIZ3NZhD+dcvGH9Ub8od/pYlXC1czUD1km/jCl6iep/Gy18jOF/ZRTsUqdsAQPd+V9qWnR2npbhjME3yHetNmuxaquML6W2XNaBpCs7LQ8i6Z+SaHDNKAQCweQHZ2qMWA1Iy+BmCj5BJOVCWkpGUUsqD1ULLcAwKRgP33KzFggL7jlEZAH47mf0yIIr/wiqOjc5AgDx6BzGWkluY7LfeHvWmk6NB7ZwwsQcYju4RwT+Vb8NtVRbGPOvAzPQKjqgBXLSJVL+A7tp2/0E0C29fuZ9dvUUSCnH4t0onu5sXoB0A2t35e60syqZCBKv7y0XqrjrBuBs2r/Rkiyx9os+MYpwKOjH9Sp0I9wJkJrSGFzeOIPu8h64k4fBsBDzfqpaV1hElx6FbHoe0bv4M/S3S8iiKq8tYsLQKamYG/UaI5VFb3BRgBoWvd4fUvjZfQadlglvtl6u5hdQvZV/jZ+W6d/9ERlmqazNS1bcdIcYqHOK6mjJ6pIyllx5V+gPxJWlRG9wfcDNTjM6vbcOQmq6626a11zVB8JeRC292gZsVOOikeyxCN0uns2GJAKTW2kzL5GJvVR4iqYvO2URE7J4/QxOSN20pIoHadasE9JAAGcdDAMI+Wf+wKF+NaULqNOQ8MxMynNiUcoOSFByOhtZEKJRKwOJiLq9Of/95bvpJRAhFeQ4tuv/H/uSPL1nzuGkl3pspVVGPxzZ/wIWoEW6u//ufP40Q4UVooY/dikShAz0zLaY880gSI5Kk1fIDWkaRNFEmmLDyEJgUj7/UJN7ZKs3p20qJmSTSNC9O+EpTdsAv7bVmaekiU/FcVH0C6abzBiONZBMiefGL9oPQo14PMEPPchuD1+ohNyuN1aza0diTMl7BUCsMAfFbD+OuZH6lOfqJEQk68MY3Eb+spuUlNzKpuP3EWpM1xKQtR5j0WKMq23xZCo9uaApiDU06TAcZ2bEt0cMmJHkPkDwhJIFe97+blZVr3X9zj32HUxuadaSeXjjDEVHZ7BXjFQnLVys9tb0ZvtWPr7By68qPVTrlyMauoTwuso/YKzIcsWpOqNA2jp2qDzWfyR4cI1IMldXmRq8QV4jZgmA3fTzyHtmN0KXVZURT3pB2RV3IAqB371SUArwSO9H8aszz2bvQT91RWE19IwjaSU+30QVLpazd/ouSgZq5mrrtmYsNkrvaWwV9WEcVEWd+aUbbYSVave+iEV02lr/U0j93FFev2CXnRXuevfPdWlC8DaCwuJUvmBJEtre06G5imarwKjlKpxppZubrkaMNQC2EVWJzIG2gk9pgf0XTMS2vE/3r6MCDjNA/X/87vDt1JsBE9vDvZ/PZASI+ABTlYr/8SWgPzexwq7Nw3mJIsMSpEK6VfpdFrfAwptWQgaFoKV0bLIfy5SGe4PPA7zNzCY+vH4Lk/UUysMp+XGjlgV3H9xs1hI5kpmeM5V5oZ0OrVK4ZFUo9apVpMx51lGzlJjFGZ4XI+srCJrNiNnrj2I216z34ewMZi8wErvRqXUpb2cDiwtW+1AnXYzBnk0N6b063fuGsDqfNESpPl72dmxmZ7yEHCmo1LPhf6GU4Eh12OWQ5KmX1Is3o24zK4TqvLtqQPwkYHtkIp5qYXMPBRgmlM/8sruEif/WX0q2Whvpxmbir5eYRltJL9Jf3jkZXxgWMM08WpY01x1zVNjq1mRs1eMzUGAmGuhkNKIKCAFd+RlRUEc61AHQHWn1KTDzk/ZGUhtMX5KPROolde19HlOgT/HNKCWpFHT8WxoTi3cxDJMbu/LPHJCpqbDNJ+wT+Ab5db8bjcA3bMTcLdcV3mU20FVC5hYHtDEibQKhYkMuuBhDWFmboA6pUuAPh4WFCGCh3GFe2HvEtZ0N0l9leqv8ipSRZ37hFiIB7p2dx35MjA7yTHqgMS2AQWaqjRPzi4LKZFBxYpROWqhUBqxU3FmS4PScRpKW2Z40wS2MqB5yyqTYyP9+wwKTGvr+Nqtw6a0sd5wOITF9gXNadkGTXWspTsJfIhsug5HbCbbD4KjNErtoeVrQRAXJKWlL2gKGA7o5VSthkliAJVgoEzDCPRtqxwUcX/FhBVgEShY9CjBkXKIRskp8OVBjRIaIGGpzztQwvpejFRPraA+ySgJ0KjilJ9FZMZEzCF3ezkuh/hgFrOxRhFksABV05TqpegtOJ+X7AY5/rCkwDcATaimaU+jQ17ScDCDUHTqcmGW8J+V6sqJWKUvgtZ7LMYKiLNb76E0YlXXBakGtmUTESqEkHrSIYo6uMGmEH7/zZuI/BWIvMO3xwdHJxGRfzF46/tX+ycHEZF/oUQanUba+LTyj1cr/7hL5fbD0bv9Vy/3j08iYjLbQgtaJxxZNxEbNtXKEdHGH+cyXxgnlX+wWvkHXX0ZDfKriNS/oV1QMGMC44iYn6jUe/PuGGrLv1iiVOIHR0fvjiLiPJLKf7da+e9ssff7KFfE734r2LN2PFtWFSjFJE4F/l4TwnO0pTNONlKVqUQuEA0P7KUMnSzJnVwpgWsymU3e5QkzsgugkaTy0BDTfHF5Iru1ZFFa8x1qYVI9oKEcdzMGg9m/cAmsNhqQZVOwE6Z6D8MlkCuEQEl6A4Q1vBWqQZeDiqxJ67J6Vu8X/BpVkh+RrKPSvt8epcuhauYYakneDD5e2LlW5csPuUgzpQhmE9/ct3IckJAMX+1PBSt/0US1HpHmqHxSfCTUIrD05sgNaQ1mqBR2zS1qMHtS4BQEHTtp7p3zIkdVtE3e9fakZgVCXKKQAKEXCEHeIwsgK/1kYYiLoB/utJBEJibFHQrsEcoYfJaEI+VvpJkB5EHURVKl7tdCtM7RosTZHe1FncZZDU6ZP7QXvqX7rMfZ3lQjArHW9jzlP0urCUxzvGag6uvmUN2+XHj9kuED61VIAwvkvTSRLF86UpiWmArldwbO1OHFE/O73Ezq5iI/yCfzIs3Fh6M30a2zBiyfvIc3wWOyE8/TnRrJV1ynkEFk6JxWkxRLu6up1lJunUwFKOqVOpd+0MR8Ms4WAf2yjHuvu63jpaEeaOj9xbz6i5fEuVfk2Z13KZNCYyB5aZSM1b05Kz21tyZKLBkp2loj9holpjUOzA3yKyrF60qMNWocDxF9D1aHfuOWoSLoPuyqsryr6nDOMQZHj3oH07hBw2YoLSOP1VfOsPlJj3C2pmgl+eqmlpAqXWstRvZ2ShMflW/Rj10DoJ6K2hYdpdhwKLUku3FRqd1JKhoHQfuiVBJ5dR/44h4cv2wtoDAabt4EYGda9gsdzL13alYUppqpXbsrtNard+QEUkrmRmy1XZqD+9K0KH0ZpHN3xL9LR/zx45q3L0/5GV3KLQ2VdKDQ3kMxxSCCEBpJVsiqKkrpNToKKh3e1vVqdS1FbGCFDQ/y660oiuEJm9iKogQeZDtbUZQ5+W0XeY0/5Or4nYfFCj88SzkKYr1LJm4Zg2DHJWQXjfOJl6DZn6cXE+y4Pb2gnqYtA2TbUcp0jzIkDegynYTXw3RS1SrD9fsV5fY0LAI1CKp2WRUENSQqCzvAGMt7VqHBm6iRo/koGlMohzIPdFeq3SBwe2tcg7LDmm4OGjOuNLJx+RLPuVzkVadyCIkSJNo6SUE7bxfSQUuM1mCzB1JOhR8ToxFjQF8KnQjauWVUb4tc9fc5vamPSQU3Zm1i7ii6TLFO464CnNkpGAyiAK0DoBm43yyWCCz/0fwksBxBVRh1ZMalRQ1NaW6M42R7Ov0omK6w3rUYdfUF9p7qCqjDtaZRHTfTurx6QmUqyt56aZnTmC7t97l+nw8h+ONqxRHTBrTooK7Vu8B5q0+DqmCA2K7jwjCXBRMPlbYI7voql/ucGnjKqwhMgBqet9qhcukk3wh7sPm4TsrRU6MCxzYaz1Pgl5w68/Rv7G7cLoL6buzlDt+WqjNQsg75ycNTW+Ws2ULaXoKzKqhGJhOIx5w8bugp+lsqrh1VWRetSAta31AGMpt3kgun9vm0IrjKGOV9QIiKPODlIEbzGEAmVGDRTGFA9sFDTQbIQ1stMAgbW9BhPqyqNqGhxTOGVmhq1Cv72mINotch+ZXZ9Uib+li8ZCd3gbLXBm+hqURN7BeSSaNad9Bg6QJXBN/LNZrZGe0sbWEjE0PaZtGxW2BGGORF7uKV/YCqI73uxlHVrCPbeRti3RoBAENTKh6atnBtWWu6YTxLqelQOe1aIN2wY4ZZIuDAAQRvKlaCWqGhUC+H6P4IcMhBs2DfMXJPZbIVRu8ztQjoUoU0L0088zqxra2mTgOaV+oOQCMfF+SAGuvkly4MvwTfen8BZ8+/wONfHBD7i3fJwD/VU54DQ+8DZ56xlagpNF0PWoMMYFLBeoE23g6UyJV1LUXMNo31/oV+2WlTY4lOcM4l7Hl1DknnEMU17+fqPOW/MDCZa6rLpSAOtOH1AXEqWPzAtDq37B+MixmtdRmQ/vtNkcQZe1PcgtkzB6p1icexTpostSthhsY64XUVFajFGgxO0dGEXp8Z2X8efB/tDgZci3CtU6w0C7CyKtOSNf9cLi9QG4PB1kIxx5qRNfU8bVfAvdkCQFxPnHnausibFRPMHugVpbfI9RMZnRIZmYZQItEfoUQK1+0sBnkwbtARG7GXJZxUSxvSCmNN/kqQXjGx6w332R2wHgExsCid0glM3/7WYnD1t113Tsd+B0DdVFaMQst8YwFWykFYE1nOkpzmZw4JtVqlrUWAPF6p9EmC7T215ekW3dqWmDubIhMYpBNQp7Dal59BptTigStjmUhbqwtJV+8NrJ5jRHW5l4XZnELXLPqW17cWEKyI4x7KE/OHdbURVEZhqJuKza+iHVy8vQrWIFvw4aQDb3XuQDBfrbg9oSTqNlKxm0/0u6RzbiaIDOudfxNCERpUeh5j4AoJ29IJatwWddSbBa43XeowIkoQwGlSzGapOLdswWWgPZXlnhuSepMvcc4n8vOc3YZg1JNN4I9pbLS4Nw65vv+vmFC02RFLinLCUVfXOJZAB1jSaDdoAVJrkRF/V0ocvKaivGkrW268pmaaX1W2dLynqqIWq6Yk11xqF3Da5dtzmQqwZktr1WrnLZVGkvkttUhH1PaU3CUZDb4qz8bNAnkhpypyo/UiOk2lIqpCQzwnyCtbc04aXfKzqFnQwpH6ktjyHdYB+eoHoXE+GOwPU37wrwUEslD9gGDWRExUmmJTh0pqy3ZdYdp9fyuKGi4tSjpnHARAIKfWxEPMjLYP/Ayuf9DAm4rax6DqUWct71ch0F6Ju3aXV5LRoDLyZ834SKWD5DKQzq+MONutgqcV9RIg5VbWi4bOc6F8zUjq06Yn3M1VuQomR8oqnUzBwRO5Xb+m/hpKGHUcW9JgZYMeVJ3oxPhqLB10pc+NVqMbmctgoPXothhGQECxaOKDLyiGB0MfMOgjCGjrg8FAa97dNops0mijyCbnph1RqdQ/j5SVDv0UdeWB+41dHuPaKc32y7ZZp7TkwZWypBqWuaYUWtj2m5IErU08tebIGOuDX4QWHtSFKhBl6WjMtU5cq5L32DNTvRSXLBaHuWDlTZz9wqOnrZdtXwVlZviTruHanoJliaqYFcAGRI9MgubcdSKYNHXvrEzjLP1DKaSvLZB7ifTZS02IR0twPwaVieQaTs8U23B6ZjIDQS5tfUQx6+xrmUHt3zGHbWOXMZzQzqNlXHtta+Wos/Hojdw22EXDI4jhoexCzXNkvQsbr3Bn2m0pgabW5morDF3e8YXOO9EIy7WRy0SdJ8787JygEY75rpVErTJufySh0XyjgNOUd8+keUDsWbUOT/cXjg2fLTRur3I3fS4ln6Ncd+0gEReD1H4PjmVGh1F3y3hj3C4LWfT96R57Sp+wp/Q5e0r32LOzU7a9d7ZaGSzCcsyG0WE2ji+gXflLB/EQHSZhOv1GT1PyBTQlf4UNdKGK5UlsvGsuiWPwgiKtWpo4SXlDdW4eq56lDewwv210056LxACVabgWO0FRoFUf9Rm2kCe79dyXSk2iEQdkvtHa0e60O1UwwrRl6dT/5KgQTQfmQutqWzWullgs5jpKBETfGrkNHa0dnMTbltW1vh2qCmKvMP/5t3sGwwqNY59/u0efPO1As6xqtMRuPfYZq0O7p4Z5ai3osNw1itwcTPg9LHIZAcRKNVtRNq4rJJJIVNJ+zBVGFCNgvQ86L033Vh4MULypcY3fUaUT+rUEO6iumFCxYhoRrgwJoqS+0nhJ1bUpOZ33zlFB66vV5PHUrRnj247j5vS0n2XWwFzNir6IIcW523otS3KGEzQywjn9sgqUB4r5s24GraZMDBhola1yZra2v968ksWTO6yoXNNTKwCOdmlOrOAqI1UL6RnzHihw/UbFVbE+lgVNR+lEhV2pKoc7WDZPuTMZEJRgb1Wi99Y1xqzZT5Tr+xfGFlJmPpdmiO76mv1ALhdyiVXKG0XpEZViTSnTuFGmYSBNSOzFaG4peeT94TNaCzlHjXyciDttoeZqJYaKGYHDO9I76xMYCpHR7D2ISun5EJkzuKClyYtpLd8YUo43CFY5rxycXqWhimbn7JuZuaR8bb2o7BJEh23O0rbsAZxGhaWMgG8sJg8fcSSFYxFEW62g0Mb4aCL1y7RX6fTxngnQq09ryabjmpY3brN6SiWbWnlpqybPaOLGNuZfx5Uw6gRAnPaUYNNsWRAcXGERbD4xN5/S8oH6xMTj9rBhT0eWpqKBBiptg8lcXzveGqrlb1grE5B/tHQLuP/uPdFzJ8jAQiCpi0gMEYtkOEdC7WsDI2HVFrgY0zyHZbXvgmGRy2BSzK2nxQpOTcUJNesa9Y9bW15bjbpaohFU7jXqGnXIHBEy2qnvsDK0zzUarZKXNzwPyd5wd7hLEEibA1xadKHPpFDVVxzcBlhkBOlOUw3WHXyrI1e2JV0gBKuZnh6GN6A1YCqFKyKWUvmPrlaEoLWwQjSPlulgQHyMuRAQfFtjnRb04T1Wq+RAKtQwgTaKNlR3GEPILoZZ58Bz0BAEyggCa+EltC27j1uikSJoPrUJtAMUtZJ9mi349bFBmP5aMuTLSJuGoIIzw3vZ9uyAvM3+GUP2LnZtzRrCCXW3ALFA46h0Lx/RweAadgjQh8rC/lVJvD5JZte8cGhdkNFALt0za+ZX7J1ZZ9+IzTr7bjez7LlR3cOg5KnYhoOYtNgZ6IN1ImYn7IrK4f3P8U4wJgMSkrEOiotCGjjXj5Yq6+ixFfQZM2lV7YOwbJMY2vi1pi8sv8fmqxb4dUjTgqoJ7yq+rmYune5xTfrwnMMjrhf8tSDegKmnpDJDb18INpsD3QtIpGTboMu6zFJ+7dWkKVEmrJrEY90kHlutVLRFH2QU2J3dG9GpJbqGrUNBOHEr7EAjZH5dsDz9ZIwbzWxqc0qIEaODiHR0YnGTtTmzbcdswuIdtQPQKEBZTznoS1tJqFWZJBDcMk0KuKWG5NBFNfsS2YxLDWNObciBVO+/lRFJjkr9hbwIL5487Y2weiyKMr5i+/MUjznKBHKqSq2Ypce6rK5W6qIP+ce8uM3rNwVNeat6ahLHlhsljtUI7dxty1jFy0yy9itSVZrv91LLkK6pNYb8i9LYD/QTzQ7Q3qBqJmgo25oFd5zOcPRykhr3LiBQvyhA+mYIuCV8FJrPjfBcRYLHB50F3GrIQG7xmcOzN0wDc5lepXmcyTU2+pf431Rin+jIYa0MOsawQIsjErzRMGKXhg4LFFYrZnSe9ufG2rGOBnBPQjt+5vgGWxGzTrfPz07j7T/Ogp2rlMoLUxQf5nOtx63rQtWdK3BzBPwJKunEVw5rMtpvFrkxxMGLvrbD9qWfu1r6IPB9UzulebA0x6NAggLMZv1ymLNPOPfaAhXcVK3DFNu10U5rbXXkQqWggA0nRc7Gqc+kYT9ExIjUbyqMu1Ix9fhYhHCTc2vM4Cvry+zbElAKGgdV4vuQwAtMijHr52p1Cgm9cRaSoFabh+omNpzxK7is1HmCn4ijzyE5R5liZHxTuFq1xON0IWM1QlyATKWbou4fM+K/+rVzyl3Ksokfa+Vdon9k+scisj9TuKrjWB2p2DxjH5v0NjpYwVB/FuofFZipqHCYXRCCWMNsItd7nvqLDggR7paXdu0OCGlUT/1aMyshBII2aAgBiykJIakNIdk4RQjJmhCSWhCC8SZS319ECwUhMU1aEBLgWZKmjIsRs3tJB4OtNkuaF0dytX/mRR6MZdhUvfJoZiww92/uo8iNGR70+e6u9FmRSyEdTbFq4cPKgFt/hVGSW2V00hkkVNv7M2Pq368FXK0s/b5KM8LGaeinPYrB5QaG+729Ucw1iubvUeMYgfXr/Y5KHM6uARITJ4Qi7lJYTnJh6w5gl1sKYg4Q/fmcAt0j29T7p+6SLbDJl3aobjqMtaAQamCo7PYKvHWsXV/4jMa0VCx/ENSHYd7C5BvPEZYI91U14LR7Va/fZ7YsPUrkanG38bsvblynA7Obh1N587833MY33CxaYpqkcG93l8qcSuEu5UUpfrgLl9K4JiRA+xGKSa9CTExVQQzUZRIn10y5CYTk6YvdXUITefrRrFEm+sHcPCOIE8yZiD6cvN7+hlCZ/BFCJiiS/rIdUkLG/rkvX+vlArSdhxM3Y2vslxADEvi8d+UHne7PBYabe6EN9hOj3RgjgHtQ0HlASxnsvXiYwYQ8KVKoviSftuX6kFCJ6fOhLAiq2hM6x/gwIFMddVk2/ZAVl4MBt+EHisZgv8BuvddFOYOg+DTVKYKJvZ2E5kP7ObDqYSK3eDCoS/RAiG1T8Isq9GOgw7uGqMfQGKYuhqHyjcf30AFh48WpbHU7Uc2eRRez+NM28NqPlm4X1QVWV7cbTIGcgbFsDfAwBr84JZ+2Tf/KkFMUP8ScvXjm9w3H2K9Y94RliVNsYAZcfxCYVDLaogHUJpjq8HUBCVpAvEWzyBgOvwbG7X0srv0koNeS8PTq0+RfPDKnsNqRzPDOoyWsSGMghrJA37zUEBhFpednuUSC4od9Cv7/9q6vq21c238V8O3ysg/CCZSW1jm+XDqlU9Z02i6gT5kc4iQK0TTYHEseygm+n/2svSVZkuNAoPTc+9A+UEeWLXlL2traf377YCEv6pIqRsCbUvVjpnZHfYqaQdzbAigXL65SMYvHhE3iMjqekGk5x8+Iy+g3eqP8qDEQoYrlE6jvkMVlZbgzmwbMHN6WqlIwQOKmXklsWRkC58Tf/LXu3qUC+x3WpDbKGpVQNXGWQ345OvlSzB/BvTTPWjkJaKgzGLqTIAtJmiilaKAHfmuoR172rQMj3oHMhcOwl7ZkfZQpTYiQwNVotazPxI1po3aDc8XlKrCqsIcx0BamKSym+SAOSV0OSVdwINHgQNThkI9keTTh6zYYxlib3cnDRJOHsSUeJmweFtYh10tcILXMxsQEDQO8lMo1q5c7qwBAUL4gbyzfvLl8M7Nsx2ss2/Gjl+24oKmgakXhHFbr6hESAW9bN9Qkar17tvaWD1xqqsL5p2+m8iDxRFFSz3ghSqJeBFYi2zbu7K5RXg3BP31hj0++vMIz+AtrP19OZ6qWs0TmT9UZB95QBN7HfAPvqtA6OtkY3Wwcfj6uk8Oq4eaamWHQUz2VcBZQIv0dUmf4H8+hjcT3VBz6i8OgpSPCA99vUhLID1hzMKGtIVloSTd25F7C87IY098QOxWimFmGh20oEHbBG3xAheVZ8W1LVaqV3nVPMDLj/Ormu+kmGUewJvmgyf8P5AuXuNuTcDItGzyCixXtXIywddmM4i/FsiRIv12xgvLjLBa17GdRrQbXDA8W9bVdjkLgSidYzQ2XXzzJrzOE7T8Y+vo6ebbYxKDO+i4mUa5/IUKF3p9YYvEpKal/OTl2ROBnCxapOicfwH5cDcOKyEFjP2B8+aMGWBsSHjaUzuKAbcMaSOTUHGBoVjEI9gNGRBLLJC+5RyykClBADaAZqINVg0mdwWTVUMYug0rlKQZTf9MDJQ3tw1Djh6wIFJGLyCtoNqFFh12mF7STlqAKEuhVN/Fibb8kRQO4+tOV4Gc5pgZVu/FdjYAuGLAeioPhAa55GCMz08QKZqJn4NXKGQgCCkw9uZTaJxdxtKaYHbS3vJUW0Wiej4InGTeWTXMLSWHdEVtBBgdi5j6CqCUJPUC6DFcyQvtTxqj5//4Pp98YF/yJP10n98Ivb2YxfpT6F/IogvL3Hn4AZ8PluUPqsxlKc/eNxJ2DoDj/ZvdO4vu+YyXKDdGoaztHxIO9bpfsdfdsPIPmwpQGIndQN3fqIa3sIYVoznI0Z+P6xKPZy6o12x8YZm6H8hhm3uTlwuHlosHLPYjfZL5f6Njpeg9/BIOzWFr+/SxN9i2v+5ZLDW6aFApBzq8PMlgTtHxpAjwwBZdJLZJq+q4QGjrA3DqyVkf6ncHjFSAZaK/m7zxI3KwxjZvb+1VBp+wbvXNXfwKeMmcmY+qjpJi7VvnSmr8MEVdIfltM0VW3bbu4VyiCbrdQrVhBKmA2T8GAXf1wA5fddi2oasUybXEAMJoumWFX+yAW+SU4n9RHcG+E7/DCeCRyaK9qMoRF7TPpkqKj8BdalYsm6a+B4v6jc/tH55l0UHFSukFRx4PkSysXshW2ZPJn0uiaTTAkSS7eIf5MQKrDK0zdF80ou5gJU0n+xlryUlYrKGf/oqaa/I3V5KWsBt1LrbfJ31hNXspqAJbAxI2ppwqworpGn2vDZrTX1HVL/m4uXa9k+u59cLlHH4SvP62d61g70ch41mpkXG1ivIfNXCObcayOXLI6qQmwgvK+PpKlr5YR5Roc/kimfUHVh1iL+Ud9iOQkP1TzhIdq/UEw9nIzBiP0d3/exf3jxMAuhv6alKiWgTHABaDR0HNgMOfSGo+Jeugp+xf9AL9JOp/n13Ryfsku6TkwdR6LSBX+zi4pJhn+oRu41Kga6j2QYlrcbJP/H+23gipZ8P6otzylnF1zrv3fjYgji/AnkRlg732y1XqxDgU72KZrWXj6iSfh9p7sy27WnBs/9JuU9/Vp7X29amNSLtjS6qDkNts9bVQbb5yNi1BrV4IjBtl/tR83T92IIoXHJw1BdI4R2pAx9KdMcb9MoeQByXp0zqdAEO/8nPLfcwjf8sgCeyH1Vdo4yIPd3X3QpPFgd/81mOJ48Pr5LljeePBy9zlmXwtev3oBTho82N/tglcGD/ZfPwe3CB68fPU67GHL4PKe4Gxqi0HRONq5we4vr1KQ9r8YYUcXAQKJIJvUsu0psHnroQ3GNwr6z5IVdBIpa6BY/cRv9Kb5hHZfCrpkhmeZq7MiZXPI9zRP+SxEhZEKZsFIdejqEA7LHV3S+WtnaJ0pAFMHMvtcc53bB/Sf5jH4BY/oUAoZwVDfVgWmhp4Z3NSpi6CW+oQyGfLRdh09Ftgth9Es5wK2Fp2KO/LCfndQbUOFbTR1DskkWUxG8Th6e/Tu8MuHs/O3b84/fT47/vTxlNRh+ubuydHhB0Cmr+vAq+J7RFTz+OGXs/f6UVCRy68GM1dZheRino/SudXarx8+vTn8oB+oyFQOGK6HUyogrOitnH48DGQwDABcLyoyUeNnWkhMGo4pUsi610yj0QTDMpnzppHspOUX5WTRW1Rk6iCTL8PtOPfNVEmUp++3GyDZ4oKK2GSYcWf28H/01O7oi+0/ebxxqn5syDMbTHoJwlAWdLJxzcQMAWet5jdyDBwgqgxi6vQbJY2eLbQfS1jB+7JcQBoHzkZzCnqjUAEb4BcoZLiMCd0TiFmTnQk0DXNFfpty+UEeN9wTSE1pFTxjnXCCLlHFACENbYSBMAiUh+b7DJpP2P5CPcWtvp+oItXvxmxuV7lM6xeF9Yu5wCHNos8KIFaoN2o+wgUu93ZLg8LunEaTkUrmQbDfsaFDFbpzTSd6grMfzd7lBVAGoSt5gOeoWuTlrn85i97pG6qLSyxoRS/HJRf55buljmFran25baWRE5UXNNihOwds+aEheNRE1pqkSlKptUp9qyquxrVkY6enMHVVDYRtWQVn4j4kBz6yat8FilPXd6pUS+A4rc80a1VtSDd3POlUrBqLRYf4kjpIrrhXvtVbuh2S6lhZmncDtfmqU0dle3ghx7mg4hRYke2upXmHSEw8Lzj4YTUnntcACdsAJjavAbAkZVmtVvGqRVqK/IROC8pnZxIBhVzRgjOu+4ZuGYKO9e/jDJTunKiZHBfE2tsYmc7za/RGz8g8H3+NczKho/ICHI3GZC7pPlNb+iRpJL1oJrcwYk011Ckthm0365g/RCqL2j60LOaxLTPU3nP3bOmTkIxD9xufgGYryaR435zMUv4L8hyHRO+x03WirVniObchFtZxfbOmw8z3gV+1cX73lJNHjdtN+ZCs4RMgMUsaxF04aUmsASRL6NgK4w/nbiubdxY/rqc8g/unBjchaGSum6XZZE5xyGQFcBLwfvlwfPTxzFsOk3LWFXak9QUo+ntnn347+nh+cvTu5Oj0/dFbTwUrnx7/+vHo7fnxRyxQ+5aET59YDAkh0HVlyISk8X4czuZm+jLkC4l3evbp5PDXIwhCVKdLKfixi+yTwbNoaVh+rU58vtSUETUtCJeW13A89u7tddc59irVoERbhrSncpLI4oPls7BBV/b9oEi4jAasvT7dLMBvVZRoXgQyXwHEB3oXVMDaYAebIjLnxZhF1wVDzHDAxdciJPwGrF+WLGhWXlIsAIMziKoWUp2VShhw+NoPqBRDrqp4jc8iFAKI8XXg2+PQjH4DnIhTkTa0BeECAJ4RxV/CO3vqmKqQ4FWnropc5AjdPku5RS3EK0dC3d4CwShIAyrjet02u4S21fnDbt7YnHyfWnQ9oLGFNfjwozvRk0EyoETUHL0u0HLcCb1geWYVcBURbwpO6Dy9WSpFUW6p9D0AxmKhHJ3aPTsLeLD/ah8C0wMe7D5/AcYIGZWqFAyrv3L57R5Za2alLR1bPdPslszXPbwp8+x6bRn6Prwt8+x6bT2ymfVbkPPpwS3Ix6AFmB6oXVLTA3RLMHFWTw93bq/ZdBaMQ62RqpZXTA0fIjd0VVGL++Tlq9cWwsgjlueyhOUumCKRi0RZApkBvojMI6uARKqqtQFWkdevXnxfv1dpdxLRqrmxio22yCp01TbWDfCWOjo5XSbKi5dd6e/CEs/rsVaU9Lc0yw+8Cc3ADt1yf5KPy0uaiQPvmo7aq2TpX+wiFXnh+94JTcfiYyoAcA1SPuhbsClMyrEAZ590LLYzWSX2snwCKb6WPmbJSD60lDLb4MsJzsnRXyAL51k1rMhKSplDdrMV+yGL5jrFhycNRp5dzRmx5RPNZrcpnm922+Tzza4Ryz12CXH0TDgNLc0ayL++v/tT6PlBQg+nQva5lj3uIFu4WNWXWiRqslbJGkTV6Gm4oLWyX6APbos41BTFUEPQkIMMOg1aTgCbhk2VTE3DVYLbJiYJWUtwA3HN97XgVvvUw29AoFHuej/tTf8JexMRrqY2ERrxRR7aAUVO73bmnkyz4GwTKQqbiArTa9R7MLhTqify6lwKd/QSYMDa3q2qHqSRuorfaz1mgwYwQ104lKBL3I8KgwKWmF2+3JWwVpEFEtknXwPZB6ZPbohaq+WlIo4HYVMzT3FnHktt9uoI8TpdIqzJwJNKDch6PJahuKoA1qCq4ippTE23nBj9F7q6wjq+R9VSWEE7YwVUUpH9188bDA35zE9m8J9kBm22O0hhx98U+TXHZBrL9thERGXJJnUGGflrafv1vql/2/hnD/7c6J/6n2fBlH27AZgyhxByS9p5+bffUzGLijSb5JdBeNvV68z75oFGTsTPfXH7yvJf3XmJNCGt/W9TDtiep8864IsKDxtCNNhMLcRes2ySX68ipTvBlap9FBfSUMuMTTfT5tYcoNKhTirrjE2dua4zqxJBSrQU37P0UgAfWc8qHAJYUt3WPbXnIclqC/E9dWchQFFYRodY5qRez63LQxhp49prW3NLF57d/hVLH6ENpwopq4q8eNmtTbmPWDHq4GAmvy7wdqO9F9Ee4OBkIES5XEdO5KxPByBdGfNHjcYaSeUZ70kuCDWThSqzEmptsD4dSLmK60cIJ+Y6D82Pqo6vv0wYEZZY/llLbJ+mByZ+zr0R0DCWOLznKOCdn5M8EmZKIxdm02DHBzFZMu4Asvu88gv9WbzXlmGR+z7HR/fgUd4ijOJzOy/hdgvAIke+WNetnEOHlLpxYwx7eVRAXAlUwEGhIIr0JcJpAKFrIugP4K8IBz0t66bJLvart9Tx1Pc3/5fWWWrTsJcmAsBaWg88kKKQB6mL8Y0DiwugTwcmi0VWC/N4j+TRBDcvwiq4TvSMdeRxEeZRjocp39+ESylqrzpi8DatjTzUQCNTMMPmEQLG2wk5bGDlPJqCj/6kHIPhQqo4oLDPB9hDyBFIYGMieVQiUuKWV1sBoj+5R/Lowt4q2qaHZCtn4CagqGNK7MAxmHC3t4jLoV/oWbe8MAgdb7ylhiTv1o3IX1UVQOdzTfE1jzgAfgv0K5La0SmGj51LLRcMpcSDw2GHPzIAQKjsPQo60GEOrD59zROtToEpdjSncMnf3JylF5gH05Mnaw98wrq92d/nCm+6N9vakrynTOb9GfKeEl5xKETBRiWAGPBi7IVo92neAZvw9jUdXaXjr1Cl2GLhIk3K3qig6deqSm9vgzFA5wap6Z9cfqqLpmNhpNG+vFJMAe4rNenrdrskj7Kx76do0zE9yHJM6gs3Q9K86XSPQOegSjFOaEiAwElfDHDlTxIljy/SGksZrjBSDXmBk1N8qrUYXHFrtZXAT5KC0Q/Sj+YTCv01v2pvAAYInSGBPAUNbO8Cwb1rlg94ZGRq51GfSA8Z7JPOaiQkbJpOES/SApZtWoVkZ5fuAc6O/ib76bo0JPWnNu9j0B4Z+349eCClK6AZ/R0V8ARMTrFoE39Oby5H+dz35f+1/HWWXqzmQ8t19R7rqT33Dp3Nqq25IpgbQMGi59FFpFQgOAG57wc0gdJ5LoEntzwvVBoPKNYkQO9FCPfBRCbjsoDhle8AS+kvJ8ef0fDZuBcJuRJdCF5stFmTF+MQXCrr8849SxpzpGs4e80QikQXbe/0iv/e3vH9YJPe3m5K18eAH4RxJxKU4xGnF9KE94vt7QG0XuEnLjtoHpYiv8SsrlJ9CXFe2smMl1dATDrZUMb7jZGUi70Q9lQjPP9X9DcpPVvy9EFLWaf/jz86gy0o73jAcK8SWoVBaI9isth/vRt3q14eTaM/E7XdKL2l3O5EeED7YhAr3QSkAgCnQci5VoQK/r3o7w4sLssSF8STEwa44wm8J+lzwmBXth5Navkhj6628qgEoDSJhSVjc/NoHmQE8VrZNND98n3sSiBfjFMBGlCmbMDsVL2BqenBUkRjKOYpOfAuGbr/Af4BJi4Bx2CQlOTqN1cwnr1UwxAn3oc8BdXtxnhWZl83vC2x5W1MUzank+iPTKYpiTe8rQyylZBUAXj/ApXhSWW4SrHNhJE0Ai9ddJ0jRX9ngOwgJB6+fdvbEuBbValV5AwPYaSfQa72QcLJPMGRySKeX1JMCAGUQbKE0jRcwLRKUZoBOFNAt4suQeWa9otB2Bv7/jjIwwqqgutAwMPe/O+Z3uTmW1shS7L+fEAk9RlEVvfZQP7tdwcQ/d9ng6QLfmaczqeR2jfw0/WGvfoOHLZ7Jj2FsBhpNwSBG2ZLYhfLIoWeDOdzkCqCvb0uXoZh799dvQRCzbABAA==",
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
      if (path === "/admin" || path === "/admin/") path = "/admin.html";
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
