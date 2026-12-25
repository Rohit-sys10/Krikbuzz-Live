import crypto from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { Ball } from '../models/Ball.js'
import { BallArchive } from '../models/BallArchive.js'
import { Match } from '../models/Match.js'

export const MAX_ARCHIVE_EVENTS = 200
export const MAX_ARCHIVE_DOCUMENT_BYTES = 512 * 1024
const MAX_ARCHIVE_RAW_BYTES = 1024 * 1024
const MAX_ARCHIVE_ATTEMPTS = 8
const MAX_HISTORY_ARCHIVES = 20

function checksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function archiveId(matchId, sequence) {
  return `${matchId}:${String(sequence).padStart(16, '0')}`
}

function archiveBuffer(value) {
  if (Buffer.isBuffer(value)) return value
  if (value?.buffer && Buffer.isBuffer(value.buffer)) return Buffer.from(value.buffer)
  throw new TypeError('Ball archive compressedData is not a binary buffer.')
}

export function decodeBallArchive(archive) {
  const compressedData = archiveBuffer(archive.compressedData)
  if (checksum(compressedData) !== archive.checksum) {
    throw new Error(`Ball archive ${archive.matchId}:${archive.firstSeq} failed checksum verification.`)
  }
  if (archive.schemaVersion !== 1) {
    throw new Error(`Unsupported ball archive schema version: ${archive.schemaVersion}.`)
  }

  const decoded = JSON.parse(
    gunzipSync(compressedData, { maxOutputLength: MAX_ARCHIVE_RAW_BYTES }).toString('utf8'),
  )
  if (
    !Array.isArray(decoded) ||
    decoded.length !== archive.eventCount ||
    decoded[0]?.seq !== archive.firstSeq ||
    decoded[decoded.length - 1]?.seq !== archive.lastSeq
  ) {
    throw new Error(`Ball archive ${archive.matchId}:${archive.firstSeq} has invalid event bounds.`)
  }
  if (decoded.some((ball, index) =>
    ball.matchId !== archive.matchId ||
    ball.seq < archive.firstSeq ||
    ball.seq > archive.lastSeq ||
    (index > 0 && decoded[index - 1].seq >= ball.seq),
  )) {
    throw new Error(`Ball archive ${archive.matchId}:${archive.firstSeq} has invalid sequence ordering.`)
  }
  return decoded
}

function makeArchiveDocument(matchId, records) {
  const json = Buffer.from(JSON.stringify(records.map((record) => JSON.parse(JSON.stringify(record)))))
  const compressedData = gzipSync(json, { level: 9 })
  if (compressedData.length > MAX_ARCHIVE_DOCUMENT_BYTES || json.length > MAX_ARCHIVE_RAW_BYTES) {
    throw new RangeError('The compressed ball archive exceeds its bounded document size.')
  }
  const doc = {
    _id: archiveId(matchId, records[0].seq),
    matchId,
    firstSeq: records[0].seq,
    lastSeq: records[records.length - 1].seq,
    eventCount: records.length,
    compressedData,
    checksum: checksum(compressedData),
    schemaVersion: 1,
  }
  const decoded = decodeBallArchive(doc)
  if (JSON.stringify(decoded) !== json.toString('utf8')) {
    throw new Error('Ball archive verification did not preserve the source event content.')
  }
  return doc
}

function retryable(error) {
  return error?.code === 112 || error?.code === 251 ||
    error?.hasErrorLabel?.('TransientTransactionError') === true ||
    error?.code === 11000
}

export async function archiveEligibleBatch({
  now = new Date(),
  retentionHours = env.ballRetentionHours,
} = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError('now must be a valid Date.')
  }
  if (!Number.isSafeInteger(retentionHours) || retentionHours < 1 || retentionHours > 720) {
    throw new TypeError('retentionHours must be an integer from 1 through 720.')
  }
  const cutoff = new Date(now.getTime() - retentionHours * 60 * 60 * 1000)

  for (let attempt = 1; attempt <= MAX_ARCHIVE_ATTEMPTS; attempt += 1) {
    const session = await mongoose.startSession()
    try {
      session.startTransaction()
      const currentMatch = await Match.findOne({ matchId: 'demo' }).session(session).lean()
      if (!currentMatch) throw new Error('The demo match must exist before ball archival.')

      const oldest = await Ball.findOne({
        matchId: 'demo',
        cycle: { $lt: currentMatch.cycle },
        createdAt: { $lte: cutoff },
        commentaryStatus: { $nin: ['pending', 'processing'] },
      })
        .sort({ seq: 1 })
        .select({ cycle: 1, _id: 0 })
        .session(session)
        .lean()
      if (!oldest) {
        await session.commitTransaction()
        return 0
      }

      const records = await Ball.find({
        matchId: 'demo',
        cycle: oldest.cycle,
        createdAt: { $lte: cutoff },
        commentaryStatus: { $nin: ['pending', 'processing'] },
      })
        .sort({ seq: 1 })
        .limit(MAX_ARCHIVE_EVENTS)
        .session(session)
        .lean()
      if (records.length === 0) {
        await session.commitTransaction()
        return 0
      }

      const archive = makeArchiveDocument('demo', records)
      const nextCycleMatch = await Match.findOne({
        matchId: 'demo',
        cycle: { $gt: oldest.cycle },
      })
        .select({ _id: 1 })
        .session(session)
        .lean()
      if (!nextCycleMatch) {
        await session.abortTransaction()
        return 0
      }

      await BallArchive.create([archive], { session })
      const deletion = await Ball.deleteMany(
        { _id: { $in: records.map((record) => record._id) } },
        { session },
      )
      if (deletion.deletedCount !== records.length) {
        throw new Error('Archive source records changed before transactional deletion.')
      }

      await session.commitTransaction()
      return records.length
    } catch (error) {
      if (session.inTransaction()) await session.abortTransaction()
      if (!retryable(error) || attempt === MAX_ARCHIVE_ATTEMPTS) throw error
      await new Promise((resolve) => setTimeout(resolve, attempt * 15))
    } finally {
      await session.endSession()
    }
  }
  return 0
}

async function readInSnapshot(work) {
  const session = await mongoose.startSession()
  try {
    session.startTransaction({ readConcern: { level: 'snapshot' } })
    const result = await work(session)
    await session.commitTransaction()
    return result
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction()
    throw error
  } finally {
    await session.endSession()
  }
}

export async function readArchivedAndLiveBallsAfter(matchId, since) {
  return readInSnapshot(async (session) => {
    const records = new Map()
    let ballCursor = since
    while (true) {
      const page = await Ball.find({ matchId, seq: { $gt: ballCursor } })
        .sort({ seq: 1 })
        .limit(500)
        .session(session)
        .lean()
      if (page.length === 0) break
      for (const ball of page) records.set(ball.seq, ball)
      ballCursor = page[page.length - 1].seq
      if (page.length < 500) break
    }

    const overlappingArchive = await BallArchive.findOne({
      _id: { $lte: archiveId(matchId, since) },
      matchId,
      lastSeq: { $gt: since },
    })
      .sort({ _id: -1 })
      .session(session)
      .lean()
    if (overlappingArchive) {
      for (const ball of decodeBallArchive(overlappingArchive)) {
        if (ball.seq > since) records.set(ball.seq, ball)
      }
    }

    let archiveCursor = since
    while (true) {
      const query = { matchId, _id: { $gt: archiveId(matchId, archiveCursor) } }
      const archives = await BallArchive.find(query)
        .sort({ _id: 1 })
        .limit(10)
        .session(session)
        .lean()
      if (archives.length === 0) break
      for (const archive of archives) {
        for (const ball of decodeBallArchive(archive)) {
          if (ball.seq > since) records.set(ball.seq, ball)
        }
      }
      archiveCursor = archives[archives.length - 1].firstSeq
      if (archives.length < 10) break
    }
    return [...records.values()].sort((left, right) => left.seq - right.seq)
  })
}

export async function readArchivedAndLiveBallsAfterPage(
  matchId,
  since,
  limit = 500,
  maxSeq = Number.MAX_SAFE_INTEGER,
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw new TypeError('limit must be an integer from 1 through 500.')
  }
  if (!Number.isSafeInteger(maxSeq) || maxSeq < 0) {
    throw new TypeError('maxSeq must be a non-negative safe integer.')
  }

  return readInSnapshot(async (session) => {
    const records = new Map()

    const liveBalls = await Ball.find({
      matchId,
      seq: { $gt: since, $lte: maxSeq },
    })
      .sort({ seq: 1 })
      .limit(limit)
      .session(session)
      .lean()
    for (const ball of liveBalls) records.set(ball.seq, ball)

    const overlappingArchive = await BallArchive.findOne({
      _id: { $lte: archiveId(matchId, since) },
      matchId,
      lastSeq: { $gt: since },
      firstSeq: { $lte: maxSeq },
    })
      .sort({ _id: -1 })
      .session(session)
      .lean()
    if (overlappingArchive) {
      for (const ball of decodeBallArchive(overlappingArchive)) {
        if (ball.seq > since && ball.seq <= maxSeq) records.set(ball.seq, ball)
      }
    }

    const archives = await BallArchive.find({
      matchId,
      _id: {
        $gt: archiveId(matchId, since),
        $lte: archiveId(matchId, maxSeq),
      },
    })
      .sort({ _id: 1 })
      .limit(MAX_HISTORY_ARCHIVES)
      .session(session)
      .lean()
    for (const archive of archives) {
      for (const ball of decodeBallArchive(archive)) {
        if (ball.seq > since && ball.seq <= maxSeq) records.set(ball.seq, ball)
      }
    }

    return [...records.values()]
      .sort((left, right) => left.seq - right.seq)
      .slice(0, limit)
  })
}

export async function readBallsBefore(matchId, before, limit = 60) {
  return readInSnapshot(async (session) => {
    const candidates = new Map()
    const liveBalls = await Ball.find({ matchId, seq: { $lt: before } })
      .sort({ seq: -1 })
      .limit(limit + 1)
      .session(session)
      .lean()
    for (const ball of liveBalls) candidates.set(ball.seq, ball)

    const archives = await BallArchive.find({
      matchId,
      _id: { $lt: archiveId(matchId, before) },
    })
      .sort({ _id: -1 })
      .limit(MAX_HISTORY_ARCHIVES)
      .session(session)
      .lean()
    for (const archive of archives) {
      for (const ball of decodeBallArchive(archive)) {
        if (ball.seq < before) candidates.set(ball.seq, ball)
      }
    }

    const descending = [...candidates.values()].sort((left, right) => right.seq - left.seq)
    const hasMore = descending.length > limit || archives.length === MAX_HISTORY_ARCHIVES
    return {
      balls: descending.slice(0, limit).sort((left, right) => left.seq - right.seq),
      hasMore,
    }
  })
}

async function collectionStats(collectionName) {
  try {
    return await mongoose.connection.db.command({ collStats: collectionName, scale: 1 })
  } catch (error) {
    if (error?.code === 26 || error?.codeName === 'NamespaceNotFound') {
      return { count: 0, size: 0, totalIndexSize: 0, avgObjSize: 0 }
    }
    throw error
  }
}

export async function getBallStorageReport({ sampleSize = 100 } = {}) {
  if (!Number.isSafeInteger(sampleSize) || sampleSize < 1 || sampleSize > 500) {
    throw new TypeError('sampleSize must be an integer from 1 through 500.')
  }
  const database = mongoose.connection.db
  if (!database) throw new Error('MongoDB must be connected before reporting storage.')

  const [balls, archives, sample, archivedEvents, databaseStats] = await Promise.all([
    collectionStats(Ball.collection.name),
    collectionStats(BallArchive.collection.name),
    Ball.find().sort({ seq: -1 }).limit(sampleSize).lean(),
    BallArchive.aggregate([{ $group: { _id: null, events: { $sum: '$eventCount' } } }]),
    database.command({ dbStats: 1, scale: 1 }),
  ])
  const rawJson = Buffer.from(JSON.stringify(sample))
  const compressedSample = gzipSync(rawJson, { level: 9 })
  const sampleBsonBytes = sample.reduce(
    (total, ball) => total + mongoose.mongo.BSON.calculateObjectSize(ball),
    0,
  )
  const archiveEventCount = archivedEvents[0]?.events ?? 0
  return {
    ballDocuments: {
      count: balls.count,
      averageBsonBytes: balls.avgObjSize ?? 0,
      bsonDataBytes: balls.size,
      indexBytes: balls.totalIndexSize,
    },
    archiveDocuments: {
      count: archives.count,
      archivedEvents: archiveEventCount,
      bsonDataBytes: archives.size,
      indexBytes: archives.totalIndexSize,
      actualBytesPerEvent: archiveEventCount
        ? (archives.size + archives.totalIndexSize) / archiveEventCount
        : null,
    },
    database: {
      bsonDataBytes: databaseStats.dataSize,
      indexBytes: databaseStats.indexSize,
      atlasQuotaEstimateBytes: databaseStats.dataSize + databaseStats.indexSize,
    },
    gzipBenchmark: {
      records: sample.length,
      sourceBsonBytes: sampleBsonBytes,
      sourceJsonBytes: rawJson.length,
      compressedBytes: compressedSample.length,
      compressionRatioVsBson: sampleBsonBytes ? compressedSample.length / sampleBsonBytes : null,
      compressionRatioVsJson: rawJson.length ? compressedSample.length / rawJson.length : null,
      averageCompressedBytesPerEvent: sample.length ? compressedSample.length / sample.length : null,
    },
    archiveActivationRequired: !env.ballArchiveEnabled,
  }
}

export function startBallArchiveService({
  enabled = env.ballArchiveEnabled,
  intervalMs = env.ballArchiveIntervalMs,
  logger = console,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  let stopped = false
  let timer = null
  let activePass = null

  async function runPass() {
    if (activePass !== null || stopped) return
    activePass = (async () => {
      while (!stopped) {
        const archived = await archiveEligibleBatch()
        if (archived === 0) break
      }
    })()
    try {
      await activePass
    } catch (error) {
      logger.error?.(`[archive] Archival pass failed: ${error.message}`, error)
    } finally {
      activePass = null
      if (!stopped) timer = setTimeoutFn(() => {
        timer = null
        void runPass()
      }, intervalMs)
    }
  }

  if (enabled) void runPass()

  return {
    stop: async () => {
      stopped = true
      if (timer !== null) clearTimeoutFn(timer)
      timer = null
      if (activePass !== null) await activePass
    },
  }
}
