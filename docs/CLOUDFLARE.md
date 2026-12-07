# Деплой и эксплуатация на Cloudflare

## 0. Что нужно один раз

1. Аккаунт Cloudflare (бесплатного достаточно для старта, Workers AI и
   Google Places — отдельно).
2. Ключ Google Maps Platform с включённым **Places API (New)** и биллингом.
3. `npx wrangler login` (или `CLOUDFLARE_API_TOKEN` в CI).

## 1. KV для снапшотов

```bash
npx wrangler kv namespace create PORTRAIT_KV
# ⛅ Created namespace "portrait-PORTRAIT_KV" with id "abc123..."
```

Вписать `id` в `wrangler.toml` вместо `REPLACE_WITH_KV_NAMESPACE_ID`.
Без KV воркер тоже работает (анализ не падает), но «что изменилось» и
дайджест будут пустыми.

## 2. Секреты

```bash
npx wrangler secret put GOOGLE_MAPS_API_KEY    # обязателен для живых данных
npx wrangler secret put SUPABASE_SERVICE_KEY   # статусы VIP/PRO, OAuth-сессии
npx wrangler secret put YANDEX_GEOCODER_KEY    # опционально: RU/CIS-геокодинг
npx wrangler secret put OPENROUTER_API_KEY     # опционально: LLM вне Workers AI
npx wrangler secret put RESEND_API_KEY         # опционально: дайджест на почту
npx wrangler secret put MAILRU_SECRET          # опционально: вход через Mail.ru
```

Локально те же значения кладутся в `.dev.vars` (файл в `.gitignore`):

```
GOOGLE_MAPS_API_KEY=...
SUPABASE_SERVICE_KEY=...
```

`.dev.vars.example` в репозитории — шаблон.

## 3. Публичные переменные (`wrangler.toml`)

| Переменная | Значение | Зачем |
|---|---|---|
| `ALLOWED_ORIGINS` | `*` или список доменов | CORS для `/api/*` |
| `VIP_EMAILS` | через запятую | пожизненный VIP без оплаты |
| `SNAPSHOT_TTL_DAYS` | `30` | политика кеширования Google |
| `SNAPSHOT_STORE_NAMES` | `true` / `false` | хранить ли названия в слепках |
| `AI_MODEL` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Workers AI |
| `AI_FALLBACK_MODEL` | `meta-llama/llama-3.3-70b-instruct` | OpenRouter |
| `APP_VERSION` | `2.0.0-cf` | отдаётся в `/api/health` |

`PRO_REQUIRE_AUTH=true` (добавить в `[vars]`, когда появится платный тариф)
закроет `/api/scrape/start` для не-PRO. Сейчас выключено, чтобы старый
фронтенд без токена продолжал работать.

## 4. Деплой

```bash
npm run cf:check         # tsc strict
npm run cf:deploy:dry    # собрать бандл без публикации
npm run cf:deploy        # wrangler deploy
```

Статика берётся из `./frontend` (≈ 90 KiB, 6 файлов), `/api/*` уходит в воркер,
остальное — сразу с edge без воркера.

Проверка после деплоя:

```bash
curl https://<worker>.workers.dev/api/health
curl -X POST https://<worker>.workers.dev/api/analyze \
  -H 'content-type: application/json' \
  -d '{"bbox":"-8.512,115.256,-8.500,115.268","categories":["Еда"]}'
```

## 4.1 «На сайте Hello world» — что это и как лечить

Почти всегда это **не наш деплой**, а демо-воркер из дашборда Cloudflare
(Workers → Create → Hello world). Он живёт на своём `*.workers.dev` и
перетирает наш, если задеплоить из другой папки или под другим именем.

Диагностика одной командой:

```bash
node scripts/doctor.mjs https://ваш-адрес.workers.dev
# или
npm run cf:doctor:local     # локальный wrangler dev
```

Что она проверяет: отвечает ли наш воркер (маркер `/__portrait_ready__`),
привязаны ли assets/KV, отдаётся ли интерфейс, живой ли `/api/analyze`.

Маркеры вручную:

| Проверка | Ожидаемо |
|---|---|
| `GET /__portrait_ready__` | `{"ok":true,"worker":"portrait",...}` |
| `GET /api/health` | `{"engine":"cloudflare-workers",...}` |
| `GET /` | наш интерфейс (в исходнике есть `Atlas Urban Analytics`) |

Если `/__portrait_ready__` отдаёт `Hello world` — запрос попал в другой воркер:

1. Деплой **из корня проекта**, где лежит `wrangler.toml`:
   ```bash
   cd /path/to/portrait
   npx wrangler deploy
   ```
   В выводе должно быть `Uploaded portrait` и `assets` (6 файлов, ~100 KiB).
2. Имя воркера = `name` в `wrangler.toml` (`portrait`). Адрес появится в
   выводе: `https://portrait.<subdomain>.workers.dev`.
3. Лишний демо-воркер лучше удалить: Dashboard → Workers & Pages → выбрать
   `hello-world` → Settings → Delete. Или переименовать свой:
   `name = "portrait"` → `npx wrangler deploy` создаст/обновит именно его.
4. Если домен привязан к старому воркеру — проверьте Workers → ваш домен →
   **Routes/Custom domains**: там должен быть `portrait`, а не `hello-world`.

Дополнительно: `run_worker_first = true` в `[assets]` — важно. Без этого
Cloudflare отдаёт `index.html` напрямую, минуя `worker/index.ts`, и служебные
маршруты (`/__portrait_ready__`) не отвечают. Если assets не привязаны вообще,
воркер теперь показывает страницу-объяснение вместо `500`.

## 5. Крон и дайджест

`[triggers] crons = ["0 22 * * SUN"]` — раз в неделю воркер обходит до 25
наблюдаемых зон (все, где были анализы), обновляет слепки и пишет историю в
`digest:*`. Ручной запуск локально:

```bash
curl "http://localhost:8787/cdn-cgi/handler/scheduled"
```

Ежечасный вариант не нужен: расходы растут, а данные на Бали не настолько
быстрые. Для сезонных пиков (высокий сезон, Ньепи) можно временно поставить
`0 22 * * *`.

## 6. Ограничения Workers, о которые можно споткнуться

- **Subrequest limit**: 50 внешних запросов на воркер (free) / 1000 (paid).
  Один анализ — до 9 запросов к Places + 1–3 геокодера. С запасом.
- **CPU time**: 10 мс free / 30 с paid. Анализ — это I/O, CPU почти нет;
  ограничение не мешает.
- **KV eventual consistency**: счётчики rate-limit и слепки могут отставать на
  секунды в разных локациях. Для наших задач это не критично.
- **Нет долгих фоновых задач**: тяжёлые вещи — только через `waitUntil` или
  Queues. Сейчас используется `waitUntil` для крона и записи в KV.
- **Workers AI в локальной разработке** требует аккаунта; поэтому есть
  `wrangler.local.toml` без binding'а `AI` и с `DEMO_ANALYSIS=true`.

## 7. Откат

Старый FastAPI-стек остался в репозитории без изменений:
`main.py`, `backend/`, `Dockerfile`, `railway.toml`. Возврат к нему =
откатить деплой на Railway и переключить домен. Ничего удалять не нужно.

## 8. CI (пример)

```yaml
name: deploy
on: { push: { branches: [main] } }
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm install
      - run: npm run cf:check
      - run: npx wrangler deploy
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
```

Перед первым деплоем из CI добавьте id KV в `wrangler.toml` (или используйте
`wrangler deploy --var`/отдельный конфиг для окружений).

## Версия сайта

Версия показывается в шапке рядом с названием (бейдж `vX.Y`) и правится
только скриптом, иначе значения в шапке, у AI-урбаниста, в конфигах воркера
и в `package.json` разъезжаются.

Правило: **каждое обновление сайта повышает младшую версию на 0.1**
(2.1 → 2.2 → 2.3). Крупная версия меняется только при смене сути продукта.

```bash
npm run cf:version          # v2.1 → v2.2 во всех пяти файлах
npm run cf:version -- --show  # только показать текущую
```

Скрипт меняет: бейдж в шапке, бейдж у AI-урбаниста, `APP_VERSION` в
`wrangler.toml` (`2.2.0-cf`), `APP_VERSION` в `wrangler.local.toml`
(`2.2.0-local`) и `version` в `package.json`. После него нужен
`npm run cf:bundle`, потому что `index.html` вшивается в `standalone.js`.
