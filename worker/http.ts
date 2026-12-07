import type { Env } from './env'

export const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' }

export function corsHeaders(env: Env, origin: string | null): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGINS || '*').trim()
  let allowOrigin = '*'
  if (allowed !== '*') {
    const list = allowed.split(',').map((s) => s.trim()).filter(Boolean)
    allowOrigin = origin && list.includes(origin) ? origin : list[0] || '*'
  }
  return {
    'access-control-allow-origin': allowOrigin,
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-max-age': '86400',
    vary: 'origin',
  }
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { ...JSON_HEADERS, ...(init.headers as Record<string, string> | undefined) },
  })
}

export function fail(status: number, message: string): Response {
  return json({ detail: message, error: message }, { status })
}

/** HTTP-запрос с таймаутом (Workers не любят «вечные» fetch). */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = 12000, ...rest } = init
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs)
  try {
    return await fetch(input, { ...rest, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Пометка «данные устарели». Сервер всегда отдаёт возраст данных, а фронт
 * показывает это в интерфейсе — именно так мы решаем проблему «за час всё
 * поменялось»: пользователь видит, насколько картинке можно верить.
 */
export type Freshness = {
  as_of: string
  age_min: number
  age_label: string
  source: 'apify' | 'google' | 'osm'
  cached: boolean
  stale: boolean
  ttl_min: number
  changes_since_last: number
  note: string
}

export function ageLabel(minutes: number): string {
  if (minutes < 1) return 'только что'
  if (minutes < 60) return `${Math.round(minutes)} мин назад`
  const h = minutes / 60
  if (h < 24) return `${Math.round(h)} ч назад`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d} дн назад`
  const w = Math.floor(d / 7)
  if (d < 60) return `${w} нед назад`
  return `${Math.floor(d / 30)} мес назад`
}

export function buildFreshness(args: {
  asOf: number
  source: 'apify' | 'google' | 'osm'
  cached: boolean
  ttlMin: number
  changes?: number
}): Freshness {
  const now = Date.now()
  const ageMin = Math.max(0, Math.round((now - args.asOf) / 60000))
  const stale = args.cached && ageMin > args.ttlMin
  const parts: string[] = []
  if (args.cached) parts.push(stale ? `снапшот от ${ageLabel(ageMin)}` : `кеш ${ageLabel(ageMin)}`)
  else parts.push('живой запрос')
  if (args.changes) parts.push(`${args.changes} изменений`)
  return {
    as_of: new Date(args.asOf).toISOString(),
    age_min: ageMin,
    age_label: ageLabel(ageMin),
    source: args.source,
    cached: args.cached,
    stale,
    ttl_min: args.ttlMin,
    changes_since_last: args.changes ?? 0,
    note: parts.join(' · '),
  }
}
