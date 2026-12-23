# Вход в City Portrait

## Рабочие адреса

| Поле | Значение |
|---|---|
| Название приложения | City Portrait |
| Главная страница | https://cityportrait.app/ |
| Политика конфиденциальности | https://cityportrait.app/privacy |
| Условия использования | https://cityportrait.app/terms |
| Логотип | [Скачать PNG](https://cityportrait.app/city-portrait.png) |
| Авторизованный домен | `cityportrait.app` |
| Текущий OAuth callback | `https://epjtzfhlyyrzmcjqqlyw.supabase.co/auth/v1/callback` |

## Supabase

В [Authentication → URL Configuration](https://supabase.com/dashboard/project/epjtzfhlyyrzmcjqqlyw/auth/url-configuration)
задайте Site URL `https://cityportrait.app`. В Redirect URLs добавьте
`https://cityportrait.app/`. Сохраните изменения. Старый адрес Railway
удалите из разрешённых адресов, если его больше не используете.

Google и X возвращают пользователя в Supabase через OAuth callback.
После обмена кода на сессию Supabase возвращает пользователя на главную страницу City Portrait.

## Google

1. В [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients)
   выберите проект и веб-клиент, чей Client ID совпадает с указанным в Supabase → Authentication → Sign In / Providers → Google.
2. В [Branding](https://console.cloud.google.com/auth/branding) откройте Edit App.
   В App information заполните имя, почту поддержки и загрузите логотип.
   В App domain вставьте адреса главной страницы, политики и условий из таблицы.
   В Authorized domains добавьте `cityportrait.app`. Укажите контактную почту разработчика и сохраните.
3. Подтвердите владение доменом в [Search Console](https://search.google.com/search-console)
   с аккаунта владельца или редактора проекта. Выберите ресурс «Домен», введите
   `cityportrait.app`. В Cloudflare → cityportrait.app → DNS → Records добавьте TXT
   с именем `@` и значением, выданным Google. Нажмите Verify в Search Console.
   Сохраните запись после подтверждения.
4. В Clients → веб-клиент → Authorized redirect URIs проверьте текущий OAuth callback.
   Если в проекте используется браузерный Google Identity Services, добавьте
   `https://cityportrait.app` в Authorized JavaScript origins.
5. В Audience проверьте доступ внешних пользователей и статус публикации.
   В Verification Center пройдите проверку бренда, если Google её запрашивает.
   Проверка бренда и замена домена авторизации выполняются отдельно.

## X

1. В [X Developer Portal](https://developer.x.com/en/portal/dashboard) выберите приложение.
   В разделе редактирования приложения обновите название и логотип.
2. Settings → User authentication settings → Edit или Set up.
   Выберите Web App, права Read, включите Request email from users.
   В App info вставьте текущий OAuth callback в Callback URI / Redirect URL,
   заполните Website URL, Terms of Service и Privacy Policy из таблицы. Сохраните.
3. В Keys and tokens найдите OAuth 2.0 Client ID и Client Secret.
   В [Supabase → Authentication → Sign In / Providers](https://supabase.com/dashboard/project/epjtzfhlyyrzmcjqqlyw/auth/providers)
   включите X / Twitter (OAuth 2.0), укажите эти значения и сохраните.
   Не публикуйте секрет в коде или чате.

## Как перейти на auth.cityportrait.app

[Custom Domains](https://supabase.com/docs/guides/platform/custom-domains) — платная опция
платного проекта Supabase. Для работы входа со стандартным доменом она не требуется.

1. В [Supabase → Project Settings → General](https://supabase.com/dashboard/project/epjtzfhlyyrzmcjqqlyw/settings/general)
   откройте Custom Domains. Проверьте стоимость и зарегистрируйте `auth.cityportrait.app`.
2. В Cloudflare → cityportrait.app → DNS → Records создайте CNAME. Имя `auth`,
   цель `epjtzfhlyyrzmcjqqlyw.supabase.co`, проксирование DNS only (серое облако).
   Корневую запись сайта оставьте без изменений.
3. Добавьте все записи проверки TXT, которые покажет Supabase. Если имя выглядит как
   `_acme-challenge.auth.cityportrait.app`, относительное имя в зоне — `_acme-challenge.auth`.
   Значение скопируйте целиком. В Supabase нажмите Verify и дождитесь готовности сертификата.
4. До активации добавьте в Google Clients → Authorized redirect URIs и в X → Callback URI
   второй адрес `https://auth.cityportrait.app/auth/v1/callback`. Сохраните текущий адрес.
5. Нажмите Activate в Supabase. После активации замените SUPABASE_URL в
   frontend/index.html и wrangler.toml на `https://auth.cityportrait.app`, пересоберите и
   опубликуйте Worker. Оставьте Site URL и Redirect URLs на основном сайте.
6. В приватном окне пройдите вход через каждого провайдера и проверьте возврат
   на cityportrait.app, профиль и выход. Смена домена может потребовать повторного входа.

## Вход через Telegram

В @BotFather выберите бота и задайте /setdomain для cityportrait.app.
В Worker добавьте TELEGRAM_BOT_NAME без @ как текстовую переменную и
TELEGRAM_BOT_TOKEN как секрет. Для профиля нужен PORTRAIT_KV, для подписи
сессии — SUPABASE_SERVICE_KEY. Проверьте telegram.ready в /api/auth/config.
Кнопка вызывает Telegram.Login.auth. Сервер проверяет подпись Telegram.
Числовой ID бота доступен клиенту. Токен остаётся на сервере.

## Тестовый доступ по Telegram ID

Войдите через Telegram и откройте профиль. Скопируйте свой числовой Telegram ID.
В Worker portrait задайте секрет ADMIN_TELEGRAM_ID и опубликуйте изменения.
Для нескольких аккаунтов перечислите числовые ID в одном значении, например `123456789,987654321`.
Допустимы также пробелы, переносы строк и точки с запятой. Для отзыва доступа удалите ID из списка.
В отдельном Worker portrait-alerts эта переменная по-прежнему задаёт одного получателя уведомлений.
Даже при отключённых продажах доступ администратора остаётся активным. Выйдите и снова войдите через
Telegram, выберите дом, затем «Разбор района» и «Запустить без оплаты».
Если тариф «Админ» не появился,
проверьте ID и способ входа.

Общий лимит для всех Telegram-администраторов составляет семь разборов в сутки UTC в рамках общего лимита.
Каждый запуск может потратить до $1 на Apify плюс расходы на ИИ.
Повтор идентичного успешного теста в течение 24 часов возвращает прежний результат.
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

Нажмите на карту или выберите адрес из поиска, затем нажмите
«Выбрать этот дом». Сначала появятся заведения в самом доме. Выберите радиус
и нажмите «Обзор района». Расстояния считаются по прямой. Дом и радиус хранятся
в адресе страницы (#home=…) и остаются после обновления.
