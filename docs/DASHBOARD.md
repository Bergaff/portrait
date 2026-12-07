# Деплой только через дашборд Cloudflare (без терминала)

Есть браузер, аккаунт Cloudflare и адресная строка. Никаких команд.
Читайте сверху вниз — 4 шага по 1–2 минуты.

---

## Шаг 0. Понять, куда вы смотрите

Откройте в адресной строке (вместо `портрет` — свой адрес):

```
https://портрет.tgmg.workers.dev/diag
https://портрет.tgmg.workers.dev/health
https://портрет.tgmg.workers.dev/ready
```

| Что видно | Что это значит |
|---|---|
| страница «Atlas · самодиагностика» | это наш воркер, всё уже задеплоено → к шагу 2 |
| JSON `{"status":...}` на `/health` | воркер жив, смотри `checks` и `problems` |
| `Hello world` | это **чужой демо-воркер** → шаг 1 |
| `404 Неизвестный маршрут: /diag` | воркер **старый** (деплой не прошёл) → шаг 1 |
| Ошибка 522/1016 | адрес не тот → найдите настоящий в шаге 1 |

> Работают оба варианта адресов: короткие `/diag`, `/health`, `/ready` и
> технические `/__diag`, `/api/health`, `/__portrait_ready__`.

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
4. Откройте свой адрес, добавьте в конце `/diag`. Должна открыться страница
   «Atlas · самодиагностика».

В этом режиме интерфейс раздаётся из самого кода (тот же html/css/js), поэтому
работает даже без static assets. KV и секреты добавляются в шаге 2–3.

### Способ B. Через репозиторий (деплой по кнопке, потом обновления сами)

1. Дашборд → **Workers & Pages → Create → Import a repository / Continue with GitHub**.
2. Выберите репозиторий **Bergaff/portrait** и ветку **arena/00cf7831-portrait**.
3. Настройки сборки:
   - **Build command**: `npm run build` (это `node scripts/build-standalone.mjs`,
     он же пересобирает `worker/standalone.js` из `worker/*.ts` + `frontend/`)
   - **Deploy command**: `npx wrangler deploy`
   - **Root directory**: `/` (корень репозитория, там лежит `wrangler.toml`)
4. **Save and Deploy**.

Почему это работает: `wrangler.toml` теперь указывает на **готовый**
`worker/standalone.js` (он лежит в репозитории), а не на `worker/index.ts`.
Поэтому Cloudflare не пытается собирать TypeScript сам.

> ⚠️ Раньше было наоборот — и деплой падал с `Turbopack build failed
> ./components/ui/button.tsx`. Причина: в `package.json` тогда
> `build` = `next build` (остатки старого Next-макета), и собирался не воркер.
> Если увидите такую ошибку снова: в настройках воркера Build command должен
> быть `npm run build`, а ветка — та, где эта правка есть.

> **Важно про `worker/bundle.js` и `worker/standalone.js`.**
> `bundle.js` — код без интерфейса (статика берётся из `frontend/`, её в
> дашборд не вставить). `standalone.js` — код **вместе** с интерфейсом, именно
> его и вставляют в редактор, и именно на него смотрит `wrangler.toml`
> (`main = "worker/standalone.js"`).
> При любом изменении `worker/*.ts` или `frontend/` пересоберите:
> `npm run cf:bundle` — иначе деплой уедет со старым кодом.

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
к новой версии. Проверка: `/diag` показывает «KV — ✓».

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

После добавления — **Retry deploy**. `/diag` покажет ✓ у Apify/Supabase.

---

## Шаг 4. Проверка без терминала

| Что открыть | Ожидаемо |
|---|---|
| `/health` | JSON: `checks`, `problems`, версия (+ ссылки на остальные проверки) |
| `/diag` | «Всё подключено» (или список, чего не хватает, с инструкцией) |
| `/diag?run=1` | запускает пробный анализ и показывает, сколько мест нашлось |
| `/ready` | `{"ok":true,"worker":"portrait",...}` — быстрый маркер «это наш код» |
| `/` | наш интерфейс: карта, панель метрик, AI-чат |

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

## Если деплой падает (что читать в логах)

Логи сборки открываются в дашборде: **Workers & Pages → ваш воркер →
Deployments → выберите деплой → Build log**.

| Строка в логе | Что значит | Что делать |
|---|---|---|
| `Turbopack build failed … components/ui/button.tsx` | запускался `next build` из старого Next-макета | Build command должен быть `npm run build` (он теперь собирает воркер), см. шаг 1Б |
| `Could not resolve "worker/index.ts"` | в конфиге остался старый `main` | `wrangler.toml` → `main = "worker/standalone.js"` |
| `npx esbuild: not found` | не установлен esbuild | он добавлен в `devDependencies`; перезапустите деплой (зависимости ставятся из `package-lock.json`) |
| `assets directory ./frontend not found` | сборка запускается не из корня | **Root directory** = `/` |
| Деплой зелёный, но на сайте `Hello world` | деплой ушёл в **другой** воркер/адрес | Overview → имя воркера; `/ready` должен отдавать `"worker":"portrait"` |

## Чего в дашборде сделать нельзя

- Загрузить папку `frontend/` целиком (для этого — способ B / GitHub).
- Изменить `wrangler.toml` (он читается из репозитория при сборке).
- Запустить `wrangler kv namespace create` — но KV вы уже создали в дашборде,
  это то же самое.
