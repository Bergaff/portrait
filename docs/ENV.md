# Переменные, хранилище и база — что реально нужно в Cloudflare

Короткий ответ:

- **В R2 (бакет) — НЕ нужно.** В коде R2 не используется вообще.
- **Внешняя БД — НЕ нужна для запуска.** Нужен **KV** (это не бакет), 1 шт.
- **Supabase — не нужен как БД.** Он остаётся только для входа по email и для
  OAuth (Яндекс/Mail.ru), потому что фронтенд уже на нём. Хотите — можно жить
  и без него (тогда работают Free-анализ и «что изменилось», а вход/PRO — нет).
- **Секретов обязательных всего три**: `GOOGLE_MAPS_API_KEY`,
  `SUPABASE_SERVICE_KEY`, и KV-namespace (это не секрет, а id в конфиге).

---

## 0. Apify вместо Google

Основной путь — **Apify** (`APIFY_TOKEN`). Google Places остаётся
опциональным резервом, включается только если Apify не дал данных и задан
`GOOGLE_MAPS_API_KEY`. Детали: [APIFY.md](APIFY.md).

| Переменная `[vars]` | По умолчанию | Что значит |
|---|---|---|
| `APIFY_ACTOR_ID` | `fRSgBvgbsRB4o7t30` | Yandex Maps Scraper v4 (как в исходном проекте) |
| `APIFY_MAX_PLACES` | `120` | сколько мест просить на анализ |
| `APIFY_SYNC_WAIT_SEC` | `135` | минимальное ожидание Apify; не меньше таймаута по радиусу и не больше 320 секунд, без повторного запуска |

## 1. Публичные переменные (`[vars]` в `wrangler.toml`, не секреты)

| Переменная | Обязательна | Значение | Что делает |
|---|---|---|---|
| `APP_VERSION` | нет | `2.0.0-cf` | отдаётся в `/api/health` и заголовке `x-portrait-version` |
| `SUPABASE_URL` | да (если нужен вход) | `https://epjtzfhlyyrzmcjqqlyw.supabase.co` | адрес Supabase Auth |
| `SUPABASE_ANON_KEY` | да (если нужен вход) | `sb_publishable_...` | публичный ключ Supabase (не секрет) |
| `VIP_EMAILS` | нет | `PTL010012@proton.me,tech@tim2030.by` | пожизненный VIP без оплаты |
| `MAILRU_CLIENT_ID` | нет | `019e459104e27d97893914d68e0920e4` | OAuth Mail.ru |
| `ALLOWED_ORIGINS` | да | `*` или `https://domain.com,https://www.domain.com` | CORS для `/api/*` |
| `PRO_REQUIRE_AUTH` | нет | `false` | `true` = `/api/scrape/start` только для PRO |
| `SNAPSHOT_TTL_DAYS` | да | `30` | сколько дней хранить слепок (политика Google) |
| `SNAPSHOT_STORE_NAMES` | да | `true` / `false` | хранить названия в слепках или только `place_id` |
| `AI_MODEL` | да | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | модель Workers AI |
| `AI_FALLBACK_MODEL` | нет | `meta-llama/llama-3.3-70b-instruct` | модель для OpenRouter, если он задан |

Эти значения уже прописаны в `wrangler.toml` — менять нужно только
`ALLOWED_ORIGINS` (когда появится домен) и, при желании, `VIP_EMAILS`.

## 2. Секреты (`wrangler secret put ...`, в репозиторий не попадают)

| Секрет | Обязателен | Где взять | Зачем |
|---|---|---|---|
| `APIFY_TOKEN` | **да** | console.apify.com → Settings → Integrations → Personal API token | **основной источник**: скраперы Яндекс/Google карт — статусы, рейтинги, отзывы, часы |
| `GOOGLE_MAPS_API_KEY` | нет | Google Cloud Console → Places API (New) + биллинг | резерв, если Apify не ответил |
| `SUPABASE_SERVICE_KEY` | **да**, если нужен вход/PRO | Supabase → Project Settings → API → `service_role` | проверка сессии Supabase, VIP/PRO, OAuth |
| `YANDEX_GEOCODER_KEY` | нет | Яндекс.Разработчики → Геокодер | геокодинг для РФ/СНГ (Бали работает и без него) |
| `OPENROUTER_API_KEY` | нет | openrouter.ai → Keys | LLM вне Workers AI (если упёрлись в лимит) |
| `LAVA_API_KEY` | для оплаты | lava.top → Интеграции → API | создание и проверка платежей |
| `LAVA_WEBHOOK_KEY` | для оплаты | придумайте сами, 24–80 символов | этим ключом lava.top подписывает уведомления. Подключение: [LAVA.md](LAVA.md) |
| `RESEND_API_KEY` | нет | resend.com → API Keys | рассылка еженедельного дайджеста на почту |
| `MAILRU_SECRET` | нет | Mail.ru для бизнеса → приложение | вход через Mail.ru |

Команды:

```bash
npx wrangler secret put GOOGLE_MAPS_API_KEY
npx wrangler secret put SUPABASE_SERVICE_KEY
# опционально
npx wrangler secret put YANDEX_GEOCODER_KEY
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put MAILRU_SECRET
```

Проверить, что всё видно воркеру: `GET /api/health` → `places_configured: true`,
`kv: true`.

## 3. Хранилище: KV, R2 или D1?

| Что | Нужно? | Зачем |
|---|---|---|
| **KV** (`PORTRAIT_KV`) | **да, 1 namespace** | слепки районов, дифф «что изменилось», история дайджеста, подписки, rate-limit, результаты `/api/scrape/status` |
| **R2** (бакет) | **нет** | файлов/картинок/выгрузок у нас нет |
| **D1** (SQL) | **нет** | запросов «по полям» нет; всё читается по ключу |
| **Durable Objects** | **нет** | нужен для real-time совместного редактирования — не наша задача |
| **Queues** | нет (на будущее) | если запусков Places станет много — очередь вместо `waitUntil` |
| **Vectorize** | нет (на будущее) | если делать семантический поиск по отчётам |

Создание KV:

```bash
npx wrangler kv namespace create PORTRAIT_KV
# ⛅ Created namespace "portrait-PORTRAIT_KV" with id "abc123def456..."
```

Полученный `id` вставить в `wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "PORTRAIT_KV"
id = "abc123def456"
```

(Для отдельного preview-окружения `wrangler kv namespace create PORTRAIT_KV --preview`
даст `preview_id` — можно добавить второй строкой.)

Без KV воркер не падает: анализ работает, но «что изменилось», `/api/watchlist`
и `/api/digest` будут пустыми.

### Что именно лежит в KV

| Префикс ключа | Содержимое | TTL |
|---|---|---|
| `snapshot:<lat>_<lon>_<city>` | слепок района: `place_id`, статусы, рейтинги, имена | 30 дней |
| `watch:<key>` | индекс наблюдаемых зон (для крона) | 180 дней |
| `digest:<key>` | история «что изменилось» (до 52 записей) | 400 дней |
| `run:<run_id>` | результат `/api/scrape/status` | 1 час |
| `sub:<user_id>` | план подписки (`pro`/`trial` + срок) | 30 дней |
| `trial:<user_id>` | отметка «триал уже использован» | 30 дней |
| `rl:<bucket>:<ip>` | счётчики rate-limit | 1 час |

## 4. Нужна ли база данных?

По коду — **нет**. Пользователи, сессии и пароли живут в Supabase, а всё, что
сервис запоминает сам (слепки, диффы, подписки), — это пары «ключ → JSON»,
для них KV дешевле и быстрее D1.

Когда база действительно понадобится (и тогда — **D1**, не Postgres):

- личный кабинет с историей анализов на сервере (сейчас история в localStorage);
- биллинг: платежи, инвойсы, вебхуки Stripe;
- агрегаты «какой район смотрят чаще» для аналитики продукта;
- совместный доступ к зонам (команды, шеринг).

Тогда: `npx wrangler d1 create portrait-db` + миграции. Структура воркера к
этому готова — добавление D1 не ломает KV-часть.

## 5. Куда переехать с Supabase, если захочется всё в Cloudflare

Сейчас Supabase = только Auth (email + OAuth). Полностью на Cloudflare это
заменяется на **Cloudflare Access / Zero Trust** (внешние OAuth-провайдеры) или
собственный логин на D1 + WebCrypto. Это отдельная задача: нужно перенести
пользователей и заново настроить OAuth-редиректы. Пока дешевле оставить
Supabase — он бесплатен на нашем объёме и уже интегрирован во фронтенд.

## 6. Минимальный чек-лист запуска

```bash
# 1. KV
npx wrangler kv namespace create PORTRAIT_KV      # id → wrangler.toml

# 2. Секреты (минимум)
npx wrangler secret put APIFY_TOKEN
npx wrangler secret put SUPABASE_SERVICE_KEY

# 3. Домен (когда есть): ALLOWED_ORIGINS в wrangler.toml = https://ваш-домен

# 4. Деплой
npm run cf:check
npm run cf:deploy

# 5. Проверка
curl https://<worker>.workers.dev/api/health
# ожидаем: {"status":"healthy","apify_configured":true,"kv":true,...}
```

Если `apify_configured: false` — не задан `APIFY_TOKEN`. Если `kv: false` —
не вставлен `id` namespace'а в `wrangler.toml`.

## Вход: Telegram, Яндекс, Mail.ru

Три способа входа проверяются на сервере, аккаунт хранится в KV, а браузер
получает HttpOnly cookie с подписанным токеном. Supabase для входа больше не
обязателен: он остаётся только для старого входа по почте.

### Telegram (самый быстрый, без пароля)

1. В Telegram открыть **@BotFather**, команда `/newbot`, получить токен вида
   `123456789:AA...`. Имя бота без `@` понадобится интерфейсу.
2. Там же команда `/setdomain`, выбрать бота, ввести домен сайта
   (`portrait.tgmg.workers.dev`). Без этого шага кнопка не появится.
3. Задать в воркере:
   - секрет `TELEGRAM_BOT_TOKEN` — токен из шага 1;
   - переменную `TELEGRAM_BOT_NAME` — имя бота без `@`.
4. Адрес возврата уже прописан в интерфейсе:
   `/api/auth/telegram/callback`. Telegram принимает только https.

### Яндекс

1. Войти в https://oauth.yandex.ru/client/new, создать приложение.
2. Платформа — «Веб-сервисы», Redirect URI:
   `https://<домен>/api/auth/yandex/callback`.
3. Доступы: «Яндекс ID» — почта и логин (достаточно `login:email login:info`).
4. Задать `YANDEX_CLIENT_ID` (переменная) и `YANDEX_CLIENT_SECRET` (секрет).

### Mail.ru

1. https://o2.mail.ru/app, создать приложение, Redirect URI:
   `https://<домен>/api/auth/mailru/callback`.
2. Права: `userinfo` (почта, имя, аватар).
3. Задать `MAILRU_CLIENT_ID` и секрет `MAILRU_CLIENT_SECRET`.
   Старое имя `MAILRU_SECRET` тоже поддерживается.

### Что происходит при входе

- Сервер выдаёт одноразовый `state` на 10 минут и редиректит к провайдеру.
- Возврат проверяется: `state` гасится, у Telegram сверяется подпись
  `HMAC-SHA256(data-check-string, SHA256(токен_бота))` и свежесть `auth_date`
  (сутки), у Яндекса и Mail.ru код меняется на профиль только на сервере.
- Аккаунт сохраняется в KV как `acct:<провайдер>_<id>`, сессия — cookie
  `qp_session` на 30 дней, `HttpOnly; SameSite=Lax; Secure`.
- Выход (`POST /api/auth/logout`) гасит cookie: снять её иначе нельзя.

### Проверка без провайдеров

```bash
npm run cf:test     # вход, границы районов и ссылки на ассеты
```

### Границы районов (OpenStreetMap)

Кварталы подписываются именами из OSM: `boundary=administrative` уровня 8
(район), 9 (микрорайон), 10 (квартал) и `place=suburb|neighbourhood|quarter`.
Запрос идёт в Overpass и кешируется в KV на 30 дней. Другой сервер Overpass
можно указать переменной `OVERPASS_URL`. Если Overpass недоступен, сетка
кварталов считается как раньше, без имён, и об этом честно сказано в шторке.

Почему не Wikimapia: открытого API нет, условия запрещают массовую выгрузку,
часть данных закрыта. В OSM те же границы есть под лицензией ODbL, её
достаточно, чтобы показывать имена в отчёте со ссылкой на источник.
