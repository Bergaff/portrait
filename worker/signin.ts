/**
 * Вход в три шага: Telegram, Яндекс и Mail.ru.
 *
 * Почему отдельный модуль, а не Supabase OAuth: провайдеры здесь проверяются
 * на сервере, а аккаунт живёт в нашем KV. Supabase нужен был только как
 * хранилище логинов, а это лишняя зависимость и лишний секрет на клиенте.
 * Итог тот же: после входа человек получает наш подписанный токен и тариф.
 *
 * Схема одна для всех трёх провайдеров:
 *   1. Браузер начинает вход (/api/auth/telegram/start или /api/auth/oauth/start),
 *      сервер кладёт одноразовый state в KV и отдаёт адрес провайдера.
 *   2. Провайдер возвращает человека на /api/auth/<provider>/callback с кодом
 *      или подписанными данными.
 *   3. Сервер проверяет подпись, находит или создаёт аккаунт, выпускает
 *      подписанный токен и переводит браузер на главную с cookie сессии.
 *
 * Секреты живут только на сервере:
 *   TELEGRAM_BOT_TOKEN    — токен бота из @BotFather
 *   TELEGRAM_BOT_NAME     — имя бота без @, для виджета
 *   YANDEX_CLIENT_ID / YANDEX_CLIENT_SECRET
 *   MAILRU_CLIENT_ID / MAILRU_CLIENT_SECRET
 */

import type { Env } from './env'
import { readSessionToken, signToken } from './auth'
import { fail, json } from './http'

export type Provider = 'telegram' | 'yandex' | 'mailru'

export type Account = {
  id: string
  provider: Provider
  /** Стабильный идентификатор у провайдера: telegram id, id Яндекса и т.д. */
  external_id: string
  email: string
  name: string
  username?: string
  avatar?: string
  created_at: number
  last_login: number
}

const SESSION_COOKIE = 'qp_session'
const STATE_TTL_SEC = 600
const SESSION_TTL_SEC = 60 * 60 * 24 * 30

const enc = new TextEncoder()

function b64url(bytes: Uint8Array): string {
  let str = ''
  for (const b of bytes) str += String.fromCharCode(b)
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function hex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let out = ''
  for (const b of view) out += b.toString(16).padStart(2, '0')
  return out
}

function randomHex(size = 16): string {
  const buf = new Uint8Array(size)
  crypto.getRandomValues(buf)
  return hex(buf)
}

/** Сравнение подписей без раннего выхода: время ответа не должно зависеть от совпадения. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value)))
}

async function hmac(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  /* Копия в новый ArrayBuffer: типы Workers не принимают Uint8Array с
     ArrayBufferLike в качестве BufferSource. */
  const raw = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
}

/* -------------------------------------------------------------------------
   Аккаунт и сессия
   ------------------------------------------------------------------------- */

function accountId(provider: Provider, externalId: string): string {
  return `${provider}_${externalId}`
}

async function readAccount(env: Env, id: string): Promise<Account | null> {
  try {
    const raw = await env.PORTRAIT_KV.get(`acct:${id}`)
    return raw ? (JSON.parse(raw) as Account) : null
  } catch {
    return null
  }
}

async function saveAccount(env: Env, account: Account): Promise<void> {
  /* Аккаунт переживает сессии: держим его без срока, чтобы человек не заводил
     новый профиль каждый месяц. Перезапись обновляет last_login. */
  await env.PORTRAIT_KV.put(`acct:${account.id}`, JSON.stringify(account))
}

/** Одноразовый state: защищает от подмены адреса возврата и повторных запросов. */
async function putState(env: Env, provider: Provider): Promise<string> {
  const state = randomHex(16)
  await env.PORTRAIT_KV.put(`oauth:${state}`, provider, { expirationTtl: STATE_TTL_SEC })
  return state
}

async function takeState(env: Env, state: string, provider: Provider): Promise<boolean> {
  if (!state) return false
  const key = `oauth:${state}`
  const stored = await env.PORTRAIT_KV.get(key)
  if (stored !== provider) return false
  await env.PORTRAIT_KV.delete(key)
  return true
}

function sessionCookie(value: string, maxAge: number): string {
  /* HttpOnly: токен не читается из скриптов, чтобы его нельзя было увести
     через сторонний код на странице. SameSite=Lax достаточно для редиректа
     с внешнего домена провайдера. */
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${maxAge}`
}

/**
 * Завершение входа: аккаунт в KV, подписанный токен в HttpOnly cookie.
 * Ставим cookie до редиректа, чтобы первый же запрос страницы уже знал тариф.
 */
async function finish(env: Env, account: Account, origin: string): Promise<Response> {
  const token = await signToken(env, { sub: account.id, email: account.email, plan: 'free' })
  /* Приватный адрес не кешируем и не индексируем: в URL был код обмена. */
  return new Response(null, {
    status: 302,
    headers: {
      location: `${origin}/?welcome=1`,
      'set-cookie': sessionCookie(token, SESSION_TTL_SEC),
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  })
}

/** Настройки входа для интерфейса: какие кнопки показывать. */
export async function signinConfig(env: Env, origin: string): Promise<Response> {
  return json(
    {
      telegram: {
        bot: env.TELEGRAM_BOT_NAME || '',
        callback: `${origin}/api/auth/telegram/callback`,
        ready: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_NAME),
      },
      yandex: {
        authorize: `${origin}/api/auth/yandex/start`,
        ready: Boolean(env.YANDEX_CLIENT_ID && env.YANDEX_CLIENT_SECRET),
      },
      mailru: {
        authorize: `${origin}/api/auth/mailru/start`,
        ready: Boolean(env.MAILRU_CLIENT_ID && env.MAILRU_CLIENT_SECRET),
      },
      email: { ready: Boolean(env.SUPABASE_SERVICE_KEY) },
    },
    { headers: { 'cache-control': 'no-store' } },
  )
}

/* -------------------------------------------------------------------------
   Telegram: виджет присылает подписанные поля, сервер проверяет hash
   ------------------------------------------------------------------------- */

/**
 * Проверка данных виджета Telegram.
 * data-check-string = все поля кроме hash, отсортированные по имени,
 * key=value через \n. Ключ подписи — SHA256(токен бота).
 */
export async function verifyTelegram(env: Env, params: URLSearchParams): Promise<Account | null> {
  const botToken = env.TELEGRAM_BOT_TOKEN
  if (!botToken) return null

  const hash = params.get('hash') || ''
  if (!hash) return null

  const pairs: string[] = []
  const fields: Record<string, string> = {}
  params.forEach((value, key) => {
    if (key === 'hash') return
    fields[key] = value
    pairs.push(`${key}=${value}`)
  })
  pairs.sort()

  const secret = await sha256(botToken)
  const signature = hex(await hmac(secret, pairs.join('\n')))
  if (!sameHex(signature, hash.toLowerCase())) return null

  /* Данные старее суток не принимаем: пересланная ссылка не должна логинить. */
  const authDate = Number(fields.auth_date || 0)
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null

  const externalId = fields.id
  if (!externalId) return null

  const name = [fields.first_name, fields.last_name].filter(Boolean).join(' ')
  const id = accountId('telegram', externalId)
  const now = Date.now()
  const existing = await readAccount(env, id)

  const account: Account = {
    id,
    provider: 'telegram',
    external_id: externalId,
    // У Telegram почты нет: вход идёт по id, почту человек укажет в профиле.
    email: existing?.email || '',
    name: name || existing?.name || '',
    username: fields.username || existing?.username || '',
    avatar: fields.photo_url || existing?.avatar || '',
    created_at: existing?.created_at || now,
    last_login: now,
  }
  await saveAccount(env, account)
  return account
}

/* -------------------------------------------------------------------------
   Яндекс и Mail.ru: обычный OAuth с кодом обмена
   ------------------------------------------------------------------------- */

export async function startOAuth(env: Env, provider: Provider, origin: string): Promise<Response> {
  const state = await putState(env, provider)
  const redirect = `${origin}/api/auth/${provider}/callback`

  if (provider === 'yandex') {
    if (!env.YANDEX_CLIENT_ID) return fail(503, 'YANDEX_CLIENT_ID не задан')
    const url =
      'https://oauth.yandex.ru/authorize?' +
      new URLSearchParams({
        response_type: 'code',
        client_id: env.YANDEX_CLIENT_ID,
        redirect_uri: redirect,
        state,
        // Почта нужна для отчёта и связи, без неё вход бессмысленен.
        scope: 'login:email login:info',
      }).toString()
    return redirectTo(url)
  }

  if (!env.MAILRU_CLIENT_ID) return fail(503, 'MAILRU_CLIENT_ID не задан')
  const url =
    'https://oauth.mail.ru/login?' +
    new URLSearchParams({
      response_type: 'code',
      client_id: env.MAILRU_CLIENT_ID,
      redirect_uri: redirect,
      state,
      scope: 'userinfo',
    }).toString()
  return redirectTo(url)
}

function redirectTo(url: string): Response {
  return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } })
}

type Profile = { externalId: string; email: string; name: string; username?: string; avatar?: string }

async function yandexProfile(env: Env, code: string, redirect: string): Promise<Profile | null> {
  if (!env.YANDEX_CLIENT_ID || !env.YANDEX_CLIENT_SECRET) return null
  const tokenRes = await fetch('https://oauth.yandex.ru/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: env.YANDEX_CLIENT_ID,
      client_secret: env.YANDEX_CLIENT_SECRET,
      redirect_uri: redirect,
    }).toString(),
    signal: AbortSignal.timeout(8000),
  })
  if (!tokenRes.ok) return null
  const token = (await tokenRes.json()) as { access_token?: string }
  if (!token.access_token) return null

  const infoRes = await fetch('https://login.yandex.ru/info?format=json', {
    headers: { authorization: `OAuth ${token.access_token}` },
    signal: AbortSignal.timeout(8000),
  })
  if (!infoRes.ok) return null
  const info = (await infoRes.json()) as {
    id?: string
    login?: string
    display_name?: string
    real_name?: string
    default_email?: string
    emails?: string[]
    default_avatar_id?: string
  }
  if (!info.id) return null
  const email = info.default_email || info.emails?.[0] || ''
  return {
    externalId: info.id,
    email,
    name: info.display_name || info.real_name || info.login || '',
    username: info.login,
    avatar: info.default_avatar_id ? `https://avatars.yandex.net/get-yapic/${info.default_avatar_id}/islands-200` : '',
  }
}

async function mailruProfile(env: Env, code: string, redirect: string): Promise<Profile | null> {
  if (!env.MAILRU_CLIENT_ID || !env.MAILRU_CLIENT_SECRET) return null
  const tokenRes = await fetch('https://oauth.mail.ru/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: env.MAILRU_CLIENT_ID,
      client_secret: env.MAILRU_CLIENT_SECRET,
      redirect_uri: redirect,
    }).toString(),
    signal: AbortSignal.timeout(8000),
  })
  if (!tokenRes.ok) return null
  const token = (await tokenRes.json()) as { access_token?: string }
  if (!token.access_token) return null

  const infoRes = await fetch(
    'https://oauth.mail.ru/userinfo?' + new URLSearchParams({ access_token: token.access_token }).toString(),
    { signal: AbortSignal.timeout(8000) },
  )
  if (!infoRes.ok) return null
  const info = (await infoRes.json()) as {
    id?: string
    email?: string
    name?: string
    nickname?: string
    image?: string
  }
  if (!info.id) return null
  return {
    externalId: info.id,
    email: info.email || '',
    name: info.name || info.nickname || '',
    username: info.nickname,
    avatar: info.image || '',
  }
}

export async function oauthCallback(env: Env, provider: Provider, url: URL): Promise<Response> {
  const origin = url.origin
  const code = url.searchParams.get('code') || ''
  const state = url.searchParams.get('state') || ''
  const error = url.searchParams.get('error') || ''

  if (error) return back(origin, `вход отменён: ${error}`)
  if (!code) return back(origin, 'провайдер не вернул код')
  if (!(await takeState(env, state, provider))) return back(origin, 'ссылка входа устарела, попробуйте ещё раз')

  const redirect = `${origin}/api/auth/${provider}/callback`
  let profile: Profile | null = null
  try {
    profile = provider === 'yandex' ? await yandexProfile(env, code, redirect) : await mailruProfile(env, code, redirect)
  } catch {
    /* Провайдер недоступен: это не ошибка сайта, поэтому возвращаем человека
       на главную с понятным текстом, а не показываем 500. */
    return back(origin, 'провайдер не ответил, попробуйте ещё раз')
  }
  if (!profile) return back(origin, 'не удалось получить профиль у провайдера')

  const id = accountId(provider, profile.externalId)
  const existing = await readAccount(env, id)
  const now = Date.now()
  const account: Account = {
    id,
    provider,
    external_id: profile.externalId,
    email: profile.email || existing?.email || '',
    name: profile.name || existing?.name || '',
    username: profile.username || existing?.username || '',
    avatar: profile.avatar || existing?.avatar || '',
    created_at: existing?.created_at || now,
    last_login: now,
  }
  await saveAccount(env, account)
  return finish(env, account, origin)
}

export async function telegramCallback(env: Env, url: URL): Promise<Response> {
  const account = await verifyTelegram(env, url.searchParams)
  if (!account) return back(url.origin, 'подпись Telegram не совпала, попробуйте ещё раз')
  return finish(env, account, url.origin)
}

/** Ошибка входа возвращает на главную с понятным текстом, без стека. */
function back(origin: string, message: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      location: `${origin}/?auth_error=${encodeURIComponent(message)}`,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  })
}

/** Профиль текущего пользователя для панели: кто вошёл и каким способом. */
export async function signinMe(env: Env, req: Request): Promise<Response> {
  const token = readSessionToken(req)
  if (!token) return json({ signed_in: false })
  const sub = await accountFromToken(env, token)
  if (!sub) return json({ signed_in: false })
  const account = await readAccount(env, sub)
  if (!account) return json({ signed_in: false })
  return json({
    signed_in: true,
    provider: account.provider,
    name: account.name,
    email: account.email,
    username: account.username || '',
    avatar: account.avatar || '',
    created_at: account.created_at,
  })
}

/** Мягкий разбор токена: подпись проверяет auth.ts, здесь только идентификатор. */
async function accountFromToken(env: Env, token: string): Promise<string | null> {
  const { verifyToken } = await import('./auth')
  const claims = await verifyToken(env, token)
  return claims?.sub || null
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`
}
