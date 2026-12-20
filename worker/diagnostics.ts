/**
 * Страница самодиагностики: /__diag
 *
 * Нужна, когда нет терминала — только адресная строка и дашборд Cloudflare.
 * Открыл ссылку → видно, наш ли это воркер, привязаны ли assets/KV/Apify,
 * работает ли анализ, и что именно нажать в дашборде, если что-то не так.
 */

import type { Env } from './env'
import { handleApi } from './api'

type Check = {
  id: string
  title: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
  fix?: string
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

async function probeAnalyze(env: Env): Promise<{ okStatus: number; places: number; source: string; coverage: string }> {
  try {
    // Локальный вызов того же воркера: минимальный квартал в Убуде
    const req = new Request('https://self.local/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bbox: '-8.512,115.256,-8.500,115.268', categories: ['Еда', 'Спорт'] }),
    })
    const res = await handleApi(req, env, { waitUntil() {} })
    const data = (await res.json()) as {
      scores?: { total_places?: number }
      source?: string
      coverage?: string
      detail?: string
    }
    return {
      okStatus: res.status,
      places: data.scores?.total_places ?? 0,
      source: data.source || '—',
      coverage: data.coverage || data.detail || '',
    }
  } catch (e) {
    return { okStatus: 0, places: 0, source: '—', coverage: String((e as Error)?.message || e) }
  }
}

export async function diagnosticsPage(env: Env, url: URL): Promise<Response> {
  const checks: Check[] = []
  const kvOk = Boolean(env.PORTRAIT_KV)
  const assetsOk = Boolean(env.ASSETS)
  const apifyOk = Boolean(env.APIFY_TOKEN)
  const supaOk = Boolean(env.SUPABASE_SERVICE_KEY)
  const aiOk = Boolean(env.AI)

  checks.push({
    id: 'worker',
    title: 'Это наш воркер',
    status: 'ok',
    detail: `Отвечает код портрета, версия ${esc(env.APP_VERSION || 'dev')}. Если бы здесь был чужой «Hello world», этой страницы бы не было.`,
  })
  checks.push({
    id: 'assets',
    title: 'Интерфейс (static assets)',
    status: assetsOk ? 'ok' : 'fail',
    detail: assetsOk
      ? 'Привязан: браузер получает index.html, js и css из папки frontend/.'
      : 'Не привязан. Дашборд → ваш воркер → Settings → Build → Static assets: убедитесь, что директория сборки — frontend.',
    fix: assetsOk
      ? undefined
      : 'Workers & Pages → ваш воркер → Settings → Build → Static assets → Directory: frontend. Либо создать воркер через Upload (см. docs/DASHBOARD.md).',
  })
  checks.push({
    id: 'kv',
    title: 'KV (снапшоты, «что изменилось»)',
    status: kvOk ? 'ok' : 'fail',
    detail: kvOk
      ? 'Привязан: слепки районов и диффы сохраняются.'
      : 'Не привязан: анализ работает, но «что изменилось», история и дайджест будут пустыми.',
    fix: kvOk
      ? undefined
      : 'Workers & Pages → KV → создать namespace → скопируйте его ID. Затем на GitHub откройте wrangler.toml → карандаш → раскомментируйте блок [[kv_namespaces]] и вставьте id → Commit. Деплой произойдёт сам.',
  })
  checks.push({
    id: 'apify',
    title: 'Apify (данные о заведениях)',
    status: apifyOk ? 'ok' : 'warn',
    detail: apifyOk
      ? `Ключ задан, актор ${esc(env.APIFY_ACTOR_ID || 'nwua9Gu5YrADL7ZDj')}.`
      : 'Ключ не задан: рейтингов, отзывов и статусов «закрыто навсегда» не будет — останется OpenStreetMap.',
    fix: apifyOk
      ? undefined
      : 'console.apify.com → Settings → Integrations → Personal API token. Затем ваш воркер → Settings → Variables and Secrets → Add → Secret → APIFY_TOKEN.',
  })
  checks.push({
    id: 'supabase',
    title: 'Supabase (вход, VIP/PRO)',
    status: supaOk ? 'ok' : 'warn',
    detail: supaOk
      ? 'Ключ задан: вход по email и OAuth работают.'
      : 'Ключ не задан: анализ доступен без входа, но кнопки «Войти»/PRO не заработают.',
    fix: supaOk
      ? undefined
      : 'Supabase → Project Settings → API → service_role key. Затем ваш воркер → Settings → Variables and Secrets → Secret → SUPABASE_SERVICE_KEY.',
  })
  checks.push({
    id: 'ai',
    title: 'Workers AI (чат и отчёт)',
    status: aiOk ? 'ok' : 'warn',
    detail: aiOk
      ? 'Привязан: «AI-урбанист» и отчёт генерируются моделью.'
      : 'Не привязан: чат и отчёт будут в шаблонном режиме (без модели).',
    fix: aiOk
      ? undefined
      : 'Ваш воркер → Settings → Bindings → Add → Workers AI, Variable name: AI. Обычно уже приходит из конфига.',
  })

  // Проверка анализа — только если есть чем отвечать (иначе съест запуск актора)
  let analyze = { okStatus: 0, places: 0, source: '—', coverage: '' }
  let analyzeDisabled = 'чтобы не запускать скрапер при каждом открытии страницы'
  if (url.searchParams.get('run') === '1') {
    analyzeDisabled = ''
    analyze = await probeAnalyze(env)
  }

  const fails = checks.filter((c) => c.status === 'fail').length
  const warns = checks.filter((c) => c.status === 'warn').length
  const overall = fails ? 'fail' : warns ? 'warn' : 'ok'

  const color = { ok: '#3ddc97', warn: '#ffc857', fail: '#ff6b6b' }[overall]
  const title = fails
    ? 'Есть блокеры — интерфейс или хранилище не привязаны'
    : warns
      ? 'Всё запускается, но часть источников не подключена'
      : 'Всё подключено'

  const rows = checks
    .map((c) => {
      const col = { ok: '#3ddc97', warn: '#ffc857', fail: '#ff6b6b' }[c.status]
      const mark = { ok: '✓', warn: '!', fail: '✗' }[c.status]
      return `<div class="row">
        <div class="mark" style="color:${col};border-color:${col}33;background:${col}14">${mark}</div>
        <div class="body">
          <div class="t">${esc(c.title)}</div>
          <div class="d">${esc(c.detail)}</div>
          ${c.fix ? `<div class="fix">Как исправить: ${esc(c.fix)}</div>` : ''}
        </div>
      </div>`
    })
    .join('')

  const analyzeBlock =
    url.searchParams.get('run') === '1'
      ? `<div class="row">
          <div class="mark" style="color:${analyze.okStatus === 200 ? '#3ddc97' : '#ff6b6b'}">${analyze.okStatus === 200 ? '✓' : '✗'}</div>
          <div class="body">
            <div class="t">Пробный анализ квартала</div>
            <div class="d">${
              analyze.okStatus === 200
                ? `HTTP 200, мест: ${analyze.places}, источник: ${esc(analyze.source)}. ${esc(analyze.coverage)}`
                : `HTTP ${analyze.okStatus || '0'}. ${esc(analyze.coverage)}`
            }</div>
          </div>
        </div>`
      : `<div class="hint">Пробный анализ не запускался (${esc(analyzeDisabled)}).
         <a href="?run=1">Запустить пробный анализ</a> — он может потратить один запуск Apify.</div>`

  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>City Portrait · самодиагностика</title>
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
  <div class="head"><div class="logo">CP</div><h1>City Portrait · самодиагностика</h1></div>
  <p class="sub">Адрес: ${esc(url.origin)} · версия ${esc(env.APP_VERSION || 'dev')} · ${new Date().toLocaleString('ru-RU')}</p>
  <div class="verdict">${esc(title)}</div>
  ${rows}
  ${analyzeBlock}
  <div class="links">
    <a href="/">Открыть интерфейс</a>
    <a href="/health">/health (JSON)</a>
    <a href="/ready">/ready (маркер воркера)</a>
    <a href="/diag?run=1">Запустить пробный анализ</a>
  </div>
  <div class="copy">Проверка одной строкой: /ready отдаёт <code>{"worker":"portrait"}</code> — значит адрес наш. Если приходит «Hello world», запрос попал в другой воркер: Workers &amp; Pages → ваш воркер → Overview / Settings → Domains &amp; Routes.</div>
  <div class="copy">Если открыт «Hello world» с этим адресом — это чужой воркер. Настоящий адрес виден в дашборде: Workers &amp; Pages → ваш воркер → вкладка «Overview»/«Settings → Domains &amp; Routes».</div>
</div></body></html>`

  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  })
}
