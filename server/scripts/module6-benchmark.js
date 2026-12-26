import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { Ball } from '../models/Ball.js'
import { BallArchive } from '../models/BallArchive.js'
import { ChatMessage } from '../models/ChatMessage.js'
import { Match } from '../models/Match.js'
import { User } from '../models/User.js'
import { archiveEligibleBatch, getBallStorageReport, MAX_ARCHIVE_DOCUMENT_BYTES, readBallsBefore } from '../services/ballArchive.service.js'
import { advanceDemoCycle, initializeDemoMatch, listBallsAfter, processDelivery } from '../services/match.service.js'
import { submitPrediction } from '../services/prediction.service.js'
import { generateDeliveryOutcome } from '../services/simulator.service.js'
import { startTestDatabase } from '../tests/helpers/testDb.js'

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

const db = await startTestDatabase({ transactionSupport: true })
try {
  const storage = await measureStorage()
  console.log(JSON.stringify({ storage }, null, 2))
} finally {
  await db.stop()
}
