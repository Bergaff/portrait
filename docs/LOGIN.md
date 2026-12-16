# Вход и запуск Atlas

Оставьте Supabase для Google, X и почты. Перенос пользователей и новые
таблицы Supabase для этой версии не требуются. Профили Telegram и старого
входа Mail.ru хранятся в Cloudflare KV. Эти аккаунты не объединяются с
Supabase автоматически. Для оплаченного отчёта используйте один и тот же вход.

## Вход через Google и X

В Supabase → Authentication → URL Configuration укажите Site URL
`https://portrait.tgmg.workers.dev` и добавьте
`https://portrait.tgmg.workers.dev/` в Redirect URLs.
В разделе Providers включите Google и X (Twitter OAuth 2.0, provider x).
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
Вход через Яндекс отключён, ключ геокодера можно оставить. Для старого
Mail.ru кнопка видна только при настроенном провайдере.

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
«Работа». Дом запускает бесплатный обзор. Работа служит точкой сравнения
и не запускает сбор данных. Расстояния считаются по прямой. Рабочая точка
хранится в памяти вкладки до перезагрузки. В левом верхнем углу доступно
свёрнутое меню рисования, изменения области и масштаба.
