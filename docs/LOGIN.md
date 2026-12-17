# Вход и запуск Atlas

Оставьте Supabase для Google и X. Перенос пользователей и новые
таблицы Supabase для этой версии не требуются. Профили Telegram и старого
входа Mail.ru хранятся в Cloudflare KV. Эти аккаунты не объединяются с
Supabase автоматически. Для оплаченного отчёта используйте один и тот же вход.

## Вход через Google и X

В Supabase → Authentication → URL Configuration укажите Site URL
`https://portrait.tgmg.workers.dev` и добавьте
`https://portrait.tgmg.workers.dev/` в Redirect URLs.
В разделе Providers включите Google и X (Twitter OAuth 2.0, provider x).
В X откройте User authentication settings, выберите Web App и включите
Request email from users. Укажите сайт, /terms.html и /privacy.html.
Используйте OAuth 2.0 Client ID и Client Secret из Keys and tokens.
В обоих приложениях провайдеров укажите callback проекта Supabase
`https://epjtzfhlyyrzmcjqqlyw.supabase.co/auth/v1/callback`.
Сохраните Client ID и Client Secret каждого приложения в Supabase.
При смене проекта обновите также SUPABASE_URL и публичный ключ в
frontend/index.html и wrangler.toml. Сервисный ключ доступен только Worker.

## Вход через Telegram

В @BotFather выберите бота и задайте /setdomain для portrait.tgmg.workers.dev.
В Worker добавьте TELEGRAM_BOT_NAME без @ как текстовую переменную и
TELEGRAM_BOT_TOKEN как секрет. Для профиля нужен PORTRAIT_KV, для подписи
сессии — SUPABASE_SERVICE_KEY. Проверьте telegram.ready в /api/auth/config.
Кнопка вызывает Telegram.Login.auth. Сервер проверяет подпись Telegram.
Числовой ID бота доступен клиенту. Токен остаётся на сервере.

## Тестовый доступ по Telegram ID

Войдите через Telegram и откройте профиль. Скопируйте свой числовой Telegram ID.
Задайте ADMIN_TELEGRAM_ID в Cloudflare Workers как секрет и опубликуйте изменения.
В /admin включите «Разрешить выдачу и запуск». Выйдите и снова войдите через
Telegram, выберите дом, затем «Разбор района» и «Запустить тестовый разбор».
Проверьте, что форма предупреждает о расходах. Если появляется ввод кода,
проверьте ID и способ входа.

Лимит составляет три тестовых запуска в сутки UTC в рамках общего лимита.
Каждый запуск может потратить до $1 на Apify плюс расходы на ИИ.
Повтор идентичного успешного теста в течение часа возвращает прежний результат.
Тесты отображаются в расходах и статистике запусков с префиксом test:.
Выручка и количество продаж остаются прежними. Удалите ADMIN_TELEGRAM_ID,
чтобы отключить тестовый доступ. Ключ /admin управляется отдельно.

## Cloudflare

Откройте Workers & Pages → portrait → Settings → Variables and Secrets.
Добавьте как Secret только недостающие ADMIN_TOKEN, APIFY_TOKEN,
SUPABASE_SERVICE_KEY, DEEPSEEK_API_KEY и TELEGRAM_BOT_TOKEN. Не добавляйте
их в исходники или переменные клиентской сборки. ADMIN_TOKEN — отдельный
случайный ключ для /admin, например результат команды `openssl rand -hex 32`.
Подключите KV с binding PORTRAIT_KV и D1 с binding LEDGER. Для деплоя
из GitHub закрепите обе привязки в wrangler.toml с реальными ID.
[Миграции D1 и запуск панели](ADMIN.md). После деплоя проверьте /api/health,
вход через каждого провайдера и сохранение лимитов в /admin.
На старой версии /admin может открывать карту из-за SPA fallback.

## Карта

Нажмите на карту или выберите адрес из поиска, затем выберите «Дом» или
«Работа». Выберите радиус и нажмите «Обзор района». Выбор дома и работы
сам по себе не запускает сбор данных. Расстояния считаются по прямой.
Рабочая точка хранится в памяти вкладки до перезагрузки.
