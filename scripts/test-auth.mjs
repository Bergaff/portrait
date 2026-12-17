/**
 * Тесты входа: Telegram, Яндекс, Mail.ru.
 * Проверяют то, что можно проверить без реальных провайдеров: конфиг,
 * адреса редиректа, одноразовый state, подпись Telegram на тестовом векторе,
 * cookie сессии, чтение тарифа из cookie и выход.
 *
 * Запуск: npm run cf:bundle && node scripts/test-auth.mjs
 */

/* Проверка входов без реальных провайдеров: конфиг, старт, подпись Telegram, сессия. */
import worker from '../worker/standalone.js'
import crypto from 'node:crypto'

const kv = new Map()
const env = {
  APP_VERSION: 'test',
  PORTRAIT_KV: {
    get: async (k) => (kv.has(k) ? kv.get(k) : null),
    put: async (k, v) => { kv.set(k, String(v)) },
    delete: async (k) => { kv.delete(k) },
  },
  TELEGRAM_BOT_TOKEN: '123456:TEST-TOKEN-abcdefghijklmnop',
  TELEGRAM_BOT_NAME: 'atlas_login_bot',
  YANDEX_CLIENT_ID: 'yandex-id',
  YANDEX_CLIENT_SECRET: 'yandex-secret',
  MAILRU_CLIENT_ID: 'mailru-id',
  MAILRU_CLIENT_SECRET: 'mailru-secret',
  SUPABASE_SERVICE_KEY: 'svc',
  SUPABASE_URL: 'https://x.supabase.co',
}
const ctx = { waitUntil() {}, passThroughOnException() {} }
const base = 'https://atlas.test'
global.fetch = async () => new Response(null, {status:400})
const call = (path, init) => worker.fetch(new Request(base + path, init), env, ctx)

const report = []
const check = (n, ok, x = '') => report.push(`${ok ? 'ok  ' : 'FAIL'} ${n}${x ? ' :: ' + x : ''}`)

// 1) конфиг показывает, что настроено
let r = await call('/api/auth/config')
let cfg = await r.json()
check('конфиг отвечает 200', r.status === 200)
check('конфигурация без Яндекса', cfg.telegram.ready && !cfg.yandex && cfg.mailru.ready, JSON.stringify(cfg.telegram))
check('Telegram publishes only bot ID',cfg.telegram.botId==='123456' && !JSON.stringify(cfg).includes(env.TELEGRAM_BOT_TOKEN))
check('адрес возврата Telegram абсолютный', cfg.telegram.callback === base + '/api/auth/telegram/callback')

// 2) старт OAuth: 302 на провайдера и state в KV
for (const provider of ['vk','yandex']) {
  for (const action of ['start','callback']) {
    const disabled = await call('/api/auth/'+provider+'/'+action)
    check(provider+' '+action+' отключён', disabled.status===404)
  }
}
r = await call('/api/auth/mailru/start')
check('mail.ru: редирект на oauth.mail.ru', r.status === 302 && (r.headers.get('location') || '').startsWith('https://oauth.mail.ru/login?'))

const state = new URL(r.headers.get("location")).searchParams.get("state")
// 3) подпись Telegram: собираем как это делает виджет
const botToken = env.TELEGRAM_BOT_TOKEN
const fields = { id: '778899', first_name: 'Олексей', username: 'olekksiy', auth_date: String(Math.floor(Date.now() / 1000)) }
const dataCheck = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n')
const secret = crypto.createHash('sha256').update(botToken).digest()
const hash = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex')
const qs = new URLSearchParams({ ...fields, hash })
r = await call('/api/auth/telegram/callback?' + qs.toString())
check('telegram: подпись принята, редирект на главную', r.status === 302 && (r.headers.get('location') || '').includes('welcome=1'))
const cookie = r.headers.get('set-cookie') || ''
check('cookie сессии HttpOnly и SameSite', /HttpOnly/i.test(cookie) && /SameSite=Lax/i.test(cookie) && /qp_session=/.test(cookie))
const sessionValue = cookie.match(/qp_session=([^;]+)/)?.[1] || ''
check('аккаунт сохранён в KV', kv.has('acct:telegram_778899'))

// 4) /api/auth/me узнаёт человека по cookie
r = await call('/api/auth/me', { headers: { cookie: 'qp_session=' + sessionValue } })
const me = await r.json()
check('профиль по cookie', me.signed_in === true && me.name === 'Олексей' && me.provider === 'telegram' && me.id === 'telegram_778899', JSON.stringify(me).slice(0, 90))

// 5) статус тарифа читает нашу cookie
r = await call('/api/auth/status', { method: 'POST', headers: { cookie: 'qp_session=' + sessionValue, 'content-type': 'application/json' }, body: '{}' })
const st = await r.json()
check('тариф берётся из cookie', st.source === 'portrait-token' && st.user_id === 'telegram_778899', JSON.stringify(st))

// 6) подделка отклоняется
const forged = new URLSearchParams({ ...fields, hash: 'deadbeef' })
r = await call('/api/auth/telegram/callback?' + forged.toString())
check('поддельная подпись отклонена', r.status === 302 && (r.headers.get('location') || '').includes('auth_error='))

// 7) просроченные данные отклоняются
const old = { ...fields, auth_date: String(Math.floor(Date.now() / 1000) - 90000) }
const oldCheck = Object.keys(old).sort().map((k) => `${k}=${old[k]}`).join('\n')
const oldHash = crypto.createHmac('sha256', secret).update(oldCheck).digest('hex')
r = await call('/api/auth/telegram/callback?' + new URLSearchParams({ ...old, hash: oldHash }).toString())
check('старые данные отклонены', (r.headers.get('location') || '').includes('auth_error='))

// 8) state одноразовый: после первого возврата ключ исчезает, повтор отклоняется
const before = kv.has('oauth:' + state)
r = await call('/api/auth/mailru/callback?state=' + state + '&code=abc')
const after = kv.has('oauth:' + state)
check('state был выдан и после возврата удалён', before === true && after === false)
check('повтор с тем же state не пускает', r.status === 302 && (r.headers.get('location') || '').includes('auth_error='), (r.headers.get('location') || String(r.status)))
const r2 = await call('/api/auth/mailru/callback?state=' + state + '&code=abc')
check('второй повтор отклонён без 500', r2.status === 302 && (r2.headers.get('location') || '').includes('auth_error='), String(r2.status))

// 9) выход снимает cookie
r = await call('/api/auth/logout', { method: 'POST' })
check('logout обнуляет cookie', r.status === 204 && /qp_session=;/.test(r.headers.get('set-cookie') || ''))

console.log(report.join('\n'))
const failed = report.filter((x) => x.startsWith('FAIL'))
console.log('\nитог: ' + (report.length - failed.length) + '/' + report.length)
process.exit(failed.length ? 1 : 0)
