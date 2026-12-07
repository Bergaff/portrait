/**
 * Вход для «одного файла» (worker/standalone.js).
 *
 * Зачем: бывает, что есть только дашборд Cloudflare и адресная строка —
 * без терминала, без GitHub, без возможности загрузить папку frontend/.
 * Тогда весь интерфейс (html/css/js/иконка) вшивается в бандл, и достаточно
 * вставить код в редактор воркера в дашборде.
 *
 * Если static assets привязаны — используется они (как обычно).
 * Если нет — отдаём встроенную копию frontend/.
 */

import worker from './index'
import type { Env, WorkerContext } from './env'
import { INLINE_ASSETS } from './inline-assets'

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  png: 'image/png',
  svg: 'image/svg+xml',
  json: 'application/json; charset=utf-8',
  ico: 'image/x-icon',
  txt: 'text/plain; charset=utf-8',
}

function decode(asset: { body: string; encoding: 'utf8' | 'base64' }): Uint8Array {
  if (asset.encoding === 'utf8') return new TextEncoder().encode(asset.body)
  const bin = atob(asset.body)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function inlineAssets(): { fetch(req: Request): Promise<Response> } {
  return {
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url)
      let path = decodeURIComponent(url.pathname)
      if (path === '/' || path === '') path = '/index.html'
      const key = path.replace(/^\//, '')
      const asset = INLINE_ASSETS[key] || INLINE_ASSETS[path]
      if (asset) {
        return new Response(decode(asset) as unknown as BodyInit, {
          headers: { 'content-type': asset.type || TYPES[key.split('.').pop() || 'html'] || 'application/octet-stream' },
        })
      }
      // SPA-fallback: неизвестные пути отдают index.html (как not_found_handling)
      const index = INLINE_ASSETS['index.html']
      if (index) {
        return new Response(decode(index) as unknown as BodyInit, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      }
      return new Response('assets not found', { status: 404 })
    },
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext): Promise<Response> {
    const e: Env = env.ASSETS ? env : ({ ...env, ASSETS: inlineAssets() } as Env)
    return worker.fetch(request, e, ctx)
  },

  async scheduled(controller: unknown, env: Env, ctx: WorkerContext): Promise<void> {
    const e: Env = env.ASSETS ? env : ({ ...env, ASSETS: inlineAssets() } as Env)
    return worker.scheduled(controller, e, ctx)
  },
}
