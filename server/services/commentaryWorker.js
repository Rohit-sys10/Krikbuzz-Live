import { randomUUID } from 'node:crypto'
import { Ball } from '../models/Ball.js'
import {
  commentaryChoices, MAX_COMMENTARY_BATCH, MAX_COMMENTARY_LENGTH, publicCommentary,
} from './commentaryFacts.js'
import { broadcastMatchEvent } from './websocket.service.js'

const COLLECTION_MS = 20_000
const MAX_AGE_MS = 60_000
const LEASE_MS = 30_000
const MAX_ATTEMPTS = 2

function availableJobs(time) {
  return {
    $or: [
      { commentaryStatus: 'pending' },
      { commentaryStatus: 'processing', commentaryLeaseUntil: { $lte: new Date(time) } },
    ],
  }
}

export function createCommentaryWorker({
  ai, enabled, intervalMs, now = Date.now, logger = console, publish = broadcastMatchEvent,
}) {
  const counters = { completed: 0, fallbacks: 0, persistenceFailures: 0 }
  let active
  let timer
  let lifetime

  async function processBatch(signal) {
    const time = now()
    const available = availableJobs(time)
    const jobs = await Ball.find(available).sort({ createdAt: 1, _id: 1 }).limit(MAX_COMMENTARY_BATCH).lean()
    if (!jobs.length || signal?.aborted) return
    const group = jobs.filter((job) => job.matchId === jobs[0].matchId)
    const target = enabled ? ai.commentaryTarget(intervalMs) : 0
    const age = time - group[0].createdAt.getTime()
    if (enabled && group.length < (target || MAX_COMMENTARY_BATCH + 1) && age < COLLECTION_MS &&
        group[0].commentaryStatus === 'pending') return

    const claim = randomUUID()
    const claimed = []
    for (const job of group) {
      const updated = await Ball.findOneAndUpdate(
        { _id: job._id, ...available },
        { $set: {
          commentaryStatus: 'processing',
          commentaryClaim: claim,
          commentaryLeaseUntil: new Date(time + LEASE_MS),
          commentaryAttempts: Math.min(MAX_ATTEMPTS, (job.commentaryAttempts ?? 0) + 1),
        } },
        { returnDocument: 'after', timestamps: false },
      ).lean()
      if (updated) claimed.push({ ball: updated, previousAttempts: job.commentaryAttempts ?? 0 })
    }
    if (!claimed.length || signal?.aborted) return
    const requested = claimed
      .filter(({ ball, previousAttempts }) => now() - ball.createdAt.getTime() < MAX_AGE_MS &&
        previousAttempts < MAX_ATTEMPTS)
      .map(({ ball }) => ({ seq: ball.seq, lines: commentaryChoices(ball) }))
    let generated = new Map()
    if (target && requested.length) {
      try { generated = await ai.generateBallCommentary(requested, { intervalMs, signal }) }
      catch { logger.warn('[commentary] Batch generation unavailable.') }
    }
    if (signal?.aborted) return
    const operations = claimed.map(({ ball: job }) => {
      const choices = commentaryChoices(job)
      const line = generated.get(job.seq)
      const verified = typeof line === 'string' && line.length <= MAX_COMMENTARY_LENGTH && choices.includes(line)
      return { updateOne: {
        filter: {
          _id: job._id, commentaryClaim: claim, commentaryStatus: 'processing',
          commentaryLeaseUntil: { $gt: new Date(now()) },
        },
        update: {
          $set: {
            commentary: verified ? line : choices[0],
            commentarySource: verified ? 'ai' : 'template',
            commentaryStatus: verified ? 'completed' : 'fallback',
          },
          $unset: { commentaryLeaseUntil: 1 },
        },
      } }
    })
    try {
      await Ball.bulkWrite(operations, { ordered: false })
    } catch {
      counters.persistenceFailures += 1
      logger.warn('[commentary] Batch write incomplete; confirming persisted results.')
    }
    // Unordered writes can partially succeed, including when acknowledgement fails.
    const confirmed = await Ball.find({
      _id: { $in: claimed.map(({ ball }) => ball._id) },
      commentaryClaim: claim,
      commentaryStatus: { $in: ['completed', 'fallback'] },
    }).sort({ seq: 1 }).lean()
    for (const ball of confirmed) {
      counters[ball.commentaryStatus === 'completed' ? 'completed' : 'fallbacks'] += 1
      publish(ball.matchId, {
        type: 'commentary', matchId: ball.matchId, cycle: ball.cycle, ballSeq: ball.seq,
        ...publicCommentary(ball),
      })
    }
  }

  function runOnce(signal = lifetime?.signal) {
    if (!active) {
      active = processBatch(signal).finally(() => { active = undefined })
    }
    return active
  }

  function start() {
    if (lifetime) return
    const controller = new AbortController()
    lifetime = controller
    async function tick() {
      try { await runOnce(controller.signal) }
      catch { logger.warn('[commentary] Job scan failed; retrying on the next tick.') }
      if (!controller.signal.aborted) {
        timer = setTimeout(tick, enabled ? 1000 : 5000)
        timer.unref()
      }
    }
    timer = setTimeout(tick, 0)
    timer.unref()
  }

  return {
    start, runOnce,
    async stop() {
      lifetime?.abort()
      clearTimeout(timer)
      await active?.catch(() => {})
      lifetime = undefined
    },
    async status() {
      const [pending, processing] = await Promise.all([
        Ball.countDocuments({ commentaryStatus: 'pending' }),
        Ball.countDocuments({ commentaryStatus: 'processing' }),
      ])
      const finalizations = counters.completed + counters.fallbacks
      const coverage = finalizations ? counters.completed / finalizations : null
      return { enabled, pending, processing, coverage, ...counters, ...ai.commentaryStatus() }
    },
  }
}
