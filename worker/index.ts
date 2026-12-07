/**
 * Точка входа Cloudflare Worker.
 *
 *  /api/*    -> handleApi (см. worker/api.ts)
 *  всё прочее -> ASSETS (тот же frontend/, что был на FastAPI)
 *
 * Никаких Node-зависимостей: только WebCrypto, fetch и KV.
 */

import type { Env, WorkerContext } from './env'
import { handleApi, runCron } from './api'
import { corsHeaders } from './http'

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext): Promise<Response> {
    const url = new URL(request.url)

    if (!url.pathname.startsWith('/api/')) {
      // Статика. SPA-fallback включён в wrangler.toml (not_found_handling).
      return env.ASSETS.fetch(request)
    }

    const cors = corsHeaders(env, request.headers.get('origin'))
    try {
      const res = await handleApi(request, env, ctx)
      const headers = new Headers(res.headers)
      for (const [k, v] of Object.entries(cors)) headers.set(k, v)
      headers.set('x-portrait-version', env.APP_VERSION || 'dev')
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
    } catch (e) {
      const message = String((e as Error)?.stack || e)
      console.error('api error', message)
      return new Response(JSON.stringify({ detail: 'Внутренняя ошибка воркера', error: String(e) }), {
        status: 500,
        headers: { ...cors, 'content-type': 'application/json; charset=utf-8' },
      })
    }
  },

  /**
   * Крон: раз в неделю обновляем наблюдаемые зоны и считаем диффы,
   * чтобы дайджест «что открылось/закрылось» был всегда под рукой.
   * Расписание — [triggers] в wrangler.toml.
   */
  async scheduled(_controller: unknown, env: Env, ctx: WorkerContext): Promise<void> {
    ctx.waitUntil(
      runCron(env)
        .then((r) => console.log(`cron done: ${r.zones} zones, ${r.errors} errors`))
        .catch((e) => console.error('cron failed', String(e))),
    )
  },
}
