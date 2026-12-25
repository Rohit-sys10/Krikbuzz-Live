import { expect, it, vi } from 'vitest'
import { readAiConfig } from '../../config/ai.js'
import { createAiService } from '../../services/ai.service.js'

const settings = {
  OPENAI_MODERATION_API_KEY: 'synthetic-openai-key',
  OPENAI_MODERATION_MODEL: 'omni-moderation-latest',
  OPENAI_MODERATION_RPM: '20',
  OPENAI_MODERATION_RPD: '50',
}
const groqSettings = {
  GROQ_API_KEY: 'synthetic-groq-key',
  GROQ_MODEL: 'openai/gpt-oss-20b',
  GROQ_RPM: '10',
  GROQ_RPD: '20',
}
const geminiSettings = {
  GEMINI_API_KEY: 'synthetic-gemini-key',
  GEMINI_MODEL: 'gemini-3.5-flash-lite',
  GEMINI_RPM: '10',
  GEMINI_RPD: '20',
}

function classification(category) {
  const categories = Object.fromEntries([
    'harassment', 'harassment/threatening', 'hate', 'hate/threatening',
    'illicit', 'illicit/violent', 'self-harm', 'self-harm/intent', 'self-harm/instructions',
    'sexual', 'sexual/minors', 'violence', 'violence/graphic',
  ].map((key) => [key, key === category]))
  return Response.json({ results: [{ flagged: Boolean(category), categories }] })
}

function groqReply(content) {
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
}

function geminiReply(text) {
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] })
}

function setup({ overrides = {}, fetch = vi.fn(), start = 0 } = {}) {
  let now = start
  const wait = vi.fn(async (ms) => { now += ms })
  const onConfigurationError = vi.fn()
  const onProviderFailure = vi.fn()
  const service = createAiService(readAiConfig({ ...settings, ...overrides }), {
    fetch, now: () => now, wait, onConfigurationError, onProviderFailure,
  })
  return { service, fetch, wait, onConfigurationError, onProviderFailure, advance: (ms) => { now += ms } }
}

it('tries Groq when Gemini adds an unsupported QA claim and uses deterministic text if both are unavailable', async () => {
  const { service, fetch } = setup({ overrides: { ...geminiSettings, ...groqSettings } })
  const allowed = 'The score is 5 runs for 1 wicket.'
  fetch.mockResolvedValueOnce(geminiReply('The score is 50 runs for 10 wickets.'))
    .mockResolvedValueOnce(groqReply(allowed))
    .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'Retry-After': '30' } }))
    .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'Retry-After': '30' } }))
  const query = {
    purpose: 'qa', facts: JSON.stringify([allowed]), question: 'score',
    answerChoices: [allowed], fallbackText: allowed,
  }
  await expect(service.generate(query)).resolves.toMatchObject({ provider: 'groq', text: allowed })
  await expect(service.generate(query)).resolves.toEqual({ source: 'template', text: allowed })
  expect(fetch.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([
    'generativelanguage.googleapis.com', 'api.groq.com',
    'generativelanguage.googleapis.com', 'api.groq.com',
  ])
})

it('sends an allowlisted moderation payload and never falls back on confirmed abuse', async () => {
  const { service, fetch } = setup({ overrides: { ...groqSettings, AI_MODERATION_FALLBACK: 'groq' } })
  fetch.mockResolvedValueOnce(classification()).mockResolvedValueOnce(classification('hate/threatening'))
  await expect(service.moderateChat('  Great bowling!  ')).resolves.toBe(true)
  await expect(service.moderateChat('synthetic abuse fixture')).resolves.toBe(false)
  expect(fetch).toHaveBeenCalledTimes(2)
  const [url, options] = fetch.mock.calls[0]
  expect(url).toBe('https://api.openai.com/v1/moderations')
  expect(JSON.parse(options.body)).toEqual({ model: 'omni-moderation-latest', input: 'Great bowling!' })
  expect(options.redirect).toBe('error')
  for (const input of ['x'.repeat(281), 'mail user@example.test', 'password=hello', 'synthetic-openai-key']) {
    await expect(service.moderateChat(input)).rejects.toMatchObject({ code: 'invalid_input' })
  }
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('honors Retry-After and uses only the configured strict fallback during cooldown', async () => {
  const { service, fetch, advance, wait } = setup({ overrides: { ...groqSettings, AI_MODERATION_FALLBACK: 'groq' } })
  fetch.mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'Retry-After': '12' } }))
    .mockResolvedValueOnce(groqReply('{"verdict":"allow"}'))
    .mockResolvedValueOnce(groqReply('{"verdict":"threat"}'))
    .mockResolvedValueOnce(classification())
  await expect(service.moderateChat('Well played')).resolves.toBe(true)
  const fallback = JSON.parse(fetch.mock.calls[1][1].body)
  expect(fallback.response_format.json_schema.strict).toBe(true)
  expect(fallback.messages[1]).toEqual({ role: 'user', content: 'Well played' })
  advance(11_999)
  await expect(service.moderateChat('Second message')).resolves.toBe(false)
  advance(1)
  await expect(service.moderateChat('After cooldown')).resolves.toBe(true)
  expect(fetch.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([
    'api.openai.com', 'api.groq.com', 'api.groq.com', 'api.openai.com',
  ])
  expect(wait).not.toHaveBeenCalled()
})

it('fails closed for malformed primary flags and uncertain or malformed fallback output', async () => {
  const { service, fetch, advance } = setup({ overrides: { ...groqSettings, AI_MODERATION_FALLBACK: 'groq' } })
  fetch.mockImplementation(async (url) => url.includes('api.openai.com')
    ? Response.json({ results: [{ flagged: false, categories: {} }] })
    : groqReply('{"verdict":"allow","extra":"unexpected"}'))
  await expect(service.moderateChat('Good game')).rejects.toMatchObject({ code: 'invalid_response', provider: 'groq' })
  advance(250)
  fetch.mockResolvedValueOnce(Response.json({ results: [null] }))
    .mockResolvedValueOnce(groqReply('{"verdict":"uncertain"}'))
  await expect(service.moderateChat('Nice catch')).rejects.toMatchObject({ code: 'unclassified', provider: 'groq' })
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('fails closed on a conflicting verdict from the fallback classifier', async () => {
  const { service, fetch } = setup({ overrides: { ...groqSettings, AI_MODERATION_FALLBACK: 'groq' } })
  fetch.mockResolvedValueOnce(Response.json({}, { status: 429 }))
    .mockResolvedValueOnce(groqReply('{"verdict":"abuse","verdict":"allow"}'))
  await expect(service.moderateChat('Synthetic message')).rejects.toMatchObject({
    code: 'invalid_response', provider: 'groq',
  })
})

it('applies Gemini safety settings and fails closed on provider safety blocks', async () => {
  const { service, fetch } = setup({
    overrides: { ...geminiSettings, AI_MODERATION_FALLBACK: 'gemini' },
  })
  fetch.mockResolvedValueOnce(Response.json({}, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ promptFeedback: { blockReason: 'SAFETY' } }))
    .mockResolvedValueOnce(geminiReply('{"verdict":"allow"}'))
  await expect(service.moderateChat('Synthetic blocked input')).rejects.toMatchObject({ code: 'unclassified' })
  await expect(service.moderateChat('Good innings')).resolves.toBe(true)
  const payload = JSON.parse(fetch.mock.calls[1][1].body)
  expect(payload.safetySettings).toContainEqual({
    category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE',
  })
  expect(payload.generationConfig.responseJsonSchema.additionalProperties).toBe(false)
  expect(payload.contents[0]).toEqual({ role: 'user', parts: [{ text: 'Synthetic blocked input' }] })
  expect(fetch.mock.calls[1][0]).not.toContain(geminiSettings.GEMINI_API_KEY)
})

it('honors the Groq daily request reset when it is longer than Retry-After', async () => {
  const { service, fetch, advance } = setup({
    overrides: { ...groqSettings, OPENAI_MODERATION_API_KEY: '', AI_MODERATION_FALLBACK: 'groq' },
  })
  fetch.mockResolvedValueOnce(Response.json({}, {
    status: 429,
    headers: {
      'retry-after': '1',
      'x-ratelimit-remaining-requests': '0',
      'x-ratelimit-reset-requests': '1m20s',
    },
  })).mockResolvedValueOnce(groqReply('{"verdict":"allow"}'))
  await expect(service.moderateChat('Good runs')).rejects.toMatchObject({ code: 'rate_limit', retryAt: 80_000 })
  advance(79_999)
  await expect(service.moderateChat('Good runs')).rejects.toMatchObject({ code: 'cooldown' })
  advance(1)
  await expect(service.moderateChat('Good runs')).resolves.toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('bounds concurrency, reserves a quota slot before awaiting fetch, and resets rolling RPM', async () => {
  const { service, fetch, advance } = setup({ overrides: { OPENAI_MODERATION_RPM: '1', OPENAI_MODERATION_CONCURRENCY: '1' } })
  let finish
  fetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    .mockResolvedValueOnce(classification())
  const first = service.moderateChat('Good ball')
  await expect(service.moderateChat('Another ball')).rejects.toMatchObject({ code: 'busy' })
  finish(classification())
  await first
  advance(59_999)
  await expect(service.moderateChat('A boundary')).rejects.toMatchObject({ code: 'quota' })
  advance(1)
  await expect(service.moderateChat('A boundary')).resolves.toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('shares Gemini project quota across purposes and resets daily counters at midnight Pacific', async () => {
  const { service, fetch, advance } = setup({
    start: Date.parse('2026-07-01T06:59:59.999Z'),
    overrides: { ...geminiSettings, GEMINI_RPD: '1' },
  })
  fetch.mockResolvedValueOnce(geminiReply('Four runs')).mockResolvedValueOnce(geminiReply('Yes'))
  await expect(service.generate({ purpose: 'commentary', facts: 'Four off the first ball' })).resolves.toMatchObject({ source: 'ai', provider: 'gemini' })
  const qa = { purpose: 'qa', facts: 'Four runs', question: 'Was it a four?', fallbackText: 'Four runs.' }
  await expect(service.generate(qa)).resolves.toEqual({ source: 'template', text: 'Four runs.' })
  advance(1)
  await expect(service.generate(qa)).resolves.toMatchObject({ source: 'ai', provider: 'gemini' })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('reserves separate purpose ceilings and falls back to Groq for generation', async () => {
  const { service, fetch } = setup({ overrides: { ...geminiSettings, ...groqSettings, GEMINI_COMMENTARY_RPM: '1' } })
  fetch.mockResolvedValueOnce(geminiReply('First')).mockResolvedValueOnce(groqReply('Second'))
    .mockResolvedValueOnce(geminiReply('Third'))
  const commentary = { purpose: 'commentary', facts: 'One wicket fell' }
  await expect(service.generate(commentary)).resolves.toMatchObject({ provider: 'gemini' })
  await expect(service.generate(commentary)).resolves.toMatchObject({ provider: 'groq' })
  await expect(service.generate({ purpose: 'qa', facts: commentary.facts, question: 'How many?' }))
    .resolves.toMatchObject({ provider: 'gemini' })
})

it('opens a temporary circuit after bounded retries for timeouts and network failures', async () => {
  const { service, fetch, advance, wait } = setup({ overrides: { AI_TIMEOUT_MS: '10' } })
  fetch.mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })).mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(classification())
  await expect(service.moderateChat('First ball')).rejects.toMatchObject({ code: 'network' })
  expect(wait).toHaveBeenCalledExactlyOnceWith(250, expect.any(AbortSignal))
  await expect(service.moderateChat('Second ball')).rejects.toMatchObject({ code: 'cooldown' })
  advance(500)
  await expect(service.moderateChat('Third ball')).rejects.toMatchObject({ code: 'upstream' })
  advance(59_999)
  await expect(service.moderateChat('Fourth ball')).rejects.toMatchObject({ code: 'cooldown' })
  advance(1)
  await expect(service.moderateChat('Fifth ball')).resolves.toBe(true)
  expect(fetch).toHaveBeenCalledTimes(4)
})

it.each([401, 404])('stops dispatching after a configuration rejection (%s) even without an optional provider', async (status) => {
  const { service, fetch, onConfigurationError, onProviderFailure } = setup({ overrides: { AI_MODERATION_FALLBACK: 'groq' } })
  fetch.mockResolvedValueOnce(Response.json({ error: { message: 'provider diagnostic' } }, { status }))
  for (let i = 0; i < 2; i += 1) {
    await expect(service.moderateChat('Good catch')).rejects.toMatchObject({
      code: 'configuration', message: 'AI provider openai: configuration',
    })
  }
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(onConfigurationError).toHaveBeenCalledExactlyOnceWith({ provider: 'openai', code: 'configuration' })
  expect(onProviderFailure).toHaveBeenCalledExactlyOnceWith({
    provider: 'openai', purpose: 'moderation', code: 'configuration', status,
  })
})

it('retries an eligible 503 once and falls back after upstream quota exhaustion', async () => {
  const { service, fetch, wait, onConfigurationError } = setup({
    overrides: { ...groqSettings, AI_MODERATION_FALLBACK: 'groq' },
  })
  fetch.mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 }))
    .mockResolvedValueOnce(groqReply('{"verdict":"allow"}'))
    .mockResolvedValueOnce(groqReply('{"verdict":"abuse"}'))
  await expect(service.moderateChat('Great fielding')).resolves.toBe(true)
  await expect(service.moderateChat('Synthetic abuse fixture')).resolves.toBe(false)
  expect(wait).toHaveBeenCalledExactlyOnceWith(250, expect.any(AbortSignal))
  expect(onConfigurationError).toHaveBeenCalledExactlyOnceWith({ provider: 'openai', code: 'configuration' })
  expect(fetch.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([
    'api.openai.com', 'api.openai.com', 'api.groq.com', 'api.groq.com',
  ])
})

it('cancels slow moderation at the shared deadline, releases capacity and skips fallback', async () => {
  const deadline = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const mockTimeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 12_000 ? deadline.signal : timeout(ms))
  const { service, fetch, onProviderFailure } = setup({
    overrides: { ...groqSettings, AI_MODERATION_FALLBACK: 'groq', OPENAI_MODERATION_CONCURRENCY: '1' },
  })
  try {
    fetch.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValueOnce(classification())
    const pending = service.moderateChat('Good delivery')
    const requestSignal = fetch.mock.calls[0][1].signal
    deadline.abort()
    await expect(pending).rejects.toMatchObject({ code: 'deadline' })
    expect(requestSignal.aborted).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(onProviderFailure).toHaveBeenCalledExactlyOnceWith({
      provider: 'openai', purpose: 'moderation', code: 'deadline', status: undefined,
    })
    mockTimeout.mockRestore()
    await expect(service.moderateChat('Good catch')).resolves.toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  } finally {
    mockTimeout.mockRestore()
  }
})
