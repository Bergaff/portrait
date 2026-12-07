#!/usr/bin/env node
/**
 * Доктор деплоя: «на сайте Hello world» лечится за одну команду.
 *
 *   node scripts/doctor.mjs                        # проверить прод
 *   node scripts/doctor.mjs https://my.workers.dev # по конкретному адресу
 *   node scripts/doctor.mjs --local                # локальный wrangler dev
 *
 * Что проверяет:
 *   1. кто отвечает: наш воркер или чужой/дефолтный;
 *   2. привязаны ли assets, KV, Apify;
 *   3. отдаётся ли интерфейс (ищем маркеры нашего index.html);
 *   4. работает ли /api/analyze.
 */

import { execSync } from 'node:child_process'

const DEFAULT_URL = 'https://portrait.tech-tim2030.workers.dev'
const argv = process.argv.slice(2)
const local = argv.includes('--local')
const base = (argv.find((a) => a.startsWith('http')) || (local ? 'http://127.0.0.1:8787' : DEFAULT_URL)).replace(/\/$/, '')

const c = {
  reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', dim: '\x1b[2m', bold: '\x1b[1m',
}
const ok = (m) => console.log(`${c.green}✓${c.reset} ${m}`)
const bad = (m) => console.log(`${c.red}✗${c.reset} ${m}`)
const warn = (m) => console.log(`${c.yellow}!${c.reset} ${m}`)
const info = (m) => console.log(`${c.dim}· ${m}${c.reset}`)

async function get(path, init) {
  try {
    const r = await fetch(base + path, { ...init, signal: AbortSignal.timeout(20000) })
    const text = await r.text()
    return { status: r.status, text, headers: r.headers }
  } catch (e) {
    return { status: 0, text: '', error: String(e.message || e) }
  }
}

let failures = 0
console.log(`\n${c.bold}Atlas · проверка деплоя${c.reset}  ${c.dim}${base}${c.reset}\n`)

// 1. маркер нашего воркера
const marker = await get('/__portrait_ready__')
let markerJson = null
try { markerJson = JSON.parse(marker.text) } catch { /* not ours */ }

if (markerJson && markerJson.worker === 'portrait') {
  ok(`это наш воркер (версия ${markerJson.version})`)
} else if (marker.status === 200) {
  failures++
  bad('на адресе отвечает НЕ наш воркер — похоже, открыт дефолтный «Hello world»')
  if (/hello world/i.test(marker.text)) {
    info('ответ: "Hello world" — это демо-воркер, созданный в дашборде')
    info(`лечится: в папке проекта выполнить  npx wrangler deploy`)
    info('или задеплоить заново и убедиться, что в выводе есть "Uploaded portrait" и "assets"')
  } else {
    info(`первые 120 символов ответа: ${JSON.stringify(marker.text.slice(0, 120))}`)
  }
  info(`правильный адрес можно взять из вывода wrangler: строки "Uploaded" / "Deployed"`)
} else {
  failures++
  bad(`маркер воркера не отвечает (status ${marker.status || 'network error'})`)
  if (marker.error) info(marker.error)
}

// 2. health
const health = await get('/api/health')
let h = null
try { h = JSON.parse(health.text) } catch { /* ignore */ }
if (h && h.engine === 'cloudflare-workers') {
  ok(`/api/health отвечает (${h.status})`)
  const checks = h.checks || {}
  let missing = 0
  for (const [name, good] of Object.entries(checks)) {
    if (good) ok(`  ${name}`)
    else {
      warn(`  ${name} — не привязан`)
      missing++
    }
  }
  for (const p of h.problems || []) info(`  ${p}`)
  if (missing) info(`  не критично для запуска: ${missing} биндинг(ов) без значения`)
} else {
  failures++
  bad('/api/health не наш (нет engine=cloudflare-workers)')
}

// 3. статика
const page = await get('/')
const looksLikeOurs = /Atlas Urban Analytics|header-title|id="map"/.test(page.text)
if (page.status === 200 && looksLikeOurs) {
  ok(`интерфейс отдаётся (${page.text.length} байт)`)
} else if (page.status === 200 && /Hello world/i.test(page.text)) {
  failures++
  bad('на / отдаётся "Hello world" — статика не подключена')
  info('в wrangler.toml должен быть блок [assets] с directory = "./frontend"')
  info('затем: npx wrangler deploy')
} else if (page.status === 200 && /assets не подключ|воркер работает, статика/i.test(page.text)) {
  failures++
  bad('воркер наш, но assets не привязаны (страница-заглушка)')
  info('деплой из папки проекта: npx wrangler deploy')
} else {
  failures++
  bad(`/ отвечает ${page.status}, интерфейс не распознан`)
}

// 4. API-анализ (локально — демо-данные)
const an = await get('/api/analyze', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ bbox: '-8.512,115.256,-8.500,115.268', categories: ['Еда', 'Спорт'] }),
})
let a = null
try { a = JSON.parse(an.text) } catch { /* ignore */ }
if (an.status === 200 && a && typeof a.scores?.overall === 'number') {
  ok(`/api/analyze работает: ${a.scores.total_places} мест, источник ${a.source}`)
  if (a.coverage) info(a.coverage)
} else {
  failures++
  bad(`/api/analyze не ответил как надо (status ${an.status})`)
  if (a?.detail || a?.error) info(String(a.detail || a.error).slice(0, 200))
}

// 5. подсказки по конфигу
try {
  const toml = execSync('grep -n "REPLACE_WITH_KV_NAMESPACE_ID\\|^name = \\|directory = " wrangler.toml', { encoding: 'utf8' })
  if (toml.includes('REPLACE_WITH_KV_NAMESPACE_ID')) {
    warn('в wrangler.toml всё ещё стоит заглушка id KV — вставьте id из `wrangler kv namespace create`')
  } else {
    info('wrangler.toml: id KV заполнен')
  }
} catch { /* нет файла — пропускаем */ }

console.log('')
if (failures === 0) {
  ok(`${c.bold}Деплой на месте${c.reset} — интерфейс и API на этом адресе наши.`)
  if ((h?.problems || []).length) warn('но не все секреты заданы (см. выше) — часть функций будет в резервном режиме')
} else {
  bad(`${failures} проблем(ы). Самая частая: деплой не из папки проекта или имя воркера не совпадает.`)
  info('канонический порядок:')
  info('  npx wrangler kv namespace create PORTRAIT_KV   # id → wrangler.toml')
  info('  npx wrangler secret put APIFY_TOKEN')
  info('  npx wrangler deploy                            # из корня проекта')
}
console.log('')
process.exit(failures === 0 ? 0 : 1)
