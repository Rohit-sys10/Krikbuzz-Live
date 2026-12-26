import { errorDiagnostic } from '../utils/errorDiagnostic.js'
import crypto from 'node:crypto'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { Ball } from '../models/Ball.js'
import { BallArchive } from '../models/BallArchive.js'
import { Match } from '../models/Match.js'
import { commentaryChoices } from './commentaryFacts.js'
import { runMatchTransaction } from './matchWrite.js'
import { HttpError } from '../utils/HttpError.js'

export const MAX_ARCHIVE_EVENTS = 200
export const MAX_ARCHIVE_DOCUMENT_BYTES = 512 * 1024
const MAX_ARCHIVE_RAW_BYTES = 1024 * 1024
const compress = promisify(gzip)
const decompress = promisify(gunzip)
const codecWaiters = []
let codecActive = 0

async function runCodec(operation) {
  if (codecActive >= 2) {
    if (codecWaiters.length >= 128) {
      throw new HttpError(503, 'ARCHIVE_BUSY', 'Archive decoding is busy. Try again shortly.')
    }
    await new Promise((resolve) => codecWaiters.push(resolve))
  } else {
    codecActive += 1
  }
  try {
    return await operation()
  } finally {
    const next = codecWaiters.shift()
    if (next) next()
    else codecActive -= 1
  }
}

function checksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function archiveId(matchId, sequence) {
  return `${matchId}:${String(sequence).padStart(16, '0')}`
}

function archiveBuffer(value) {
  if (Buffer.isBuffer(value)) return value
  if (value?._bsontype === 'Binary') return Buffer.from(value.value())
  throw new TypeError('Ball archive compressedData is not a binary buffer.')
}

async function decodeArchivePayload(archive) {
  const compressed = archiveBuffer(archive.compressedData)
  if (compressed.length > MAX_ARCHIVE_DOCUMENT_BYTES || checksum(compressed) !== archive.checksum) {
    throw new Error(`Ball archive ${archive._id} failed checksum or size verification.`)
  }
  if (![1, 2].includes(archive.schemaVersion)) {
    throw new Error(`Unsupported ball archive schema version: ${archive.schemaVersion}.`)
  }
  const raw = await runCodec(() => decompress(compressed, { maxOutputLength: MAX_ARCHIVE_RAW_BYTES }))
  if (archive.schemaVersion === 2 && raw.length !== archive.rawBytes) {
    throw new Error(`Ball archive ${archive._id} has an invalid decoded size.`)
  }
  const decoded = JSON.parse(raw.toString('utf8'))
  if (!Array.isArray(decoded) || !decoded.length || decoded.length > MAX_ARCHIVE_EVENTS ||
      decoded.length !== archive.eventCount || decoded[0]?.seq !== archive.firstSeq ||
      decoded.at(-1)?.seq !== archive.lastSeq ||
      decoded.some((ball, index) => ball?.matchId !== archive.matchId ||
        !Number.isSafeInteger(ball.seq) || (index > 0 && decoded[index - 1].seq >= ball.seq) ||
        (archive.schemaVersion === 2 && (ball.cycle !== archive.cycle || ball.seq !== archive.firstSeq + index)))) {
    throw new Error(`Ball archive ${archive._id} has invalid event bounds.`)
  }
  return { raw, decoded }
}

export async function decodeBallArchive(archive) {
  return (await decodeArchivePayload(archive)).decoded
}

function terminalRecord(record) {
  if (!['pending', 'processing'].includes(record.commentaryStatus)) return record
  const { commentaryClaim, commentaryLeaseUntil, ...body } = record
  return {
    ...body, commentary: commentaryChoices(record)[0],
    commentarySource: 'template', commentaryStatus: 'fallback',
  }
}

async function prepareArchive(now, retentionHours) {
  const match = await Match.findOne({ matchId: 'demo' }).select({ cycle: 1 }).lean()
  if (!match) throw new Error('The demo match must exist before ball archival.')
  const eligible = {
    matchId: 'demo', cycle: { $lt: match.cycle },
    createdAt: { $lte: new Date(now.getTime() - retentionHours * 60 * 60 * 1000) },
    $or: [
      { commentaryStatus: { $ne: 'processing' } },
      { commentaryLeaseUntil: { $lte: now } },
      { commentaryLeaseUntil: null },
    ],
  }
  const oldest = await Ball.findOne(eligible).sort({ seq: 1 }).select({ cycle: 1, seq: 1 }).lean()
  if (!oldest) return null
  const cursor = Ball.find({ ...eligible, cycle: oldest.cycle, seq: { $gte: oldest.seq } })
    .sort({ seq: 1 }).limit(MAX_ARCHIVE_EVENTS).lean().cursor({ batchSize: 8 })
  const sources = []
  const lines = []
  let rawBytes = 2
  try {
    for await (const ball of cursor) {
      if (ball.seq !== oldest.seq + sources.length) break
      const line = JSON.stringify(terminalRecord(ball))
      const length = Buffer.byteLength(line) + (sources.length ? 1 : 0)
      if (rawBytes + length > MAX_ARCHIVE_RAW_BYTES) {
        if (!sources.length) throw new RangeError('A single ball exceeds the archive input limit.')
        break
      }
      sources.push(ball)
      lines.push(line)
      rawBytes += length
    }
  } finally {
    await cursor.close()
  }
  if (!sources.length) return null

  // Halve a dense chunk until its full logical BSON document fits.
  for (;;) {
    const json = Buffer.from(`[${lines.join(',')}]`)
    const compressedData = await runCodec(() => compress(json, { level: 6 }))
    const doc = {
      _id: archiveId('demo', oldest.seq), matchId: 'demo', cycle: oldest.cycle,
      firstSeq: oldest.seq, lastSeq: sources.at(-1).seq, eventCount: sources.length,
      compressedData, checksum: checksum(compressedData), schemaVersion: 2,
      sourceBsonBytes: sources.reduce((size, ball) => size + mongoose.mongo.BSON.calculateObjectSize(ball), 0),
      rawBytes: json.length,
    }
    // Reserve space for model-managed BSON fields.
    if (mongoose.mongo.BSON.calculateObjectSize(doc) <= MAX_ARCHIVE_DOCUMENT_BYTES - 256) {
      const { raw } = await decodeArchivePayload(doc)
      if (!raw.equals(json)) throw new Error('Archive round-trip failed before finalization.')
      return { sources, doc }
    }
    if (sources.length === 1) throw new RangeError('A single ball exceeds the archive document limit.')
    const count = Math.ceil(sources.length / 2)
    sources.length = count
    lines.length = count
  }
}

function matchesArchive(stored, prepared) {
  return stored && ['_id', 'matchId', 'cycle', 'firstSeq', 'lastSeq', 'eventCount',
    'schemaVersion', 'checksum', 'sourceBsonBytes', 'rawBytes'].every((key) => stored[key] === prepared[key]) &&
    archiveBuffer(stored.compressedData).equals(prepared.compressedData)
}

export async function archiveEligibleBatch({ now = new Date(), retentionHours = env.ballRetentionHours } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('now must be a valid Date.')
  if (!Number.isSafeInteger(retentionHours) || retentionHours < 1 || retentionHours > 720) {
    throw new TypeError('retentionHours must be an integer from 1 through 720.')
  }
  const prepared = await prepareArchive(now, retentionHours)
  if (!prepared) return 0
  const { sources, doc } = prepared
  const ids = sources.map((record) => record._id)
  return runMatchTransaction(async (session) => {
    if (!await Match.exists({ matchId: doc.matchId, cycle: { $gt: doc.cycle } }).session(session)) return 0
    const current = await Ball.find({ _id: { $in: ids } }).sort({ seq: 1 }).session(session).lean()
    if (current.length !== sources.length ||
        current.some((record, index) => JSON.stringify(record) !== JSON.stringify(sources[index]))) return 0

    await BallArchive.create([doc], { session })
    const stored = await BallArchive.findById(doc._id).session(session).lean()
    if (!matchesArchive(stored, doc)) throw new Error('Persisted archive differs from the verified chunk.')
    const deletion = await Ball.deleteMany({ _id: { $in: ids } }, { session })
    if (deletion.deletedCount !== ids.length) throw new Error('Archive source changed during deletion.')
    return ids.length
  }, {
    transactionOptions: { writeConcern: { w: 'majority' } },
    shouldRetry: (error) => error?.code === 11000,
    resolveUnknownCommit: async (count) => count === ids.length &&
      matchesArchive(await BallArchive.findById(doc._id).readConcern('majority').lean(), doc),
  })
}

function readInSnapshot(work) {
  return runMatchTransaction(work, { transactionOptions: { readConcern: { level: 'snapshot' } } })
}

// Version-one chunks can enclose gaps filled by later chunks. Query every intersecting
// interval that could contribute to this page, including earlier overlapping chunks.
async function readRange(matchId, lower, upper, { limit, descending = false, signal } = {}) {
  function bounded(query) {
    signal?.throwIfAborted()
    return signal ? query.maxTimeMS(2500) : query
  }
  const direction = descending ? -1 : 1
  return readInSnapshot(async (session) => {
    const records = new Map()
    const merge = (ball) => {
      if (ball.seq > lower && ball.seq <= upper && !records.has(ball.seq)) records.set(ball.seq, ball)
    }
    const live = Ball.find({ matchId, seq: { $gt: lower, $lte: upper } })
      .sort({ seq: direction }).session(session).lean()
    bounded(live)
    if (limit) live.limit(limit)
    const liveCursor = live.cursor({ batchSize: 100 })
    try {
      for await (const ball of liveCursor) {
        signal?.throwIfAborted()
        merge(ball)
      }
    } finally {
      await liveCursor.close()
    }

    const orderKey = descending ? 'lastSeq' : 'firstSeq'
    const sortRecords = () => [...records.values()].sort((a, b) => direction * (a.seq - b.seq))
    // Iterate metadata first. Fetch only intersecting payloads that can improve the page.
    const metadata = bounded(BallArchive.find({ matchId, firstSeq: { $lte: upper }, lastSeq: { $gt: lower } })
      .select({ [orderKey]: 1 }).sort({ [orderKey]: direction, _id: direction })
      .session(session).lean()).cursor({ batchSize: 64 })
    try {
      for await (const archive of metadata) {
        signal?.throwIfAborted()
        if (limit && records.size >= limit &&
            direction * (archive[orderKey] - sortRecords()[limit - 1].seq) > 0) break
        const payload = await bounded(BallArchive.findById(archive._id).session(session).lean())
        if (!payload) throw new Error('Archive disappeared within a replay snapshot.')
        for (const ball of await decodeBallArchive(payload)) merge(ball)
        if (limit && records.size > limit) {
          for (const ball of sortRecords().slice(limit)) records.delete(ball.seq)
        }
      }
    } finally {
      await metadata.close()
    }
    signal?.throwIfAborted()
    const result = sortRecords()
    return limit ? result.slice(0, limit) : result
  })
}

export function readArchivedAndLiveBallsAfter(matchId, since) {
  return readRange(matchId, since, Number.MAX_SAFE_INTEGER)
}

export function readArchivedAndLiveBallsAfterPage(matchId, since, limit = 500, maxSeq = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw new TypeError('limit must be an integer from 1 through 500.')
  }
  if (!Number.isSafeInteger(maxSeq) || maxSeq < 0) {
    throw new TypeError('maxSeq must be a non-negative safe integer.')
  }
  return readRange(matchId, since, maxSeq, { limit })
}

export async function readBallsBefore(matchId, before, limit = 60, { signal } = {}) {
  const descending = await readRange(matchId, 0, before - 1, { limit: limit + 1, descending: true, signal })
  return {
    balls: descending.slice(0, limit).reverse(),
    hasMore: descending.length > limit,
  }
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

async function sampleBallCompression(sampleSize) {
  const cursor = Ball.find().sort({ seq: -1 }).limit(sampleSize).lean().cursor({ batchSize: 8 })
  const lines = []
  let rawBytes = 2
  let sourceBsonBytes = 0
  try {
    for await (const ball of cursor) {
      const line = JSON.stringify(ball)
      const length = Buffer.byteLength(line) + (lines.length ? 1 : 0)
      if (rawBytes + length > MAX_ARCHIVE_RAW_BYTES) break
      rawBytes += length
      lines.push(line)
      sourceBsonBytes += mongoose.mongo.BSON.calculateObjectSize(ball)
    }
  } finally {
    await cursor.close()
  }
  const raw = Buffer.from(`[${lines.join(',')}]`)
  const compressed = await runCodec(() => compress(raw, { level: 6 }))
  return {
    records: lines.length,
    sourceBsonBytes,
    sourceJsonBytes: raw.length,
    compressedBytes: compressed.length,
    compressionRatioVsBson: sourceBsonBytes ? compressed.length / sourceBsonBytes : null,
    compressionRatioVsJson: raw.length ? compressed.length / raw.length : null,
    averageCompressedBytesPerEvent: lines.length ? compressed.length / lines.length : null,
  }
}

export async function getBallStorageReport({ sampleSize = 100 } = {}) {
  if (!Number.isSafeInteger(sampleSize) || sampleSize < 1 || sampleSize > 500) {
    throw new TypeError('sampleSize must be an integer from 1 through 500.')
  }
  const database = mongoose.connection.db
  if (!database) throw new Error('MongoDB must be connected before reporting storage.')

  const [balls, archives, gzipBenchmark, archivedEvents, databaseStats] = await Promise.all([
    collectionStats(Ball.collection.name),
    collectionStats(BallArchive.collection.name),
    sampleBallCompression(sampleSize),
    BallArchive.aggregate([{ $group: { _id: null, events: { $sum: '$eventCount' }, sourceBsonBytes: { $sum: '$sourceBsonBytes' }, measuredEvents: { $sum: { $cond: [{ $eq: ['$schemaVersion', 2] }, '$eventCount', 0] } } } }]),
    database.command({ dbStats: 1, scale: 1 }),
  ])
  const archiveEventCount = archivedEvents[0]?.events ?? 0
  const archiveBytes = archives.size + archives.totalIndexSize
  const hotBytes = balls.size + balls.totalIndexSize
  return {
    ballDocuments: {
      count: balls.count,
      averageBsonBytes: balls.avgObjSize ?? 0,
      bsonDataBytes: balls.size,
      indexBytes: balls.totalIndexSize,
    },
    archiveDocuments: {
      measuredEvents: archivedEvents[0]?.measuredEvents ?? 0,
      sourceBsonBytes: archivedEvents[0]?.sourceBsonBytes ?? 0,
      count: archives.count,
      archivedEvents: archiveEventCount,
      bsonDataBytes: archives.size,
      indexBytes: archives.totalIndexSize,
      actualBytesPerEvent: archiveEventCount ? archiveBytes / archiveEventCount : null,
    },
    capacityPerGiB: {
      hotBallEvents: balls.count && hotBytes ? Math.floor((2 ** 30) * balls.count / hotBytes) : null,
      archivedBallEvents: archiveEventCount && archiveBytes
        ? Math.floor((2 ** 30) * archiveEventCount / archiveBytes) : null,
    },
    database: {
      bsonDataBytes: databaseStats.dataSize,
      indexBytes: databaseStats.indexSize,
      atlasQuotaEstimateBytes: databaseStats.dataSize + databaseStats.indexSize,
    },
    gzipBenchmark,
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
      logger.error?.('[archive] Archival pass failed.', errorDiagnostic(error))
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
      if (activePass !== null) await activePass.catch(() => {})
    },
  }
}
