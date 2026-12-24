import type { Env } from './env'
import { shareReport } from './share'

/* Finished paid reports of one account. The report itself is under `run:<account>:<run>`,
   the few facts the profile shows are its KV metadata, so the list needs no extra reads. */
export const REPORT_SECONDS = 30 * 86400
export type ReportCard = { at: number; name: string; radius: number; score: number; places: number; plan: string }

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Text typed or chosen by the customer. KV metadata is limited to 1024 bytes. */
export const cleanName = (value: unknown) =>
  typeof value === 'string' ? value.replace(/[\p{C}<>]/gu, ' ').trim().slice(0, 160) : ''

export async function listReports(env: Env, user: string | null | undefined): Promise<Response> {
  if (!user) return reply({ error: 'Сеанс истёк. Войдите в аккаунт заново.' }, 401)
  const prefix = 'run:' + user + ':'
  const reports: (ReportCard & { run_id: string; until: number })[] = []
  let cursor: string | undefined
  for (let page = 0; page < 5; page++) {
    const part = await env.PORTRAIT_KV.list({ prefix, limit: 1000, cursor })
    for (const key of part.keys) {
      // Reports made before the storage was extended have no metadata and live for a day.
      const card = key.metadata as ReportCard | undefined
      if (card?.at) reports.push({ ...card, run_id: key.name.slice(prefix.length), until: card.at + REPORT_SECONDS * 1000 })
    }
    cursor = part.list_complete ? undefined : part.cursor
    if (!cursor) break
  }
  return reply({ reports: reports.sort((a, b) => b.at - a.at) })
}

/** Removes the report and its open link. The order stays in the accounts. */
export async function deleteReport(env: Env, req: Request, user: string | null | undefined): Promise<Response> {
  if (req.headers.has('cookie') && req.headers.get('origin') !== new URL(req.url).origin)
    return reply({ error: 'Недопустимый источник запроса.' }, 403)
  // The same body withdraws the link, and it also checks the account and the report number.
  const body = await req.clone().json().catch(() => null) as { run_id?: string; off?: boolean } | null
  if (body?.off !== true) return reply({ error: 'Отчёт не найден.' }, 400)
  const link = await shareReport(env, req, user)
  if (!link.ok) return link
  await env.PORTRAIT_KV.delete('run:' + user + ':' + body.run_id)
  return reply({ deleted: true })
}
