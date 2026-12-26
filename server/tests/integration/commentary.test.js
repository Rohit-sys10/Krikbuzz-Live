import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { readAiConfig } from '../../config/ai.js'
import { Ball } from '../../models/Ball.js'
import { Match } from '../../models/Match.js'
import { createAiService } from '../../services/ai.service.js'
import { createProviderGate, nextPacificDay } from '../../services/aiBudget.js'
import { createCommentaryWorker } from '../../services/commentaryWorker.js'
import { advanceDemoCycle, initializeDemoMatch, listBallsAfter, processDelivery } from '../../services/match.service.js'
import { archiveEligibleBatch } from '../../services/ballArchive.service.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

let db
const pendingBall = () => processDelivery('demo', { batRuns: 1 }, { commentaryEnabled: true })

beforeAll(async () => { db = await startTestDatabase({ transactionSupport: true }) })
beforeEach(async () => {
  await clearDatabase()
  await initializeDemoMatch()
})
afterEach(() => vi.restoreAllMocks())
afterAll(async () => { await db?.stop() })

function setup(fetch, overrides = {}) {
  let time = Date.now() + 22_000
  const now = () => time
  const config = readAiConfig({
    GEMINI_API_KEY: 'synthetic-key', GEMINI_MODEL: 'gemini-3.5-flash-lite',
    GEMINI_RPM: '60', GEMINI_RPD: '40000', GEMINI_TPM: '20000',
    ...overrides,
  })
  const ai = createAiService(config, { fetch, now })
  const publish = vi.fn()
  const worker = createCommentaryWorker({
    ai, enabled: true, intervalMs: 2500, now, publish, logger: { warn: vi.fn() },
  })
  return { ai, worker, publish, now, advance: (ms) => { time += ms } }
}

function geminiLines(lines) {
  return Response.json({ candidates: [{ finishReason: 'STOP', content: {
    parts: [{ text: JSON.stringify({ lines }) }],
  } }] })
}

it('applies grounded partial results and coalesces overlapping scans', async () => {
  await Promise.all([pendingBall(), pendingBall(), pendingBall(), pendingBall()])
  const fetch = vi.fn(async (_url, options) => {
    const body = JSON.parse(options.body)
    expect(body.generationConfig.responseJsonSchema.properties.lines.type).toBe('array')
    const batch = JSON.parse(body.contents[0].parts[0].text)
    expect(batch.every((item) => Object.keys(item).sort().join() === 'lines,seq')).toBe(true)
    return geminiLines([
      { seq: 1, text: '1 run to the batter.' },
      { seq: 2, text: 'Six over cover.' },
      { seq: 3, text: '1 run to the batter.' },
      { seq: 3, text: '1 run off the bat.' },
    ])
  })
  const { worker, publish } = setup(fetch)
  await Promise.all([worker.runOnce(), worker.runOnce()])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect((await listBallsAfter('demo')).map(({ commentaryStatus }) => commentaryStatus))
    .toEqual(['completed', 'fallback', 'fallback', 'fallback'])
  expect(await worker.status()).toMatchObject({ pending: 0, processing: 0, completed: 1, fallbacks: 3 })
  expect(publish).toHaveBeenCalledTimes(4)
  expect(publish.mock.calls[0][1]).toMatchObject({ type: 'commentary', ballSeq: 1, commentarySource: 'ai' })
  expect(publish.mock.calls[0][1]).not.toHaveProperty('seq')
})

it('keeps committed template text during a timeout and advances independent match writes', async () => {
  const first = await pendingBall()
  let started
  const dispatched = new Promise((resolve) => { started = resolve })
  const fetch = vi.fn((_url, options) => new Promise(() => started(options.signal)))
  const { worker } = setup(fetch, { AI_TIMEOUT_MS: '100' })
  const work = worker.runOnce()
  const signal = await dispatched
  const next = await pendingBall()
  expect(first.event).toMatchObject({ commentaryStatus: 'pending', commentary: '1 run off the bat.' })
  expect(next.event.seq).toBe(2)
  await work
  expect(signal.aborted).toBe(true)
  expect(await Ball.findOne({ seq: 1 }).lean()).toMatchObject({
    commentaryStatus: 'fallback', commentarySource: 'template',
  })
})

it('finalizes jobs as template fallback when the provider has no verified TPM budget', async () => {
  await pendingBall()
  const fetch = vi.fn()
  const { worker } = setup(fetch, { GEMINI_TPM: '' })
  await worker.runOnce()
  expect(fetch).not.toHaveBeenCalled()
  expect(await worker.status()).toMatchObject({
    pending: 0, processing: 0, providerRequests: 0, completed: 0, fallbacks: 1, coverage: 0,
  })
})

it('honors 429 cooldown, tries configured Groq and uses Gemini again after its daily reset', async () => {
  const reset = Date.parse('2026-07-01T07:00:00Z')
  let now = reset - 1000
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'Retry-After': '1' } }))
    .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'stop',
      message: { content: JSON.stringify({ lines: [{ seq: 1, text: 'Dot ball.' }] }) } }] }))
    .mockResolvedValueOnce(geminiLines([{ seq: 1, text: 'Dot ball.' }]))
  const ai = createAiService(readAiConfig({
    GEMINI_API_KEY: 'synthetic-gemini', GEMINI_MODEL: 'gemini-3.5-flash-lite',
    GEMINI_RPM: '60', GEMINI_RPD: '4', GEMINI_COMMENTARY_RPD: '1', GEMINI_TPM: '8000',
    GROQ_API_KEY: 'synthetic-groq', GROQ_MODEL: 'openai/gpt-oss-20b',
    GROQ_RPM: '20', GROQ_RPD: '100', GROQ_TPM: '8000',
  }), { fetch, now: () => now })
  const batch = [{ seq: 1, lines: ['Dot ball.'] }]
  expect(await ai.generateBallCommentary(batch, { intervalMs: 2500 })).toEqual(new Map([[1, 'Dot ball.']]))
  expect(JSON.parse(fetch.mock.calls[1][1].body).response_format.json_schema.strict).toBe(true)
  expect(await ai.generateBallCommentary(batch, { intervalMs: 2500 })).toEqual(new Map())
  now = reset + 61_000
  expect(await ai.generateBallCommentary(batch, { intervalMs: 2500 })).toEqual(new Map([[1, 'Dot ball.']]))
  expect(fetch.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([
    'generativelanguage.googleapis.com', 'api.groq.com', 'generativelanguage.googleapis.com',
  ])
})

it('reserves request and token headroom for QA across commentary and fallback moderation', async () => {
  const caps = { rpm: 4, rpd: 8 }
  let time = 1
  const gate = createProviderGate('gemini', {
    ...caps, tpm: 4000, concurrency: 1, budgets: { commentary: caps, moderation: caps, qa: caps },
  }, { now: () => time, commentaryQaReserve: 0.25 })
  const send = vi.fn(async () => true)
  await gate('commentary', send, undefined, { ballBatch: true, cost: 1000 })
  await gate('moderation', send, undefined, { cost: 1000 })
  await gate('commentary', send, undefined, { ballBatch: true, cost: 1000 })
  await expect(gate('moderation', send, undefined, { cost: 1 })).rejects.toMatchObject({ code: 'quota' })
  await expect(gate('qa', send, undefined, { cost: 1000 })).resolves.toBe(true)
  await expect(gate('qa', send, undefined, { cost: 1 })).rejects.toMatchObject({ code: 'quota' })
  time += 60_000
  await expect(gate('commentary', send, undefined, { ballBatch: true, cost: 3000 })).resolves.toBe(true)
  expect(send).toHaveBeenCalledTimes(5)
})

it('recovers expired claims and preserves jobs already finalized by a different claim', async () => {
  await pendingBall()
  await pendingBall()
  const fetch = vi.fn(async () => {
    await Ball.updateOne({ seq: 2 }, { $set: {
      commentaryClaim: 'new-owner', commentaryStatus: 'completed', commentarySource: 'ai',
      commentary: '1 run to the batter.',
    } })
    return geminiLines([{ seq: 1, text: '1 run to the batter.' }, { seq: 2, text: '1 run off the bat.' }])
  })
  const { ai, now, publish } = setup(fetch)
  await Ball.updateOne({ seq: 1 }, { $set: {
    commentaryStatus: 'processing', commentaryAttempts: 1,
    commentaryClaim: 'interrupted', commentaryLeaseUntil: new Date(now() - 1),
  } })
  const restarted = createCommentaryWorker({ ai, enabled: true, intervalMs: 2500, now, publish })
  await restarted.runOnce()
  expect(await Ball.findOne({ seq: 1 }).lean()).toMatchObject({ commentaryAttempts: 2, commentaryStatus: 'completed' })
  expect(await Ball.findOne({ seq: 2 }).lean()).toMatchObject({
    commentaryClaim: 'new-owner', commentary: '1 run to the batter.',
  })
  expect(publish.mock.calls.map(([, event]) => event.ballSeq)).toEqual([1])
})

it('publishes only the successful portion of a bulk write and recovers the remainder', async () => {
  await pendingBall()
  await pendingBall()
  const fetch = vi.fn(async () => geminiLines([
    { seq: 1, text: '1 run to the batter.' }, { seq: 2, text: '1 run to the batter.' },
  ]))
  const { worker, publish, advance } = setup(fetch)
  const bulkWrite = Ball.bulkWrite.bind(Ball)
  vi.spyOn(Ball, 'bulkWrite').mockImplementationOnce(async (operations) => {
    await bulkWrite(operations.slice(0, 1))
    throw new Error('partial bulk failure')
  })
  await worker.runOnce()
  expect(await worker.status()).toMatchObject({ completed: 1, processing: 1, persistenceFailures: 1 })
  expect(publish.mock.calls.map(([, event]) => event.ballSeq)).toEqual([1])
  advance(40_000)
  await worker.runOnce()
  expect(await worker.status()).toMatchObject({ completed: 1, processing: 0, fallbacks: 1 })
  expect(publish.mock.calls.map(([, event]) => event.ballSeq)).toEqual([1, 2])
})

it('leaves a leased ball hot and later archives its confirmed AI wording', async () => {
  await Match.updateOne({ matchId: 'demo' }, { $set: { maxOvers: 1 } })
  await pendingBall()
  for (let ball = 0; ball < 11; ball += 1) await processDelivery('demo', { batRuns: 0 })
  await advanceDemoCycle()
  // The archive uses a short lease check independently from its configured age cutoff.
  const ageCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000)
  await Ball.collection.updateMany({ seq: { $gt: 1 } }, { $set: { createdAt: ageCutoff } })
  let release
  let dispatched
  const active = new Promise((resolve) => { dispatched = resolve })
  const fetch = vi.fn(() => new Promise((resolve) => { release = resolve; dispatched() }))
  const { worker, now } = setup(fetch)
  const processing = worker.runOnce()
  try {
    await active
    // Use an archival retention cutoff that includes the claimed ball without expiring the lease:
    // age the claim's source through the collection without changing its lease or finalization fields.
    await Ball.collection.updateOne({ seq: 1 }, { $set: { createdAt: ageCutoff } })
    expect(await archiveEligibleBatch({ now: new Date(now()) })).toBe(11)
    expect(await Ball.findOne({ seq: 1 }).lean()).toMatchObject({ commentaryStatus: 'processing' })
  } finally {
    release?.(geminiLines([{ seq: 1, text: '1 run to the batter.' }]))
    await processing
  }
  expect(await archiveEligibleBatch({ now: new Date(now()) })).toBe(1)
  expect((await listBallsAfter('demo', 0))[0]).toMatchObject({
    commentary: '1 run to the batter.', commentaryStatus: 'completed', commentarySource: 'ai',
  })
})

it('reserves request headroom even without provider TPM and enforces the rolling Groq day', async () => {
  const caps = { rpm: 4, rpd: 4 }
  let time = 1
  const gate = createProviderGate('groq', {
    ...caps, concurrency: 1, budgets: { commentary: caps, moderation: caps, qa: caps },
  }, { now: () => time, commentaryQaReserve: 0.25 })
  const send = vi.fn(async () => true)
  for (let i = 0; i < 3; i += 1) await gate('moderation', send)
  await expect(gate('moderation', send)).rejects.toMatchObject({ code: 'quota' })
  await expect(gate('qa', send)).resolves.toBe(true)
  time += 60_000
  await expect(gate('qa', send)).rejects.toMatchObject({ code: 'quota' })
  time = 86_400_001
  await expect(gate('moderation', send)).resolves.toBe(true)
  expect(send).toHaveBeenCalledTimes(5)
})

it('calculates actual Pacific midnight across both daylight-saving changes', () => {
  expect(nextPacificDay(Date.parse('2026-03-08T08:00:00Z'))).toBe(Date.parse('2026-03-09T07:00:00Z'))
  expect(nextPacificDay(Date.parse('2026-11-01T07:00:00Z'))).toBe(Date.parse('2026-11-02T08:00:00Z'))
})

it('decreases effective batch size under token pressure and falls back on malformed JSON', async () => {
  for (let index = 0; index < 10; index += 1) await pendingBall()
  const fetch = vi.fn(async () => Response.json({ candidates: [{ finishReason: 'STOP', content: {
    parts: [{ text: '{"lines":' }],
  } }] }))
  const { ai, worker } = setup(fetch, {
    GEMINI_TPM: '2300', GEMINI_COMMENTARY_RPM: '1', GEMINI_COMMENTARY_RPD: '6',
  })
  expect(ai.commentaryTarget(2500)).toBe(2)
  await worker.runOnce()
  const body = JSON.parse(fetch.mock.calls[0][1].body)
  expect(JSON.parse(body.contents[0].parts[0].text)).toHaveLength(2)
  expect(await worker.status()).toMatchObject({
    pending: 2, processing: 0, completed: 0, fallbacks: 8, providerRequests: 1,
  })
  expect(await Ball.countDocuments({ commentarySource: 'template' })).toBe(10)
})
