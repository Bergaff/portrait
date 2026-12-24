/**
 * Типы окружения воркера (bindings, vars, secrets).
 * Секреты задаются через `wrangler secret put ...` — в репозитории их нет.
 */
export type Lang = 'en' | 'ru' | 'de'

export interface Env {
  LEDGER?: import("./budget").Ledger
  PUBLIC_AI?: string
  ADMIN_TOKEN?: string
  DEEPSEEK_API_KEY?: string
  /** Ключ API из кабинета lava.top */
  LAVA_API_KEY?: string
  /** Наш ключ, которым lava.top подписывает уведомления об оплате (24–80 символов) */
  LAVA_WEBHOOK_KEY?: string
  // --- bindings ---
  ASSETS: { fetch(request: Request): Promise<Response> }
  PORTRAIT_KV: KVNamespaceLike
  AI?: AiBinding

  // --- vars (wrangler.toml) ---
  APP_VERSION: string
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
  VIP_EMAILS: string
  MAILRU_CLIENT_ID: string
  ALLOWED_ORIGINS: string
  /** Имя бота без @: нужно виджету входа Telegram */
  ADMIN_TELEGRAM_ID?: string
  /** Язык интерфейса текущего запроса. Проставляет handleApi, в Cloudflare не задаётся. */
  UI_LANG?: Lang
  TELEGRAM_BOT_NAME?: string
  SNAPSHOT_TTL_DAYS: string
  SNAPSHOT_STORE_NAMES: string
  AI_MODEL: string
  AI_FALLBACK_MODEL: string

  // --- vars: Apify ---
  APIFY_ACTOR_ID: string
  APIFY_MAX_PLACES: string
  APIFY_SYNC_WAIT_SEC: string
  /** local = локальный предпросмотр (небольшой лимит мест) */
  DEPLOY_MODE?: string

  // --- secrets (могут отсутствовать) ---
  /** Основной источник данных: Apify (скраперы карт) */
  APIFY_TOKEN?: string
  /** Опциональный резерв: Google Places API (New) */
  GOOGLE_MAPS_API_KEY?: string
  SUPABASE_SERVICE_KEY?: string
  GEOAPIFY_API_KEY?: string
  YANDEX_GEOCODER_KEY?: string
  OPENROUTER_API_KEY?: string
  MAILRU_SECRET?: string
  /** Секрет Mail.ru для обмена кода; MAILRU_SECRET остаётся для старого пути */
  MAILRU_CLIENT_SECRET?: string
  /** Токен бота из @BotFather: только им проверяется подпись Telegram */
  TELEGRAM_BOT_TOKEN?: string
  /** Адрес Overpass для границ районов; по умолчанию публичный overpass-api.de */
  OVERPASS_URL?: string
  RESEND_API_KEY?: string
  DIGEST_FROM?: string
  DIGEST_TO?: string

  // --- dev-only ---
  /** Локальный предпросмотр без сети: отдавать фикстуру Бали */
  DEMO_ANALYSIS?: string
}

/** Минимальный интерфейс KV, чтобы код не зависел от типов workerd. */
export interface KVNamespaceLike {
  get(key: string, type?: 'text'): Promise<string | null>
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number; metadata?: unknown },
  ): Promise<void>
  delete(key: string): Promise<void>
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<{
    keys: { name: string; metadata?: unknown }[]
    list_complete: boolean
    cursor?: string
  }>
}

export interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>
}

export type WorkerContext = {
  waitUntil(promise: Promise<unknown>): void
}
