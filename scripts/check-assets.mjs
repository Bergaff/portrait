/**
 * Проверка локальных ассетов: каждый src/href из HTML и каждый url() из CSS
 * должен существовать в frontend/ и отдаваться живым воркером.
 * Появился после того, как иконки Leaflet.Draw потерялись при переносе
 * библиотек в /vendor и кнопки рисования остались пустыми.
 *
 * Запуск: node scripts/check-assets.mjs [http://127.0.0.1:8789]
 */
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const frontend = path.join(root, 'frontend')
const base = process.argv[2] || ''
const problems = []
let checked = 0

function local(url, fromFile) {
  if (!url || /^(https?:|data:|mailto:|tel:|#|\/\/)/.test(url)) return null
  const clean = url.split(/[?#]/)[0]
  if (!clean.startsWith('/')) return null
  return { clean, file: path.join(frontend, clean.replace(/^\//, '')) }
}

function check(url, fromFile, kind) {
  const ref = local(url, fromFile)
  if (!ref) return
  checked++
  if (!fs.existsSync(ref.file)) {
    problems.push(`${kind}: ${ref.clean} (ссылка из ${path.relative(frontend, fromFile)}) — файла нет`)
  }
}

for (const name of fs.readdirSync(frontend).filter((f) => f.endsWith('.html'))) {
  const file = path.join(frontend, name)
  const html = fs.readFileSync(file, 'utf8')
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) check(m[1], file, 'html')
}

function walkCss(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkCss(full)
    else if (entry.name.endsWith('.css')) checkCss(full)
  }
}

function checkCss(file) {
  const css = fs.readFileSync(file, 'utf8')
  for (const m of css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) {
    const raw = m[1]
    if (raw.startsWith('/')) { check(raw, file, 'css'); continue }
    if (/^(data:|https?:|\/\/|#)/.test(raw)) continue
    const resolved = path.resolve(path.dirname(file), raw.split(/[?#]/)[0])
    checked++
    if (!fs.existsSync(resolved)) {
      problems.push(`css: ${raw} (ссылка из ${path.relative(frontend, file)}) — файла нет`)
    }
  }
}
walkCss(frontend)

if (base) {
  for (const problem of [...problems]) {
    /* Дублируем живой проверкой, чтобы поймать и ошибки в самом воркере. */
    const clean = problem.match(/(?:html|css): (\S+)/)[1]
    const res = await fetch(base + clean)
    if (!res.ok) problems.push(`serve: ${clean} → ${res.status}`)
  }
  for (const html of ['/', '/terms.html', '/privacy.html']) {
    const res = await fetch(base + html)
    if (!res.ok) problems.push(`serve: ${html} → ${res.status}`)
    checked++
  }
}

console.log(`проверено ссылок: ${checked}`)
if (problems.length) {
  console.log('ПРОБЛЕМЫ:')
  for (const p of problems) console.log(' -', p)
  process.exit(1)
}
console.log('все локальные ассеты на месте')
