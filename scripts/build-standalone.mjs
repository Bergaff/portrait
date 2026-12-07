#!/usr/bin/env node
/**
 * Собирает ОДИН файл worker/standalone.js, в который вшит весь интерфейс
 * (index.html, css, js, иконка). Нужен для деплоя через редактор в дашборде
 * Cloudflare, где нет ни терминала, ни загрузки папок.
 *
 *   npm run cf:bundle
 *
 * Что делает:
 *   1. читает frontend/ и генерирует worker/inline-assets.ts;
 *   2. собирает worker/standalone.ts в один IIFE-модуль (esbuild);
 *   3. пишет worker/standalone.js + печатает размер.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import zlib from 'node:zlib'

const root = process.cwd()
const frontend = path.join(root, 'frontend')
const out = path.join(root, 'worker', 'standalone.js')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

const TEXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt'])

function walk(dir, base = dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full, base))
    else out.push(full)
  }
  return out
}

const files = walk(frontend)
const assets = {}
for (const file of files) {
  const rel = path.relative(frontend, file).split(path.sep).join('/')
  const ext = path.extname(file).toLowerCase()
  const type = TYPES[ext] || 'application/octet-stream'
  const buf = fs.readFileSync(file)
  /* Большие текстовые файлы (leaflet.js, chart.umd.js, supabase.js, style.css)
     сжимаем gzip: в git и в коде дашборда это экономит сотни килобайт, а
     раскрытие одно на запрос. Мелочь оставляем как есть, чтобы diff читался. */
  const GZIP_MIN = 24 * 1024
  if (TEXT.has(ext) && buf.length >= GZIP_MIN) {
    const packed = zlib.gzipSync(buf, { level: 9 })
    assets[rel] = { body: packed.toString('base64'), type, encoding: 'base64', inflated: true }
  } else if (TEXT.has(ext)) {
    assets[rel] = { body: buf.toString('utf8'), type, encoding: 'utf8' }
  } else {
    assets[rel] = { body: buf.toString('base64'), type, encoding: 'base64' }
  }
}

const ts = `// АВТОГЕНЕРАЦИЯ. Не редактировать: npm run cf:bundle
export type InlineAsset = { body: string; type: string; encoding: 'utf8' | 'base64'; inflated?: boolean }
export const INLINE_ASSETS: Record<string, InlineAsset> = ${JSON.stringify(assets, null, 2)}
`
fs.writeFileSync(path.join(root, 'worker', 'inline-assets.ts'), ts)

execSync(
  `npx esbuild worker/standalone.ts --bundle --format=esm --target=es2022 ` +
    `--outfile=worker/standalone.js --log-level=error`,
  { cwd: root, stdio: 'inherit' },
)

// --- Сборка для деплоя (то, что грузит Cloudflare из GitHub) ---------------
// wrangler.toml указывает main = worker/standalone.js. Если человек деплоит
// кнопкой из репозитория, wrangler сам подхватит этот файл. Если деплой идёт
// через `wrangler deploy` из папки проекта — тоже. Отдельный dist/ не нужен,
// чтобы не появилось двух «источников правды».

const size = fs.statSync(out).size
const kb = (size / 1024).toFixed(0)
console.log(`\n✓ worker/standalone.js готов — ${kb} KiB`)
if (size > 1000 * 1024) console.warn('! больше 1 МБ: лимит бесплатного воркера — 3 МБ, но вставлять в редактор неудобно')
console.log('  Этот файл вставляется целиком в дашборде: Workers & Pages → ваш воркер → Edit code → Deploy')
