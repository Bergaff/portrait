import {admin} from './budget'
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
import { diagnosticsPage } from './diagnostics'

const LANDING = '__portrait_ready__'

/**
 * Короткие адреса для проверки из адресной строки.
 *
 * Раньше служебные страницы жили только по /__diag и /api/health — угадать их
 * невозможно, а в дашборде таких подсказок нет. Теперь работают и «человеческие»
 * адреса: /health, /diag, /ready. Их же печатаем в ответе /health.
 */
const SHORT_API: Record<string, string> = {
  '/health': '/api/health',
  '/healthz': '/api/health',
  '/api': '/api/health',
}

function shortApiPath(path: string): string | undefined {
  return SHORT_API[path]
}

/**
 * Если static assets не привязаны (или в дашборде остался дефолтный
 * "Hello world"), страницу подменяем понятной диагностикой вместо 500.
 */
function assetsMissingHtml(env: Env, url: URL): Response {
  const api = `${url.origin}/api/health`
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>City Portrait: воркер работает, статика не подключена</title>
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
  <h1>Воркер жив, но интерфейс не подключён</h1>
  <p>Это наш код (<span class="bad">${LANDING}</span>), значит деплой прошёл, но
  Cloudflare не раздаёт файлы из <code>frontend/</code> как static assets.</p>
  <ol>
    <li>Скорее всего, в дашборде остался демо-воркер <b>Hello world</b> под тем же
        именем — наш деплой перезаписал его, но без assets. Задеплойте из папки проекта:
        <code>npm run cf:deploy</code>.</li>
    <li>Проверьте, что в <code>wrangler.toml</code> есть блок
        <code>[assets] directory = "./frontend"</code> и
        <code>binding = "ASSETS"</code>.</li>
    <li>Диагностика API: <a href="${api}">${api}</a></li>
  </ol>
  <p style="margin-top:16px">Если в ссылке выше <code>"kv": false</code> — не вставлен id
  KV-namespace в <code>wrangler.toml</code>.</p>
</div></body></html>`
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'

    if(path==='/api/admin'){
      try {
        const response=await admin(request,env,ctx)
        response.headers.set('cache-control','no-store')
        return response
      } catch { return new Response('{"error":"Проверьте D1 и миграции"}',{status:503}) }
    }

    // Страница самодиагностики для случая «есть только адресная строка».
    // Оба адреса ведут в одно место: длинный технический и короткий /diag.
    if (path === '/__diag' || path === '/diag') {
      return diagnosticsPage(env, url)
    }

    // Короткие адреса проверки (/health, /ready) — переписываем путь и идём
    // по обычному маршруту, чтобы не дублировать код.
    // Важно: handleApi читает адрес из самого Request, поэтому недостаточно
    // поменять url.pathname — нужен новый Request с новым адресом.
    let req = request
    if (path === '/ready' || path === '/__ready') {
      url.pathname = `/${LANDING}`
      req = new Request(url.toString(), request)
    } else {
      const alias = shortApiPath(path)
      if (alias) {
        url.pathname = alias
        req = new Request(url.toString(), request)
      }
    }

    if (!url.pathname.startsWith('/api/')) {
      // Служебный маркер: /__portrait_ready__ всегда отвечаем сами.
      // Если на этом адресе чужой ответ ("Hello world"), значит запрос попал
      // в другой воркер/маршрут, а не в наш.
      if (url.pathname.startsWith(`/${LANDING}`)) {
        return new Response(
          JSON.stringify({
            ok: true,
            worker: 'portrait',
            version: env.APP_VERSION || 'dev',
            assets: Boolean(env.ASSETS),
            kv: Boolean(env.PORTRAIT_KV),
            time: new Date().toISOString(),
          }),
          { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } },
        )
      }

      // Статика. SPA-fallback включён в wrangler.toml (not_found_handling).
      if (!env.ASSETS) return assetsMissingHtml(env, url)
      try {
        return await env.ASSETS.fetch(req)
      } catch (e) {
        console.error('assets fetch failed', String(e))
        return assetsMissingHtml(env, url)
      }
    }

    const cors = corsHeaders(env, request.headers.get('origin'))
    try {
      const res = await handleApi(req, env, ctx)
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
