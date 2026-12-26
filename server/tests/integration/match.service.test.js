import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'
import { createHash, randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { Ball } from '../../models/Ball.js'
import { BallArchive } from '../../models/BallArchive.js'
import { Match } from '../../models/Match.js'
import { Prediction } from '../../models/Prediction.js'
import { User } from '../../models/User.js'
import { submitPrediction } from '../../services/prediction.service.js'
import { serializeMatchWrite } from '../../services/matchWrite.js'
import {
  archiveEligibleBatch,
  decodeBallArchive,
  getBallStorageReport,
  MAX_ARCHIVE_DOCUMENT_BYTES,
  readArchivedAndLiveBallsAfterPage,
} from '../../services/ballArchive.service.js'
import {
  assertTransactionSupport,
  advanceDemoCycle,
  getMatchById,
  initializeDemoMatch,
  listBallsAfter,
  listBallsBefore,
  listMatches,
  processDelivery,
} from '../../services/match.service.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

let testDb

it('keeps a committed delivery successful if session cleanup reports an error', async () => {
  await initializeDemoMatch()
  const start = mongoose.startSession.bind(mongoose)
  vi.spyOn(mongoose, 'startSession').mockImplementationOnce(async () => {
    const session = await start()
    const end = session.endSession.bind(session)
    vi.spyOn(session, 'endSession').mockImplementationOnce(async () => {
      await end()
      throw new Error('Synthetic cleanup failure with private details')
    })
    return session
  })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect((await processDelivery('demo', { batRuns: 1 })).event.seq).toBe(1)
  expect((await processDelivery('demo', { batRuns: 0 })).event.seq).toBe(2)
  expect(warn.mock.calls.flat().join(' ')).not.toContain('private details')
})

it('bounds match write backlog and releases capacity after a network failure', async () => {
  let interrupt
  const blocked = new Promise((_, reject) => { interrupt = reject })
  const accepted = Promise.allSettled([
    serializeMatchWrite('demo', () => blocked),
    ...Array.from({ length: 255 }, () => serializeMatchWrite('demo', () => 'next')),
  ])
  await expect(serializeMatchWrite('demo', () => 'overflow'))
    .rejects.toMatchObject({ status: 503, code: 'MATCH_WRITE_BUSY' })
  interrupt(new mongoose.mongo.MongoNetworkError('synthetic outage'))
  const results = await accepted
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(255)
  await expect(serializeMatchWrite('demo', () => 'recovered')).resolves.toBe('recovered')
})

beforeAll(async () => {
  testDb = await startTestDatabase({ transactionSupport: true })
})

beforeEach(async () => {
  await clearDatabase()
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  await testDb.stop()
})

describe('transactional match service', () => {
  it('uses a replica-set test database with transaction support', async () => {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 })
    expect(hello.setName).toBeTruthy()
    expect(hello.isWritablePrimary).toBe(true)
    await expect(assertTransactionSupport()).resolves.toBeUndefined()
  })

  it('idempotently initializes demo and loads its persisted state on restart', async () => {
    const initial = await initializeDemoMatch({ maxOvers: 2 })
    const [duplicate, concurrentDuplicate] = await Promise.all([
      initializeDemoMatch({ maxOvers: 1 }),
      initializeDemoMatch({ maxOvers: 3 }),
    ])
    const committed = await processDelivery('demo', { batRuns: 4 })
    const restarted = await initializeDemoMatch({ maxOvers: 1 })

    expect(initial._id.toString()).toBe(duplicate._id.toString())
    expect(initial._id.toString()).toBe(concurrentDuplicate._id.toString())
    expect(restarted._id.toString()).toBe(initial._id.toString())
    expect(restarted.maxOvers).toBe(2)
    expect(restarted.lastSeq).toBe(committed.event.seq)
    expect(restarted.runs).toBe(4)
    expect(await Match.countDocuments({ matchId: 'demo' })).toBe(1)
    expect((await listMatches()).map((match) => match.matchId)).toEqual(['demo'])
  })

  it('rolls back the inserted ball when the Match update fails', async () => {
    await initializeDemoMatch({ maxOvers: 2 })
    vi.spyOn(Match, 'updateOne').mockRejectedValueOnce(new Error('forced Match update failure'))

    await expect(processDelivery('demo', { batRuns: 4 })).rejects.toThrow(
      'forced Match update failure',
    )
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(0)
    expect((await getMatchById('demo')).lastSeq).toBe(0)

    const next = await processDelivery('demo', { batRuns: 1 })
    expect(next.event.seq).toBe(1)
    expect((await getMatchById('demo')).lastSeq).toBe(1)
  })

  it('retries a transient transaction conflict without leaving a sequence gap', async () => {
    await initializeDemoMatch({ maxOvers: 2 })
    const updateOne = Match.updateOne.bind(Match)
    const transientError = Object.assign(new Error('transient write conflict'), { code: 112 })
    const updateSpy = vi.spyOn(Match, 'updateOne')
    updateSpy.mockRejectedValueOnce(transientError)
    updateSpy.mockImplementation((...args) => updateOne(...args))

    const result = await processDelivery('demo', { batRuns: 2 })

    expect(updateSpy).toHaveBeenCalledTimes(2)
    expect(result.event.seq).toBe(1)
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(1)
    expect((await getMatchById('demo')).lastSeq).toBe(1)
  })

  it('bounds repeated write conflicts, closes every session and releases the match queue', async () => {
    await initializeDemoMatch()
    const sessions = vi.spyOn(mongoose, 'startSession')
    const conflict = Object.assign(new Error('persistent write conflict'), { code: 112 })
    const failingUpdate = vi.spyOn(Match, 'updateOne').mockRejectedValue(conflict)
    await expect(processDelivery('demo', { batRuns: 1 })).rejects.toBe(conflict)
    expect(failingUpdate).toHaveBeenCalledTimes(8)
    for (const attempt of sessions.mock.results) {
      expect((await attempt.value).hasEnded).toBe(true)
    }
    expect(await Ball.countDocuments()).toBe(0)
    failingUpdate.mockRestore()
    expect((await processDelivery('demo', { batRuns: 1 })).event.seq).toBe(1)
  })

  it('assigns unique increasing sequences for concurrent delivery requests', async () => {
    await initializeDemoMatch({ maxOvers: 20 })
    const results = await Promise.all(
      Array.from({ length: 5 }, () => processDelivery('demo', { batRuns: 0 })),
    )
    const sequences = results.map((result) => result.event.seq).sort((a, b) => a - b)

    expect(sequences).toEqual([1, 2, 3, 4, 5])
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(5)
    expect((await getMatchById('demo')).lastSeq).toBe(5)
  })

  it('queues a delivery before opening its session while a prediction holds the match write', async () => {
    await initializeDemoMatch()
    const user = await User.create({ name: 'Fan', email: 'fan@isolated.test', passwordHash: 'test-hash' })
    const startSession = vi.spyOn(mongoose, 'startSession')
    const create = Prediction.create.bind(Prediction)
    let release
    let locked
    const hold = new Promise((resolve) => { release = resolve })
    const matchLocked = new Promise((resolve) => { locked = resolve })
    vi.spyOn(Prediction, 'create').mockImplementationOnce(async (...args) => {
      locked()
      await hold
      return create(...args)
    })
    const prediction = submitPrediction({
      matchId: 'demo', userId: user._id, innings: 1, over: 1, bucket: '0-5',
    })
    await matchLocked
    const delivery = processDelivery('demo', { batRuns: 1 })
    try {
      await new Promise((resolve) => setImmediate(resolve))
      expect(startSession).toHaveBeenCalledTimes(1)
    } finally {
      release()
      await Promise.all([prediction, delivery])
    }
    expect(startSession).toHaveBeenCalledTimes(2)
    expect((await delivery).event.seq).toBe(1)
    expect(await Prediction.countDocuments()).toBe(1)
  })

  it('retrieves every replay ball in ascending sequence order without truncation', async () => {
    await initializeDemoMatch({ maxOvers: 20 })
    const player = { id: 'player-1', name: 'Replay Batter' }
    const bowler = { id: 'player-2', name: 'Replay Bowler' }
    const balls = Array.from({ length: 125 }, (_, index) => {
      const seq = index + 1
      return {
        matchId: 'demo',
        seq,
        cycle: 1,
        innings: 1,
        over: Math.floor(index / 6) + 1,
        deliveryInOver: (index % 6) + 1,
        batRuns: 0,
        extras: 0,
        extraType: null,
        totalRuns: 0,
        isWicket: false,
        dismissalType: null,
        isLegal: true,
        batter: player,
        bowler,
        scoreAfter: { runs: 0, wickets: 0, legalBalls: seq },
      }
    })
    await Ball.insertMany(balls)

    const replay = await listBallsAfter('demo', 24)
    expect(replay).toHaveLength(101)
    expect(replay[0].seq).toBe(25)
    expect(replay[replay.length - 1].seq).toBe(125)
    expect(replay.every((ball, index) => index === 0 || replay[index - 1].seq < ball.seq)).toBe(true)
  })

  it('preserves sequence history across innings and starts the next cycle without deleting balls', async () => {
    await initializeDemoMatch({ maxOvers: 1 })
    let delivery
    for (let ball = 0; ball < 6; ball += 1) {
      delivery = await processDelivery('demo', { batRuns: 0 })
    }

    expect(delivery.transition.inningsChanged).toBe(true)
    expect(delivery.event.scoreAfter.legalBalls).toBe(6)
    expect(delivery.scoreboard.innings).toBe(2)
    expect(delivery.scoreboard.target).toBe(1)

    const completed = await processDelivery('demo', { batRuns: 1 })
    expect(completed.transition.matchCompleted).toBe(true)
    expect(completed.event.seq).toBe(7)
    expect(completed.scoreboard.result).toEqual({
      type: 'wickets',
      winnerTeam: completed.scoreboard.battingTeam,
      margin: 10,
    })

    const nextCycle = await advanceDemoCycle()
    expect(nextCycle.cycle).toBe(2)
    expect(nextCycle.lastSeq).toBe(7)
    expect(nextCycle.status).toBe('upcoming')
    expect(nextCycle.runs).toBe(0)
    expect(nextCycle.inningsHistory).toEqual([])
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(7)

    const nextDelivery = await processDelivery('demo', { batRuns: 0 })
    expect(nextDelivery.event.seq).toBe(8)
    expect(nextDelivery.event.cycle).toBe(2)
    expect((await listBallsAfter('demo', 6)).map((ball) => [ball.seq, ball.cycle])).toEqual([
      [7, 1],
      [8, 2],
    ])
  })

  it('archives old completed-cycle records transactionally and replays across archive boundaries', async () => {
    await initializeDemoMatch({ maxOvers: 1 })
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }
    await processDelivery('demo', { batRuns: 1 })
    await advanceDemoCycle()
    await Ball.collection.updateMany(
      { matchId: 'demo' },
      { $set: { createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000) } },
    )
    await Ball.collection.updateOne(
      { matchId: 'demo', seq: 4 },
      { $set: { commentaryStatus: 'processing', commentaryLeaseUntil: new Date(Date.now() + 60_000) } },
    )

    const report = await getBallStorageReport({ sampleSize: 20 })
    expect(report.gzipBenchmark).toMatchObject({
      records: 7,
      sourceJsonBytes: expect.any(Number),
      compressedBytes: expect.any(Number),
      averageCompressedBytesPerEvent: expect.any(Number),
    })

    const deleteMany = Ball.deleteMany.bind(Ball)
    let releaseArchive
    let deleted
    const holdArchive = new Promise((resolve) => { releaseArchive = resolve })
    const archiveHasWritten = new Promise((resolve) => { deleted = resolve })
    vi.spyOn(Ball, 'deleteMany').mockImplementationOnce(async (...args) => {
      const result = await deleteMany(...args)
      deleted()
      await holdArchive
      return result
    })
    const archival = archiveEligibleBatch()
    try {
      await Promise.race([archiveHasWritten, archival])
      const next = await processDelivery('demo', { batRuns: 0 })
      expect(next.event.seq).toBe(8)
      const replay = await listBallsAfter('demo', 0)
      expect(replay.map((ball) => ball.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    } finally {
      releaseArchive()
      await archival
    }
    expect(await archival).toBe(3)
    expect(await archiveEligibleBatch()).toBe(3)
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(2)
    expect(await BallArchive.countDocuments({ matchId: 'demo' })).toBe(2)
    expect((await listBallsAfter('demo', 2)).map((ball) => ball.seq)).toEqual([3, 4, 5, 6, 7, 8])

    const archive = await BallArchive.findOne({ matchId: 'demo' }).lean()
    expect((await decodeBallArchive(archive)).map((ball) => ball.seq)).toEqual([1, 2, 3])
    await expect(decodeBallArchive({ ...archive, checksum: '0'.repeat(64) })).rejects.toThrow(/checksum/)

    const older = await listBallsBefore('demo', 8, 3)
    expect(older.balls.map((ball) => ball.seq)).toEqual([5, 6, 7])
    expect(older.hasMore).toBe(true)

    expect((await getMatchById('demo')).lastSeq).toBe(8)
    expect(await archiveEligibleBatch()).toBe(0)
    expect(await archiveEligibleBatch({ now: new Date(Date.now() + 120_000) })).toBe(1)
    expect((await listBallsAfter('demo', 3))[0]).toMatchObject({
      seq: 4, commentaryStatus: 'fallback', commentarySource: 'template',
    })
  })

  it('keeps source records when archive insertion fails and succeeds on retry', async () => {
    await initializeDemoMatch({ maxOvers: 1 })
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }
    await processDelivery('demo', { batRuns: 1 })
    await advanceDemoCycle()
    await Ball.collection.updateMany(
      { matchId: 'demo' },
      { $set: { createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000) } },
    )
    vi.spyOn(Ball, 'deleteMany').mockRejectedValueOnce(new Error('forced archive delete failure'))

    await expect(archiveEligibleBatch()).rejects.toThrow('forced archive delete failure')
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(7)
    expect(await BallArchive.countDocuments({ matchId: 'demo' })).toBe(0)

    expect(await archiveEligibleBatch()).toBe(7)
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(0)
    expect(await listBallsAfter('demo', 0)).toHaveLength(7)
  })

  it('merges sparse overlapping version-one archives even when the since cursor is inside both ranges', async () => {
    await initializeDemoMatch()
    for (let seq = 1; seq <= 7; seq += 1) await processDelivery('demo', { batRuns: 0 })
    const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean()
    for (const sequences of [[1, 3, 5, 7], [2, 4]]) {
      const records = sequences.map((seq) => balls[seq - 1])
      const compressedData = gzipSync(JSON.stringify(records))
      const legacy = await BallArchive.create({
        _id: `demo:${String(sequences[0]).padStart(16, '0')}`, matchId: 'demo',
        firstSeq: sequences[0], lastSeq: sequences.at(-1),
        schemaVersion: 1, eventCount: records.length, compressedData,
        checksum: createHash('sha256').update(compressedData).digest('hex'),
      })
      expect((await decodeBallArchive(legacy)).map(({ seq }) => seq)).toEqual(sequences)
      await Ball.deleteMany({ matchId: 'demo', seq: { $in: sequences } })
    }
    expect((await listBallsAfter('demo', 3)).map(({ seq }) => seq)).toEqual([4, 5, 6, 7])
    expect((await readArchivedAndLiveBallsAfterPage('demo', 3, 2)).map(({ seq }) => seq)).toEqual([4, 5])
    expect((await listBallsBefore('demo', 8, 5)).balls.map(({ seq }) => seq)).toEqual([3, 4, 5, 6, 7])
  })

  it('makes concurrent archival passes idempotent', async () => {
    await initializeDemoMatch({ maxOvers: 1 })
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }
    await processDelivery('demo', { batRuns: 1 })
    await advanceDemoCycle()
    await Ball.collection.updateMany(
      { matchId: 'demo' },
      { $set: { createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000) } },
    )

    const results = await Promise.all([archiveEligibleBatch(), archiveEligibleBatch()])

    expect(results.reduce((total, count) => total + count, 0)).toBe(7)
    expect(await BallArchive.countDocuments({ matchId: 'demo' })).toBe(1)
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(0)
    expect(await listBallsAfter('demo', 0)).toHaveLength(7)
  })
})

it('recovers an acknowledged-in-storage rollover and prediction before the queued delivery', async () => {
  await initializeDemoMatch({ maxOvers: 1 })
  for (let delivery = 0; delivery < 12; delivery += 1) await processDelivery('demo', { batRuns: 0 })
  const user = await User.create({ name: 'Fan', email: 'rollover@isolated.test', passwordHash: 'test-only' })
  const { prototype } = mongoose.mongo.ClientSession
  const commit = prototype.commitTransaction
  const unknown = new mongoose.mongo.MongoError('simulated commit acknowledgement loss')
  unknown.addErrorLabel('UnknownTransactionCommitResult')
  const attempts = new Map()
  const commits = vi.spyOn(prototype, 'commitTransaction').mockImplementation(async function () {
    if (!attempts.has(this) && attempts.size >= 2) return commit.call(this)
    const count = (attempts.get(this) ?? 0) + 1
    attempts.set(this, count)
    if (count === 1) await commit.call(this)
    throw unknown
  })
  const writes = [
    advanceDemoCycle(),
    submitPrediction({ matchId: 'demo', userId: user._id, innings: 1, over: 1, bucket: '0-5' }),
    processDelivery('demo', { batRuns: 1 }),
  ]
  try {
    const [cycle, prediction, delivery] = await Promise.all(writes)
    expect(cycle).toMatchObject({ cycle: 2, cycleStartSeq: 13, lastSeq: 12 })
    expect(prediction.prediction).toMatchObject({ cycle: 2, over: 1 })
    expect(delivery.event).toMatchObject({ cycle: 2, seq: 13 })
    expect([...attempts.values()]).toEqual([5, 5])
    expect([...attempts.keys()].every((session) => session.hasEnded)).toBe(true)
    expect(await Prediction.countDocuments()).toBe(1)
  } finally {
    await Promise.allSettled(writes)
    commits.mockRestore()
  }
})

it('splits large legacy payloads under the BSON cap and refuses deletion if stored bytes differ', async () => {
  await initializeDemoMatch({ maxOvers: 1 })
  for (let delivery = 0; delivery < 12; delivery += 1) await processDelivery('demo', { batRuns: 0 })
  await advanceDemoCycle()
  const createdAt = new Date(Date.now() - 48 * 3600_000)
  for (let seq = 1; seq <= 12; seq += 1) {
    await Ball.collection.updateOne({ seq }, { $set: { createdAt, legacyPayload: randomBytes(70_000).toString('hex') } })
  }
  const original = await Ball.find().sort({ seq: 1 }).lean()
  const create = BallArchive.create.bind(BallArchive)
  vi.spyOn(BallArchive, 'create').mockImplementationOnce(async ([chunk], options) => {
    const result = await create([chunk], options)
    const altered = Buffer.from(chunk.compressedData)
    altered[0] ^= 1
    await BallArchive.collection.updateOne({ _id: chunk._id }, { $set: { compressedData: altered } }, options)
    return result
  })
  await expect(archiveEligibleBatch()).rejects.toThrow('Persisted archive differs')
  expect(await Ball.countDocuments()).toBe(12)
  expect(await BallArchive.countDocuments()).toBe(0)

  let archived = 0
  for (let batch = 0; batch < 12; batch += 1) {
    const count = await archiveEligibleBatch()
    if (!count) break
    archived += count
  }
  const chunks = await BallArchive.find().sort({ firstSeq: 1 }).lean()
  expect(archived).toBe(12)
  expect(chunks.length).toBeGreaterThan(2)
  expect(chunks.every((chunk) => mongoose.mongo.BSON.calculateObjectSize(chunk) <= MAX_ARCHIVE_DOCUMENT_BYTES)).toBe(true)
  expect(await Ball.countDocuments()).toBe(0)
  expect(JSON.parse(JSON.stringify(await listBallsAfter('demo', 0)))).toEqual(JSON.parse(JSON.stringify(original)))
  expect(await archiveEligibleBatch()).toBe(0)
})
