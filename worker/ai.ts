/**
 * AI-слой. Приоритет:
 *   1. Workers AI (включён в тариф, задержка низкая, данные не уходят наружу)
 *   2. OpenRouter / любой OpenAI-совместимый, если задан OPENROUTER_API_KEY
 *   3. текст-заглушка (интерфейс не должен ломаться)
 */

import type { Env } from './env'

export async function askAI(
  env: Env,
  prompt: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<{ text: string; model: string; ok: boolean }> {
  const maxTokens = opts.maxTokens ?? 1200
  const temperature = opts.temperature ?? 0.5

  if (env.AI) {
    const model = env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
    try {
      const res = (await env.AI.run(model, {
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature,
      })) as { response?: string } | string
      const text = typeof res === 'string' ? res : res?.response || ''
      if (text.trim()) return { text: text.trim(), model, ok: true }
    } catch (e) {
      console.warn('Workers AI failed:', String(e))
    }
  }

  if (env.OPENROUTER_API_KEY) {
    try {
      const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          'HTTP-Referer': 'https://portrait.workers.dev',
          'X-Title': 'Atlas Quarter Portrait',
        },
        body: JSON.stringify({
          model: env.AI_FALLBACK_MODEL || 'meta-llama/llama-3.3-70b-instruct',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
          temperature,
        }),
        signal: AbortSignal.timeout(45000),
      })
      if (r.ok) {
        const d = (await r.json()) as any
        const text = d?.choices?.[0]?.message?.content
        if (text) return { text: String(text).trim(), model: d.model || 'openrouter', ok: true }
      }
    } catch (e) {
      console.warn('OpenRouter failed:', String(e))
    }
  }

  return { text: '', model: 'none', ok: false }
}

export const AI_SYSTEM_RULES =
  'ПРАВИЛА: отвечай ТОЛЬКО про городскую среду, районы, бизнес, урбанистику. ' +
  'На русском, живо и конкретно, без воды. Если данных мало — честно скажи об этом. ' +
  'Не выдумывай названия заведений: используй только переданные.'
