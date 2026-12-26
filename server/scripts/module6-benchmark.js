import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import mongoose from 'mongoose'
import { createApp } from '../app.js'
import { readAiConfig } from '../config/ai.js'
import { Ball } from '../models/Ball.js'
import { BallArchive } from '../models/BallArchive.js'
import { ChatMessage } from '../models/ChatMessage.js'
import { Match } from '../models/Match.js'
import { User } from '../models/User.js'
import { createAiService } from '../services/ai.service.js'
import { archiveEligibleBatch, getBallStorageReport, MAX_ARCHIVE_DOCUMENT_BYTES, readBallsBefore } from '../services/ballArchive.service.js'
import { createCommentaryWorker } from '../services/commentaryWorker.js'
import { advanceDemoCycle, initializeDemoMatch, listBallsAfter, processDelivery } from '../services/match.service.js'
import { submitPrediction } from '../services/prediction.service.js'
import { createSimulator, generateDeliveryOutcome } from '../services/simulator.service.js'
import { broadcastMatchEvent, createWebSocketServer } from '../services/websocket.service.js'
import { startTestDatabase } from '../tests/helpers/testDb.js'

const run = promisify(execFile)
const intervalMs = 2500
let seed = 637
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

async function measureStorage() {
  const initial = await initializeDemoMatch({ maxOvers: 5 })
  const match = await Match.findOne({ matchId: 'demo' }).select('_id').lean()
  const fans = await User.insertMany(Array.from({ length: 30 }, (_, i) => ({
    name: `Synthetic Fan ${i}`, email: `fan-${i}@example.test`, passwordHash: 'benchmark-only',
  })))
  await ChatMessage.insertMany(Array.from({ length: 120 }, (_, i) => ({
    match: match._id, user: fans[i % fans.length]._id, text: `Synthetic cricket discussion ${i}`,
    moderationStatus: 'approved',
  })))

  let state = initial
  for (let cycle = 1; cycle <= 12; cycle += 1) {
    for (const fan of fans.slice(0, 10)) {
      await submitPrediction({ matchId: 'demo', userId: fan._id, innings: 1, over: 1, bucket: '6-10' })
    }
    while (state.status !== 'completed') {
      const delivery = await processDelivery('demo', generateDeliveryOutcome(state, random), { commentaryEnabled: false })
      state = delivery.state
    }
    state = await advanceDemoCycle()
  }
  const archivedThrough = state.lastSeq
  for (let i = 0; i < 24; i += 1) {
    const delivery = await processDelivery('demo', generateDeliveryOutcome(state, random), { commentaryEnabled: false })
    state = delivery.state
  }

  await Ball.collection.updateMany({ seq: { $lte: archivedThrough } },
    { $set: { createdAt: new Date(Date.now() - 48 * 3600_000) } })
  const beforeReplay = await listBallsAfter('demo', 0)
  const before = await getBallStorageReport({ sampleSize: 500 })
  let archived = 0
  for (;;) {
    const count = await archiveEligibleBatch({ retentionHours: 24 })
    if (!count) break
    archived += count
    const page = await readBallsBefore('demo', archived + 4, 8)
    assert.deepEqual(page.balls.map(({ seq }) => seq),
      Array.from({ length: 8 }, (_, index) => archived - 4 + index))
  }
  assert.equal(archived, archivedThrough)
  assert.equal(await archiveEligibleBatch({ retentionHours: 24 }), 0)
  assert.deepEqual(JSON.parse(JSON.stringify(await listBallsAfter('demo', 0))), JSON.parse(JSON.stringify(beforeReplay)))
  const after = await getBallStorageReport({ sampleSize: 24 })
  const biggestArchiveBson = Math.max(...(await BallArchive.find().lean())
    .map((chunk) => mongoose.mongo.BSON.calculateObjectSize(chunk)))
  assert.ok(biggestArchiveBson <= MAX_ARCHIVE_DOCUMENT_BYTES)
  const otherCollections = {}
  for (const name of ['users', 'matches', 'predictions', 'chatmessages']) {
    const { count, size, totalIndexSize } = await mongoose.connection.db.command({ collStats: name, scale: 1 })
    otherCollections[name] = { count, dataBytes: size, indexBytes: totalIndexSize }
  }
  return { before, after, archived, biggestArchiveBson, otherCollections }
}

async function measureRealtime() {
  const requests = []
  const completionMs = { completed: [], fallback: [] }
  const started = new Map()
  const cadence = []
  const ai = createAiService(readAiConfig({
    GEMINI_API_KEY: 'synthetic-benchmark-key', GEMINI_MODEL: 'synthetic-model',
    GEMINI_RPM: '60', GEMINI_COMMENTARY_RPM: '6', GEMINI_RPD: '100000', GEMINI_TPM: '12000',
    AI_TIMEOUT_MS: '6000',
  }), {
    async fetch(_url, options) {
      const body = JSON.parse(options.body)
      const batch = JSON.parse(body.contents[0].parts[0].text)
      requests.push(batch.length)
      if (requests.length > 1) {
        return Response.json({}, { status: 429, headers: { 'Retry-After': '600' } })
      }
      await delay(4000, undefined, { signal: options.signal })
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{
        text: JSON.stringify({ lines: batch.map(({ seq, lines }) => ({ seq, text: lines[1] })) }),
      }] } }] })
    },
  })
  const worker = createCommentaryWorker({
    ai, enabled: true, intervalMs,
    publish(matchId, event) {
      completionMs[event.commentaryStatus].push(Date.now() - started.get(event.ballSeq))
      broadcastMatchEvent(matchId, event)
    },
  })
  const simulator = createSimulator({
    enabled: true, intervalMs, startPaused: false, idlePauseEnabled: false, randomSource: random,
    async deliver(matchId, outcome) {
      const result = await processDelivery(matchId, outcome, { commentaryEnabled: true })
      assert.ok(result.event.commentary && result.event.commentarySource === 'template')
      assert.equal(result.event.commentaryStatus, 'pending')
      started.set(result.event.seq, Date.now())
      cadence.push(Date.now())
      return result
    },
  })
  const server = createServer(createApp({ ai }))
  const sockets = createWebSocketServer(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port

  try {
    worker.start()
    simulator.start()
    simulator.start()
    const { stdout } = await run(process.execPath, [fileURLToPath(new URL('./ws-load-test.js', import.meta.url))], {
      env: { ...process.env, WS_LOAD_TEST: 'true', API_TEST_URL: `http://127.0.0.1:${port}/api`,
        WS_TEST_URL: `ws://127.0.0.1:${port}/ws` },
      timeout: 50_000,
    })
    await simulator.stop()
    const atLoadCompletion = await worker.status()
    const deadline = Date.now() + 23_000
    let drained = atLoadCompletion
    while ((drained.pending || drained.processing) && Date.now() < deadline) {
      await delay(500)
      drained = await worker.status()
    }

    assert.equal(sockets.getConnectionCount(), 0)
    assert.ok(requests.length >= 2, 'The slow provider and subsequent 429 must both run during load.')
    assert.equal(drained.completed + drained.fallbacks, started.size)
    assert.equal(drained.pending + drained.processing, 0)
    assert.equal(requests.length, drained.providerRequests)
    assert.equal(drained.completed, requests[0])
    assert.equal(await Ball.countDocuments({ seq: { $gte: Math.min(...started.keys()) }, commentarySource: 'ai' }), drained.completed)
    const ranges = Object.fromEntries(Object.entries(completionMs).map(([status, times]) =>
      [status, { min: Math.min(...times), max: Math.max(...times) }]))
    const gaps = cadence.slice(1).map((time, i) => time - cadence[i])
    return {
      ...JSON.parse(stdout), measuredDeliveries: started.size,
      maxInterDeliveryMs: Math.max(...gaps),
      requests, effectiveBatchSize: requests.reduce((sum, value) => sum + value, 0) / requests.length,
      completionLatencyMs: ranges, atLoadCompletion, afterDrain: drained,
      remainingSockets: sockets.getConnectionCount(),
    }
  } finally {
    await simulator.stop()
    await worker.stop()
    await sockets.close()
    await new Promise((resolve) => server.close(resolve))
  }
}

const db = await startTestDatabase({ transactionSupport: true })
try {
  const storage = await measureStorage()
  console.log(JSON.stringify({ storage }, null, 2))
  const realtime = await measureRealtime()
  console.log(JSON.stringify({ realtime }, null, 2))
} finally {
  await db.stop()
}
