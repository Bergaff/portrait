# Деплой только через дашборд Cloudflare (без терминала)

Есть браузер, аккаунт Cloudflare и адресная строка. Никаких команд.
Читайте сверху вниз — 4 шага по 1–2 минуты.

---

## Шаг 0. Понять, куда вы смотрите

Откройте в адресной строке:

```
https://ваш-адрес.workers.dev/__diag
```

| Что видно | Что это значит |
|---|---|
| Красивая страница «Atlas · самодиагностика» | это наш воркер, всё уже задеплоено → к шагу 2 |
| `Hello world` | это **чужой демо-воркер**. Наш код туда не попал → шаг 1 |
| Ошибка 404/522 и т.п. | адрес неверный → найдите настоящий в шаге 1 |

Настоящий адрес всегда написан в дашборде: **Workers & Pages → ваш воркер →
Overview** (или **Settings → Domains & Routes**). Там же видно имя воркера —
оно должно быть `portrait`, а не `hello-world`.

---

## Шаг 1. Заменить «Hello world» на наш код (2 способа)

### Способ A. Один файл в редакторе дашборда (самый быстрый, работает без GitHub)

Нужен файл **`worker/standalone.js`** из репозитория (в нём вшит весь интерфейс).

1. Откройте файл в репозитории на GitHub → кнопка **Raw** → выделить всё
   (Ctrl+A) → скопировать.
2. Дашборд → **Workers & Pages → hello-world → Edit code**.
3. В редакторе: Ctrl+A (выделить всё) → вставить скопированное → **Deploy**
   (кнопка справа сверху).
4. Откройте свой адрес, добавьте в конце `/__diag`. Должна открыться страница
   «Atlas · самодиагностика».

В этом режиме интерфейс раздаётся из самого кода (тот же html/css/js), поэтому
работает даже без static assets. KV и секреты добавляются в шаге 2–3.

### Способ B. Через репозиторий (для полноценной сборки из исходников)

1. Дашборд → **Workers & Pages → Create → Continue with GitHub**.
2. Выберите репозиторий **Bergaff/portrait** и ветку **arena/00cf7831-portrait**.
3. В настройках сборки (Build settings) укажите **без сборки**, только воркер:
   - **Deploy command**: `npx wrangler deploy`
   - **Root directory**: `/` (корень репозитория, там лежит `wrangler.toml`)
4. **Save and Deploy**. Cloudflare соберёт по `wrangler.toml`:
   `worker/index.ts` + статика из `frontend/`.
5. После сборки откройте выданный адрес `https://portrait.<subdomain>.workers.dev/__diag`.

Если Cloudflare просит «Build command» — оставьте пустым. Наш проект не
требует сборки фронтенда: `frontend/` — это готовые файлы, а воркер —
TypeScript, который собирает сам Wrangler.

> **Важно про `worker/bundle.js` и `worker/standalone.js`.**
> `bundle.js` — код без интерфейса (статика берётся из `frontend/`, её в
> дашборд не вставить). `standalone.js` — код **вместе** с интерфейсом, именно
> его и нужно вставлять в редактор.

---

## Шаг 2. Привязать KV (уже создан)

Дашборд → **Workers & Pages → portrait → Settings → Bindings** (в новом
интерфейсе: **Settings → Runtime → Bindings**) → **Add binding**:

| Поле | Значение |
|---|---|
| Type | **KV namespace** |
| Variable name | `PORTRAIT_KV` (ровно так, с большой буквы) |
| KV namespace | ваш созданный namespace |

**Save**. Затем **Deployments → последний деплой → Retry deploy** (или
сделайте пустой коммит в ветку, если подключён GitHub) — биндинги применяются
к новой версии. Проверка: `/__diag` показывает «KV — ✓».

---

## Шаг 3. Секреты (без терминала)

Дашборд → **portrait → Settings → Variables and Secrets** → **Add**:

| Имя | Тип | Где взять |
|---|---|---|
| `APIFY_TOKEN` | Secret | console.apify.com → Settings → Integrations → Personal API token |
| `SUPABASE_SERVICE_KEY` | Secret | Supabase → Project Settings → API → `service_role` |
| `GOOGLE_MAPS_API_KEY` | Secret (необязательно) | резерв, если Apify недоступен |

Переменные, которые уже приходят из `wrangler.toml` (`SUPABASE_URL`,
`VIP_EMAILS`, `APIFY_ACTOR_ID` и т.д.), вручную добавлять не нужно.

После добавления — **Retry deploy**. `/__diag` покажет ✓ у Apify/Supabase.

---

## Шаг 4. Проверка без терминала

| Что открыть | Ожидаемо |
|---|---|
| `/__diag` | «Всё подключено» (или список, чего не хватает, с инструкцией) |
| `/__diag?run=1` | запускает пробный анализ и показывает, сколько мест нашлось |
| `/` | наш интерфейс: карта, панель метрик, AI-чат |
| `/api/health` | JSON: `checks`, `problems`, версия |

---

## Если адрес не тот / домен

- **Workers & Pages → portrait → Settings → Domains & Routes** — здесь
  реальные адреса: `*.workers.dev` и/или ваш домен.
- Если свой домен показывает «Hello world» — в этом разделе удалите старый
  маршрут и добавьте домен к воркеру `portrait`.
- Удалить демо-воркер: **Workers & Pages → hello-world → Settings → Delete**.

## Что где нажимать (карта дашборда)

| Задача | Путь в дашборде |
|---|---|
| Вставить/обновить код | Workers & Pages → ваш воркер → **Edit code** → Deploy |
| Привязать KV | Workers & Pages → ваш воркер → **Settings → Bindings** → Add → KV namespace, имя `PORTRAIT_KV` |
| Добавить секрет | Settings → **Variables and Secrets** → Add → Secret (`APIFY_TOKEN`, `SUPABASE_SERVICE_KEY`) |
| Посмотреть адрес | Overview / **Settings → Domains & Routes** |
| Удалить «Hello world» | список воркеров → `hello-world` → Settings → Delete |
| Логи запросов | ваш воркер → **Logs** (или Observability) |

## Чего в дашборде сделать нельзя

- Загрузить папку `frontend/` целиком (для этого — способ B / GitHub).
- Изменить `wrangler.toml` (он читается из репозитория при сборке).
- Запустить `wrangler kv namespace create` — но KV вы уже создали в дашборде,
  это то же самое.
