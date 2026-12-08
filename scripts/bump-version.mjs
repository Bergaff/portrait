/**
 * Повышает младшую версию сайта на 0.1 и синхронизирует её во всех местах.
 *
 * Зачем скрипт, а не ручная правка: версия живёт в пяти файлах (бейдж в шапке,
 * бейдж у AI-урбаниста, APP_VERSION в обоих конфигах воркера и package.json).
 * Раньше они разъезжались: в шапке было 2.0, а сервер рапортовал 2.0.0-cf.
 *
 * Запуск: node scripts/bump-version.mjs
 *         node scripts/bump-version.mjs --show
 */
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const targets = [
  { file: 'frontend/index.html', pattern: /(<span class="header-badge">v)(\d+\.\d+)(<\/span>)/g, group: 2, anyVersion: true },
  { file: 'frontend/index.html', pattern: /(<span class="version-badge">v)(\d+\.\d+)(<\/span>)/g, group: 2, anyVersion: true },
  { file: 'wrangler.toml', pattern: /(APP_VERSION = ")(\d+\.\d+)(\.0-cf")/, group: 2 },
  { file: 'wrangler.local.toml', pattern: /(APP_VERSION = ")(\d+\.\d+)(\.0-local")/, group: 2 },
  { file: 'package.json', pattern: /("version": ")(\d+\.\d+)(\.0")/, group: 2 },
]

function readVersion() {
  /* Источник правды: APP_VERSION в wrangler.toml. Бейджи в html пишутся
     вслед за ним, поэтому ручная правка одного числа не рассинхронизирует
     остальные места. */
  const conf = fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8')
  const m = conf.match(/APP_VERSION = "(\d+\.\d+)\.0-cf"/)
  return m ? m[1] : null
}

const show = process.argv.includes('--show')
const current = readVersion()
if (!current) {
  console.error('не нашёл версию в frontend/index.html')
  process.exit(1)
}

if (show) {
  console.log('версия сайта: v' + current)
  process.exit(0)
}

const [major, minor] = current.split('.').map(Number)
const next = major + '.' + (minor + 1)

for (const t of targets) {
  const file = path.join(root, t.file)
  const before = fs.readFileSync(file, 'utf8')
  let hits = 0
  const after = before.replace(t.pattern, (all, pre, ver, post) => {
    if (!t.anyVersion && ver !== current) return all
    hits++
    return pre + next + post
  })
  if (!hits) {
    console.error(`не нашёл версию ${current} в ${t.file} — проверь шаблон`)
    process.exit(1)
  }
  fs.writeFileSync(file, after)
}

/* Если бейджи в html отставали от конфига, сообщаем: значит, кто-то правил
   файлы руками и рассинхронизация уже случилась. */
const htmlNow = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8')
const badge = htmlNow.match(/<span class="header-badge">v(\d+\.\d+)<\/span>/)
if (badge && badge[1] !== next) {
  console.warn(`внимание: бейдж в шапке был v${badge[1]}, выставлен v${next}`)
}

console.log(`версия сайта: v${current} → v${next}`)
