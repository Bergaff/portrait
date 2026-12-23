/**
 * Авторизация и тарифы.
 *
 * Раньше PRO/VIP решался на сервере по списку почт, а фронт держал флаг в
 * localStorage — это обходилось одним кликом. Здесь:
 *   - статус выдаётся подписанным JWT (HMAC-SHA256, WebCrypto — бесплатно),
 *   - VIP-почты читаются из секрета/переменной, не из кода,
 *   - есть заготовка платной подписки: KV-таблица подписок + проверка срока.
 *
 * OAuth-вход Яндекс/Mail.ru остаётся на Supabase (как в исходнике) — воркер
 * только обменивает код на сессию, чтобы не держать секреты на клиенте.
 */

import type { Env } from './env'
import { fail, json } from './http'

export type Plan = 'free' | 'pro' | 'vip' | 'trial'

export type TokenClaims = {
  telegramLogin?: boolean
  sub: string
  email: string
  plan: Plan
  exp: number
  iat: number
}

const encoder = new TextEncoder()

function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data
  let str = ''
  for (const b of bytes) str += String.fromCharCode(b)
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64urlDecode(input: string): Uint8Array {
  const pad = input.length % 4 ? '='.repeat(4 - (input.length % 4)) : ''
  const raw = atob(input.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

function signingSecret(env: Env): string {
  // Если отдельного секрета нет — выводим из сервисного ключа Supabase.
  return env.SUPABASE_SERVICE_KEY ? `portrait:${env.SUPABASE_SERVICE_KEY}` : 'portrait:dev-insecure-secret'
}

export async function signToken(env: Env, claims: Omit<TokenClaims, 'iat' | 'exp'> & { ttlSec?: number }): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const body: TokenClaims = {
    telegramLogin: claims.telegramLogin,
    sub: claims.sub,
    email: claims.email,
    plan: claims.plan,
    iat: now,
    exp: now + (claims.ttlSec ?? 60 * 60 * 12),
  }
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(JSON.stringify(body))
  const key = await hmacKey(signingSecret(env))
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${payload}`)))
  return `${header}.${payload}.${b64url(sig)}`
}

export async function verifyToken(env: Env, token: string | null): Promise<TokenClaims | null> {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const key = await hmacKey(signingSecret(env))
    /* Копия в новый ArrayBuffer: TS-типы Workers строже домовских, и без
       этого шага сборка падает на «Uint8Array не BufferSource». */
    const sig = b64urlDecode(parts[2])
    const sigBuffer = sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength) as ArrayBuffer
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBuffer,
      encoder.encode(`${parts[0]}.${parts[1]}`),
    )
    if (!ok) return null
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1]))) as TokenClaims
    if (claims.exp * 1000 < Date.now()) return null
    return claims
  } catch {
    return null
  }
}

export function vipEmails(env: Env): Set<string> {
  return new Set(
    (env.VIP_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
}

/** Подписка, купленная через воркер (Stripe/Cloudflare-биллинг — позже). */
export async function subscriptionPlan(env: Env, sub: string): Promise<Plan> {
  if (!sub) return 'free'
  try {
    const raw = await env.PORTRAIT_KV.get(`sub:${sub}`)
    if (!raw) return 'free'
    const data = JSON.parse(raw) as { plan?: Plan; until?: number }
    if (data.until && data.until < Date.now()) return 'free'
    return data.plan || 'free'
  } catch {
    return 'free'
  }
}

export async function resolvePlan(env: Env, sub: string, email: string): Promise<Plan> {
  if (email && vipEmails(env).has(email.toLowerCase())) return 'vip'
  const purchased = await subscriptionPlan(env, sub)
  if (purchased !== 'free') return purchased
  return 'free'
}

/** Токен сессии из HttpOnly cookie. Cookie ставит сервер после входа. */
export function readSessionToken(req: Request): string | null {
  const cookie = req.headers.get('cookie') || ''
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === 'qp_session') return rest.join('=') || null
  }
  return null
}

export async function planStatus(env: Env, req: Request): Promise<{
  user_id: string
  email: string
  plan: Plan
  is_pro: boolean
  is_vip: boolean
  auth: 'token' | 'supabase' | 'none'
}> {
  // 1) наш собственный токен: заголовок Authorization или cookie сессии.
  // Cookie ставит сервер после входа, она HttpOnly и недоступна скриптам.
  const header = req.headers.get('authorization') || ''
  const fromHeader = header.startsWith('Bearer ') ? header.slice(7) : ''
  const fromCookie = readSessionToken(req) || ''
  // Просроченный заголовок не должен отменять действующую cookie сессии.
  for (const raw of [fromHeader, fromCookie]) {
    if (!raw) continue
    const claims = await verifyToken(env, raw)
    if (claims) {
      return {
        user_id: claims.sub,
        email: claims.email,
        plan: claims.plan,
        is_pro: claims.plan === 'pro' || claims.plan === 'vip' || claims.plan === 'trial',
        is_vip: claims.plan === 'vip',
        auth: 'token',
      }
    }
  }
  return { user_id: '', email: '', plan: 'free', is_pro: false, is_vip: false, auth: 'none' }
}

/**
 * Статус из Supabase-сессии (совместимость со старым фронтом, который
 * присылает access_token). Требует SUPABASE_SERVICE_KEY.
 */
export async function supabaseUser(env: Env, accessToken: string): Promise<{ id: string; email: string } | null> {
  if (!accessToken || !env.SUPABASE_SERVICE_KEY) return null
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    })
    if (!r.ok) return null
    const d = (await r.json()) as { id?: string; email?: string }
    if (!d.id) return null
    return { id: d.id, email: d.email || '' }
  } catch {
    return null
  }
}

export async function handleStatus(env: Env, req: Request): Promise<Response> {
  let body: { access_token?: string; email?: string } = {}
  if (req.method === 'POST') {
    body = (await req.json().catch(() => ({}))) as typeof body
  }
  const local = await planStatus(env, req)
  if (local.auth === 'token') {
    return json({
      user_id: local.user_id,
      is_vip: local.is_vip,
      is_pro: local.is_pro,
      plan: local.plan,
      source: 'portrait-token',
    })
  }
  const supa = await supabaseUser(env, body.access_token || '')
  const email = (supa?.email || '').trim()
  const sub = supa?.id || ''
  const plan = await resolvePlan(env, sub, email)
  return json({
    user_id: sub,
    is_vip: plan === 'vip',
    is_pro: plan === 'vip' || plan === 'pro' || plan === 'trial',
    plan,
    source: supa ? 'supabase' : 'email',
  })
}

/** Выдача нашего токена после логина (Supabase session -> portrait JWT). */
export async function handleSession(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { access_token?: string }
  const user = await supabaseUser(env, body.access_token || '')
  if (!user) return fail(401, 'invalid supabase session')
  const plan = await resolvePlan(env, user.id, user.email)
  const token = await signToken(env, { sub: user.id, email: user.email, plan })
  return json({ token, plan, user_id: user.id, email: user.email, expires_in: 43200 })
}

/** Временный PRO-триал на 7 дней (один раз на пользователя). */
export async function handleTrial(env: Env, req: Request): Promise<Response> {
  const status = await planStatus(env, req)
  if (!status.user_id) return fail(401, 'login required')
  if (status.is_pro) return json({ ok: true, plan: status.plan, message: 'PRO уже активен' })
  const flag = `trial:${status.user_id}`
  const used = await env.PORTRAIT_KV.get(flag)
  if (used) return fail(409, 'trial already used')
  const until = Date.now() + 7 * 86400000
  await env.PORTRAIT_KV.put(flag, JSON.stringify({ started: Date.now(), until }), {
    expirationTtl: 30 * 86400,
  })
  await env.PORTRAIT_KV.put(
    `sub:${status.user_id}`,
    JSON.stringify({ plan: 'trial', until }),
    { expirationTtl: 30 * 86400 },
  )
  const token = await signToken(env, { sub: status.user_id, email: status.email, plan: 'trial' })
  return json({ ok: true, plan: 'trial', token, until })
}
