# Atlas · «Портрет квартала» — Cloudflare Workers edition

[Настройка входа и Cloudflare](docs/LOGIN.md)

**Аренда.** [Сценарии, сборка и доступ к Google Maps](docs/RENTAL.md). Бесплатный анализ и фоновые обновления используют OSM. Для Apify нужен вход и разбор на балансе. [Админка, D1, DeepSeek и подтверждение оплаты вручную](docs/ADMIN.md).

Сервис анализа городской среды: выделяешь область на карте → получаешь индекс
квартала, инфраструктурные метрики, «что важно знать», «чего не хватает»,
AI-отчёт и — главное — **что изменилось с прошлого раза**.

Версия 2.0 работает на **Cloudflare Workers + Static Assets + KV + Workers AI**.
Внешний вид и сценарии остались теми же, что в v1.85 (Leaflet-карта, рисование
области, правая панель с метриками, AI-чат, отчёт с графиками и PDF).

```
┌──────────────────────────────────────────────────────────────────┐
│  браузер                                                         │
│  frontend/index.html + js/app.js + css/style.css   (design v1.85)│
└───────────────┬──────────────────────────────────────────────────┘
                │  /api/*  (Worker)          всё остальное → ASSETS
┌───────────────▼──────────────────────────────────────────────────┐
│  worker/index.ts                                                 │
│   ├─ api.ts          роутер: контракты старых эндпоинтов         │
│   ├─ apify.ts        скраперы карт (Apify) — основной источник    │
│   ├─ places.ts       Google Places (New) — опциональный резерв    │
│   ├─ osm.ts          Overpass/OSM — бесплатный fallback          │
│   ├─ snapshots.ts    KV: слепки районов + дифф «что изменилось»  │
│   ├─ analysis.ts     метрики, алерты, «чего не хватает»          │
│   ├─ ai.ts           Workers AI (чат, отчёт) → OpenRouter опц.   │
│   ├─ auth.ts         план (free/pro/vip) + подписанный JWT       │
│   ├─ geo.ts/geo-verify.ts  геокодинг + проверка «тут есть жизнь» │
│   └─ demo.ts         фикстура Бали для локального предпросмотра  │
└───────────────┬──────────────────────────────────────────────────┘
                │
     Google Places · Overpass · Nominatim/Photon/Яндекс · Workers AI · KV
```

## Быстрый старт

```bash
npm install

# локальный предпросмотр без интернета и без ключей (демо-район Убуд)
npm run cf:dev:local          # http://localhost:8787

# локально с реальными ключами (нужен аккаунт Cloudflare для Workers AI)
cp .dev.vars.example .dev.vars   # и вписать ключи
npm run cf:dev
```

Прод:

```bash
npx wrangler login
npx wrangler kv namespace create PORTRAIT_KV     # id → wrangler.toml
npx wrangler secret put GEOAPIFY_API_KEY        # подсказки адресов
npx wrangler secret put APIFY_TOKEN              # скраперы Яндекс/Google карт
npx wrangler secret put SUPABASE_SERVICE_KEY     # статусы VIP/PRO
npm run cf:deploy
```

Переменные, секреты и хранилище (нужен ли бакет/БД) — [docs/ENV.md](docs/ENV.md).
Деплой, лимиты, стоимость, откат — [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md).
Главное про актуальность данных и Бали — [docs/FRESHNESS.md](docs/FRESHNESS.md).

## API

Контракты старых эндпоинтов сохранены — фронтенд можно не менять при миграции.

| Метод | Путь | Что делает |
|---|---|---|
| POST | `/api/analyze` | анализ области `{bbox, categories?}`; `?refresh=1` — принудительно свежие данные |
| GET | `/api/building?lat&lon&house` | заведения в самом доме по OpenStreetMap |
| POST | `/api/support` | запрос из профиля в Telegram администратора |
| POST | `/api/scrape/start` | «премиум»-путь: `{bbox, circle, categories, house}` → `run_id` |
| GET | `/api/scrape/status/:runId` | результат по `run_id` (в KV, живёт час) |
| POST | `/api/chat` | `{question\|message, org_text, scores, history}` → `{answer, response}` |
| POST | `/api/report` | `{scores, org_text, scraped_data, city, changes}` → `{report}` |
| GET | `/api/search?q=` | Geoapify для подсказок, ручной резерв Nominatim при submit=1 |
| GET | `/api/geocode/resolve?lat=&lon=` | что это за место (Бали-дружелюбно) |
| GET | `/api/geocode/verify?bbox=` | «тут вообще есть жизнь?» |
| POST | `/api/auth/status` | план пользователя (`free/pro/vip/trial`) |
| POST | `/api/auth/session` | Supabase-сессия → подписанный план-токен |
| POST | `/api/auth/trial` | 7 дней PRO, один раз на пользователя |
| GET | `/api/watchlist` | наблюдаемые зоны и их слепки |
| GET | `/api/digest?days=7` | «что изменилось за неделю» по всем зонам |
| GET | `/api/health` | состояние: ключи, KV, версия, политика снапшотов |

Что нового в ответе `/api/analyze` (всё аддитивно):

```jsonc
{
  "organizations": [/* старый формат + status, open_now, category_ui */],
  "scores": { "overall": 61, "closed_permanently": 2, "open_now": 33, ... },
  "categories": { "Еда": 18, "Здоровье": 3 },
  "org_text": "…",
  "area": { "name": "Ubud", "bbox": "…", "verify": { "ok": true } },
  "freshness": { "age_min": 0, "age_label": "только что", "source": "google", "stale": false },
  "changes": { "available": true, "opened": 4, "closed": 2, "headline": "…" },
  "alerts": [ { "kind": "closed_forever", "title": "…", "names": ["…"] } ],
  "gaps": [ { "category": "Спорт", "verdict": "мало (3) — …" } ],
  "brief": { "headline": "…", "recommendation": "…" },
  "limits": { "places_requests": 9, "snapshot_ttl_days": 30 }
}
```

## Что изменилось по сравнению с v1.85

| Было (Railway + FastAPI) | Стало (Cloudflare) |
|---|---|
| Python/uvicorn-сервер, Docker | Worker, ноль серверов, деплой за секунды |
| Парсер Яндекс.Карт через Apify (долго, платно, хрупко) | Apify-скраперы как основной путь + нормализация ответа любого актора, Google Places — опциональный резерв |
| «Свежесть» никак не показывалась | Возраст данных всегда на экране + кнопка «Обновить» |
| История — только в localStorage | Слепки районов в KV + дифф «открылось/закрылось» |
| «Индекс 0/100», если данных нет | Понятная причина: вода/пустыня/пусто по категориям |
| PRO/VIP флаг в localStorage | Подписанный HMAC-JWT + таблица подписок в KV |
| Нет фоновых задач | Cron: еженедельный обход наблюдаемых зон → дайджест |

Дизайн, вёрстка, сценарии, PDF-отчёт, чат, авторизация через Supabase — сохранены.
Починен баг из репозитория: в `frontend/index.html` блок отчёта был обрезан
(`... (тут много кода) ...`), из-за чего модалка отчёта и графики не работали.

## Структура

```
app/, components/, lib/, next.config.mjs   — Next.js-витрина из v1.85 (не тронута)
backend/, main.py, Dockerfile, railway.toml — старый FastAPI (не тронут, для отката)
frontend/                                   — рабочий интерфейс (static assets)
worker/                                     — новый бэкенд на Workers
docs/                                       — деплой, актуальность данных, стоимость
wrangler.toml                               — прод-конфиг
wrangler.local.toml                         — локальный предпросмотр без аккаунта
```

## Проверки

```bash
npm run cf:bundle        # один файл worker/standalone.js (весь интерфейс внутри)
npm run cf:check         # tsc для воркера (strict, без Node-типов)
npm run cf:deploy:dry    # сборка бандла + валидация конфига
npm run cf:doctor        # проверка живого деплоя (или npm run cf:doctor:local)
```

Нет терминала — только дашборд? Соберите/возьмите `worker/standalone.js`
(интерфейс вшит внутрь) и вставьте его в **Edit code** воркера:
[docs/MVP.md](docs/MVP.md) · [docs/DASHBOARD.md](docs/DASHBOARD.md). Диагностика в браузере — `/diag` (или `/health`), без терминала.

Если на сайте «Hello world» — это чужой демо-воркер, а не наш код.
`npm run cf:doctor` покажет это и подскажет команды: см. раздел 4.1 в
[docs/CLOUDFLARE.md](docs/CLOUDFLARE.md).

### Поиск адресов

Для подсказок используйте отдельный ключ Geoapify на бесплатном тарифе.
Ключ хранится в секретах Worker. Таблица search_usage в D1 LEDGER создаётся автоматически.
Счётчик резервирует до 2900 внешних запросов Geoapify за сутки UTC, включая ошибки.
Повторные ответы доступны до часа в кеше текущего узла Cloudflare.
Без ключа или при исчерпании квоты доступен поиск по Enter через Nominatim
(до 500 запросов в сутки, интервал 1,1 с между резервированиями). Без D1
доступны локальные города, координаты и ранее кешированные ответы.

Справочник городов подготовлен из [GeoNames cities15000](https://download.geonames.org/export/dump/cities15000.zip)
по [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Отобраны столицы,
города от 20 тыс. жителей в основном регионе и от 250 тыс. в остальных странах.
Для обновления запустите `python scripts/cities.py cities15000.zip`, обновите версию
запроса к cities.json в frontend/js/search.js и пересоберите Worker.
