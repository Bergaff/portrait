import type { Env } from './env'

/* A paid report opened by link. The copy holds the report text, its numbers and the address
   the owner sees, never the account, the order or the chat. */
const SHARE_DAYS = 30
const TTL = SHARE_DAYS * 86400
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } })

type Run = { report?: string; scores?: unknown; categories?: unknown; run_id?: string }

export async function shareReport(env: Env, req: Request, user: string | null | undefined): Promise<Response> {
  if (!user) return reply({ error: 'Сеанс истёк. Войдите в аккаунт заново.' }, 401)
  if (!req.headers.get('content-type')?.includes('application/json')) return reply({ error: 'Ожидается JSON' }, 415)
  const body = await req.json().catch(() => null) as { run_id?: unknown; name?: unknown; radius?: unknown; off?: unknown } | null
  if (typeof body?.run_id !== 'string' || !/^[a-f0-9-]{36}$/.test(body.run_id)) return reply({ error: 'Отчёт не найден.' }, 400)
  // The key contains the owner, so nobody can publish or withdraw another person's report.
  const own = 'shared:' + user + ':' + body.run_id
  const known = JSON.parse(await env.PORTRAIT_KV.get(own) || 'null') as { id: string; until: number } | null
  if (body.off === true) {
    if (known) await env.PORTRAIT_KV.delete('share:' + known.id)
    await env.PORTRAIT_KV.delete(own)
    return reply({ off: true })
  }
  if (known && known.until > Date.now()) return reply(known)
  const raw = await env.PORTRAIT_KV.get('run:' + user + ':' + body.run_id)
  const run = JSON.parse(raw || 'null') as Run | null
  if (!run?.report) return reply({ error: 'Срок хранения отчёта истёк. Ссылку можно создать в течение 24 часов после разбора.' }, 404)
  const link = { id: crypto.randomUUID(), until: Date.now() + TTL * 1000 }
  const name = typeof body.name === 'string' ? body.name.replace(/[\p{C}<>]/gu, ' ').trim().slice(0, 160) : ''
  await env.PORTRAIT_KV.put('share:' + link.id, JSON.stringify({
    report: run.report, scores: run.scores, categories: run.categories, name,
    radius: [400, 800, 1200].includes(Number(body.radius)) ? Number(body.radius) : 0, until: link.until,
  }), { expirationTtl: TTL })
  await env.PORTRAIT_KV.put(own, JSON.stringify(link), { expirationTtl: TTL })
  return reply(link)
}

export async function openShared(env: Env, id: string): Promise<Response> {
  const raw = /^[a-f0-9-]{36}$/.test(id) ? await env.PORTRAIT_KV.get('share:' + id) : null
  const data = JSON.parse(raw || 'null') as { until: number } | null
  if (!data || data.until < Date.now()) return reply({ error: 'Ссылка больше не работает: срок истёк или владелец её отключил.' }, 404)
  return reply(data)
}
