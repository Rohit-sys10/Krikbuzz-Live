import { addAbortListener } from 'node:events'
import { AiError, nextPacificDay } from './aiBudget.js'

const verdicts = ['allow', 'abuse', 'hate', 'threat', 'unsafe', 'uncertain']
const singleStringProperty = /^\s*\{\s*"(?:[^"\\]|\\.)*"\s*:\s*"(?:[^"\\]|\\.)*"\s*\}\s*$/
const verdictSchema = {
  type: 'object',
  properties: { verdict: { type: 'string', enum: verdicts } },
  required: ['verdict'],
  additionalProperties: false,
}
const commentarySchema = {
  type: 'object',
  properties: { lines: {
    type: 'array',
    items: {
      type: 'object',
      properties: { seq: { type: 'integer' }, text: { type: 'string' } },
      required: ['seq', 'text'],
      additionalProperties: false,
    },
  } },
  required: ['lines'],
  additionalProperties: false,
}
const geminiSafety = ['HARASSMENT', 'HATE_SPEECH', 'DANGEROUS_CONTENT', 'SEXUALLY_EXPLICIT']
  .map((category) => ({ category: `HARM_CATEGORY_${category}`, threshold: 'BLOCK_MEDIUM_AND_ABOVE' }))
const moderationCategories = [
  'harassment', 'harassment/threatening', 'hate', 'hate/threatening',
  'illicit', 'illicit/violent', 'self-harm', 'self-harm/intent', 'self-harm/instructions',
  'sexual', 'sexual/minors', 'violence', 'violence/graphic',
]

async function readJson(response, provider) {
  const reader = response.body?.getReader()
  if (!reader) throw new AiError('invalid_response', provider)
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 64 * 1024) {
        void reader.cancel().catch(() => {})
        throw new AiError('invalid_response', provider)
      }
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } catch (error) {
    if (error instanceof SyntaxError) throw new AiError('invalid_response', provider)
    throw error
  } finally {
    reader.releaseLock()
  }
}

function duration(text) {
  if (!text || !/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(text)) return 0
  const units = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }
  return Array.from(text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g))
    .reduce((total, [, count, unit]) => total + Number(count) * units[unit], 0)
}

function retryAfter(headers, time) {
  const hint = headers.get('retry-after')
  if (!hint) return 0
  const reset = /^\d+(?:\.\d+)?$/.test(hint) ? time + Number(hint) * 1000 : Date.parse(hint)
  return Number.isFinite(reset) ? reset : 0
}

function responseError(provider, response, data, time) {
  const status = response.status
  const details = Array.isArray(data?.error?.details) ? data.error.details : []
  const codes = [data?.error?.code, ...details.map((detail) => detail?.reason)]
  if (codes.includes('json_validate_failed')) return new AiError('invalid_response', provider, { status })
  if ([400, 401, 403, 404, 422].includes(status) ||
      codes.some((code) => ['API_KEY_INVALID', 'model_not_found', 'model_decommissioned'].includes(code))) {
    return new AiError('configuration', provider, { status })
  }
  if (status === 429) {
    if (codes.includes('insufficient_quota')) return new AiError('configuration', provider, { status })
    let reset = retryAfter(response.headers, time)
    if (provider === 'groq') {
      for (const type of ['requests', 'tokens']) {
        if (response.headers.get(`x-ratelimit-remaining-${type}`) === '0') {
          reset = Math.max(reset, time + duration(response.headers.get(`x-ratelimit-reset-${type}`)))
        }
      }
    }
    if (provider === 'gemini') {
      for (const detail of details) {
        reset = Math.max(reset, time + duration(detail?.retryDelay))
        if (Array.isArray(detail?.violations) && detail.violations.some(
          (item) => /per.?day|daily/i.test(item?.quotaId ?? ''),
        )) reset = Math.max(reset, nextPacificDay(time))
      }
    }
    return new AiError('rate_limit', provider, { status, retryAt: reset > time ? reset : time + 60_000, retryable: true })
  }
  if ([500, 502, 503, 504].includes(status)) {
    return new AiError('upstream', provider, { status, retryAt: retryAfter(response.headers, time), retryable: true })
  }
  return new AiError('upstream', provider, { status })
}

function requestOptions(provider, model, text, instructions, classify, outputTokens, responseSchema) {
  const schema = responseSchema ?? (classify ? verdictSchema : outputTokens ? commentarySchema : null)
  switch (provider) {
    case 'openai':
      return ['https://api.openai.com/v1/moderations', { model, input: text }]
    case 'gemini':
      return [
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          systemInstruction: { parts: [{ text: instructions }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          safetySettings: geminiSafety,
          generationConfig: {
            maxOutputTokens: outputTokens ?? (classify ? 64 : responseSchema ? 512 : 256),
            ...(schema && { responseMimeType: 'application/json', responseJsonSchema: schema }),
          },
        },
      ]
    case 'groq':
      return ['https://api.groq.com/openai/v1/chat/completions', {
        model,
        messages: [{ role: 'system', content: instructions }, { role: 'user', content: text }],
        max_completion_tokens: outputTokens ?? (classify ? 256 : 512),
        ...(schema && {
          response_format: {
            type: 'json_schema',
            json_schema: { name: classify ? 'chat_verdict' : responseSchema ? 'match_query' : 'ball_commentary', strict: true, schema },
          },
        }),
      }]
  }
}

function extractText(provider, data) {
  if (provider === 'gemini') {
    const candidate = data?.candidates?.[0]
    const parts = candidate?.content?.parts
    if (candidate?.finishReason === 'STOP' && Array.isArray(parts) &&
        parts.every((part) => typeof part?.text === 'string')) {
      return parts.filter((part) => !part.thought).map((part) => part.text).join('')
    }
  } else {
    const choice = data?.choices?.[0]
    if (choice?.finish_reason === 'stop' && !choice.message?.refusal && !choice.message?.tool_calls) {
      return choice.message?.content
    }
  }
}

function normalize(provider, data, classify) {
  if (provider === 'openai') {
    const result = data?.results?.[0]
    const categories = result?.categories
    if (Array.isArray(data?.results) && data.results.length === 1 && typeof result?.flagged === 'boolean' && categories &&
        moderationCategories.every((key) => typeof categories[key] === 'boolean') &&
        Object.values(categories).every((flag) => typeof flag === 'boolean') &&
        result.flagged === Object.values(categories).some(Boolean)) return !result.flagged
  } else {
    if (provider === 'gemini' &&
        (data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason === 'SAFETY')) {
      throw new AiError('unclassified', provider)
    }
    const text = extractText(provider, data)
    if (typeof text === 'string' && text.trim() && text.length <= (classify ? 128 : 4096)) {
      if (!classify) return text.trim()
      // JSON.parse silently keeps the last value when a classifier repeats a key.
      if (!singleStringProperty.test(text)) throw new AiError('invalid_response', provider)
      let decision
      try { decision = JSON.parse(text) } catch { /* Invalid classifications fail closed. */ }
      if (decision && Object.keys(decision).length === 1 && verdicts.includes(decision.verdict)) {
        if (decision.verdict === 'uncertain') throw new AiError('unclassified', provider)
        return decision.verdict === 'allow'
      }
    }
  }
  throw new AiError('invalid_response', provider)
}

export async function callProvider(provider, config, { text, instructions, classify, fetch, timeoutMs, now, deadline, outputTokens, responseSchema }) {
  const [url, body] = requestOptions(provider, config.model, text, instructions, classify, outputTokens, responseSchema)
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = deadline ? AbortSignal.any([deadline, timeout]) : timeout
  const auth = provider === 'gemini' ? { 'x-goog-api-key': config.key } : { Authorization: `Bearer ${config.key}` }
  const onAbort = () => deadline?.aborted
    ? new AiError('deadline', provider)
    : new AiError('timeout', provider, { retryable: true })
  if (signal.aborted) throw onAbort()

  async function send() {
    const response = await fetch(url, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal,
    })
    if (!response.ok) {
      const data = await readJson(response, provider).catch(() => undefined)
      if (signal.aborted) throw onAbort()
      throw responseError(provider, response, data, now())
    }
    return normalize(provider, await readJson(response, provider), classify)
  }

  let listener
  const aborted = new Promise((_, reject) => {
    listener = addAbortListener(signal, () => reject(onAbort()))
  })
  try {
    return await Promise.race([send(), aborted])
  } catch (error) {
    if (error instanceof AiError) throw error
    if (signal.aborted) throw onAbort()
    throw new AiError('network', provider, { retryable: true })
  } finally {
    listener[Symbol.dispose]()
  }
}
