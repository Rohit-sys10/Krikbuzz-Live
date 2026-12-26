import { errorDiagnostic } from '../utils/errorDiagnostic.js'
import { env } from '../config/env.js'
import { Match } from '../models/Match.js'
import { HttpError } from '../utils/HttpError.js'
import { serializeMatchWrite } from './matchWrite.js'
import { broadcastMatchEvent } from './websocket.service.js'
import {
  advanceDemoCycle,
  getMatchById,
  initializeDemoMatch,
  processDelivery,
} from './match.service.js'

export const SIMULATOR_WEIGHTS = Object.freeze([
  Object.freeze({ outcome: 'dot', weight: 28 }),
  Object.freeze({ outcome: 'single', weight: 30 }),
  Object.freeze({ outcome: 'double', weight: 12 }),
  Object.freeze({ outcome: 'triple', weight: 2 }),
  Object.freeze({ outcome: 'four', weight: 14 }),
  Object.freeze({ outcome: 'six', weight: 5 }),
  Object.freeze({ outcome: 'wicket', weight: 5 }),
  Object.freeze({ outcome: 'wide', weight: 3 }),
  Object.freeze({ outcome: 'no-ball', weight: 1 }),
])

const DISMISSALS = ['bowled', 'caught', 'lbw', 'stumped', 'hit-wicket']
const WEIGHT_TOTAL = SIMULATOR_WEIGHTS.reduce((total, entry) => total + entry.weight, 0)
const MAX_INTERVAL_MS = 3000

function readRandomValue(randomSource) {
  const value = randomSource()
  if (typeof value !== 'number' || value < 0 || value >= 1 || !Number.isFinite(value)) {
    throw new RangeError('The random source must return a number in the range [0, 1).')
  }
  return value
}

function outcomeFromName(name, matchState, randomSource) {
  switch (name) {
    case 'dot':
      return { batRuns: 0 }
    case 'single':
      return { batRuns: 1 }
    case 'double':
      return { batRuns: 2 }
    case 'triple':
      return { batRuns: 3 }
    case 'four':
      return { batRuns: 4 }
    case 'six':
      return { batRuns: 6 }
    case 'wicket':
      if (matchState.freeHit) return { batRuns: 0 }
      return {
        batRuns: 0,
        isWicket: true,
        dismissalType: DISMISSALS[Math.floor(readRandomValue(randomSource) * DISMISSALS.length)],
      }
    case 'wide':
      return { batRuns: 0, extras: 1, extraType: 'wide' }
    case 'no-ball':
      return { batRuns: 0, extras: 1, extraType: 'no-ball' }
    default:
      throw new Error(`Unknown simulator outcome "${name}".`)
  }
}

export function generateDeliveryOutcome(matchState, randomSource = Math.random) {
  if (!matchState || typeof matchState !== 'object' || typeof randomSource !== 'function') {
    throw new TypeError('A match state and random source function are required.')
  }
  if (matchState.status === 'completed' || matchState.wickets >= 10) {
    throw new TypeError('Cannot generate a delivery for a completed innings or match.')
  }

  const roll = readRandomValue(randomSource) * WEIGHT_TOTAL
  let cumulativeWeight = 0
  for (const entry of SIMULATOR_WEIGHTS) {
    cumulativeWeight += entry.weight
    if (roll < cumulativeWeight) {
      return outcomeFromName(entry.outcome, matchState, randomSource)
    }
  }

  throw new Error('The simulator outcome weights do not cover the random range.')
}

export function createSimulator({
  enabled = env.simulatorEnabled,
  intervalMs = env.simulatorIntervalMs,
  startPaused = env.simulatorStartPaused,
  idlePauseEnabled = env.simulatorIdlePauseEnabled,
  idleTimeoutMs = 30_000,
  randomSource = Math.random,
  initializeMatch = initializeDemoMatch,
  loadMatch = getMatchById,
  advanceCycle = advanceDemoCycle,
  deliver = processDelivery,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  now = Date.now,
  logger = console,
} = {}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > MAX_INTERVAL_MS) {
    throw new TypeError(`intervalMs must be a positive integer no greater than ${MAX_INTERVAL_MS}.`)
  }
  if (typeof randomSource !== 'function') {
    throw new TypeError('randomSource must be a function.')
  }

  let running = false
  let started = false
  let stopping = false
  let timer = null
  let idleTimer = null
  let inFlight = null
  let pauseReason = startPaused ? 'configured' : null
  let manuallyPaused = false
  let manualPauseUnconfirmed = false
  let controlOperation = null
  const viewers = new Map()
  let startedAt = null
  let deliveryQueue = Promise.resolve()
  const activeOperations = new Set()

  function schedule(delay) {
    if (!running || stopping || timer !== null) return
    timer = setTimeoutFn(() => {
      timer = null
      void tick()
    }, delay)
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
  }

  function clearIdleTimer() {
    if (idleTimer !== null) {
      clearTimeoutFn(idleTimer)
      idleTimer = null
    }
  }

  function pruneViewers() {
    const expiresBefore = now() - idleTimeoutMs
    for (const [viewerId, seenAt] of viewers) {
      if (seenAt <= expiresBefore) viewers.delete(viewerId)
    }
  }

  function scheduleIdleCheck() {
    clearIdleTimer()
    if (!idlePauseEnabled || !started || !running || stopping) return
    if (!idlePauseEnabled) return status()
    pruneViewers()
    const latestViewerAt = viewers.size
      ? Math.max(...viewers.values())
      : startedAt
    const remaining = latestViewerAt + idleTimeoutMs - now()
    idleTimer = setTimeoutFn(() => {
      idleTimer = null
      pruneViewers()
      if (viewers.size === 0 && running && idlePauseEnabled) {
        void pause('idle')
      } else {
        scheduleIdleCheck()
      }
    }, Math.max(0, remaining))
  }

  function simulateOnce(matchId = 'demo') {
    if (stopping) {
      return Promise.reject(new Error('The simulator is shutting down and cannot accept deliveries.'))
    }

    const operation = deliveryQueue.then(async () => {
      if (stopping) {
        throw new Error('The simulator is shutting down and cannot accept deliveries.')
      }

      let match = await loadMatch(matchId)
      if (!match && matchId === 'demo') match = await initializeMatch()
      if (!match) throw new Error(`Match "${matchId}" was not found.`)
      if (match.status === 'completed') match = await advanceCycle(matchId)
      if (!match || match.status === 'completed') {
        throw new Error(`Match "${matchId}" is not ready to accept a delivery.`)
      }

      const outcome = generateDeliveryOutcome(match, randomSource)
      return deliver(match.matchId, outcome)
    })

    deliveryQueue = operation.then(
      () => undefined,
      () => undefined,
    )
    activeOperations.add(operation)
    void operation.then(
      () => activeOperations.delete(operation),
      () => activeOperations.delete(operation),
    )
    return operation
  }

  async function executeTick() {
    try {
      await simulateOnce('demo')
    } catch (error) {
      logger.error?.('[simulator] Delivery cycle failed.', errorDiagnostic(error))
    }
  }

  async function tick() {
    if (!running || stopping || inFlight !== null) return
    const startedAt = now()
    const task = executeTick()
    inFlight = task

    try {
      await task
    } finally {
      if (inFlight === task) inFlight = null
      if (running && !stopping) {
        const elapsed = Math.max(0, now() - startedAt)
        schedule(Math.max(0, intervalMs - elapsed))
      }
    }
  }

  function start({ restoreManualPause = false } = {}) {
    if (!enabled || stopping) return false
    if (started) return true
    if (restoreManualPause) {
      manuallyPaused = true
      pauseReason = 'manual'
    }
    started = true
    startedAt = now()
    if (pauseReason === null) {
      running = true
      schedule(0)
      scheduleIdleCheck()
    }
    return true
  }

  async function pause(reason = 'manual') {
    if (reason !== 'manual' && reason !== 'idle' && reason !== 'configured') {
      throw new TypeError('Simulator pause reason is invalid.')
    }
    if (pauseReason === reason && !running) return status()
    running = false
    pauseReason = reason
    clearTimer()
    clearIdleTimer()
    await Promise.allSettled([...activeOperations])
    if (inFlight !== null) await inFlight
    return status()
  }

  function resume() {
    if (stopping) return status()
    if (!enabled) {
      pauseReason = null
      return status()
    }
    if (!started) {
      started = true
      startedAt = now()
    }
    if (!running) {
      running = true
      pauseReason = null
      schedule(0)
      scheduleIdleCheck()
    }
    return status()
  }

  function registerViewer(viewerId) {
    if (typeof viewerId !== 'string' || viewerId.length < 1 || viewerId.length > 80) {
      throw new TypeError('viewerId must be a non-empty string of at most 80 characters.')
    }
    pruneViewers()
    if (!viewers.has(viewerId) && viewers.size >= 2000) {
      const error = new Error('The active viewer limit has been reached.')
      error.code = 'VIEWER_LIMIT_REACHED'
      throw error
    }
    viewers.set(viewerId, now())
    if (pauseReason === 'idle') resume()
    else scheduleIdleCheck()
    return status()
  }

  function status() {
    pruneViewers()
    const confirmedPause = manualPauseUnconfirmed && pauseReason === 'manual' ? null : pauseReason
    return {
      enabled,
      running,
      paused: confirmedPause !== null,
      pauseReason: confirmedPause,
      activeViewers: viewers.size,
      idlePauseEnabled,
      manualControlsEnabled: env.simulatorManualControlsEnabled,
      controlPending: controlOperation !== null,
    }
  }

  function runAdminControl(action, matchId = 'demo') {
    if (stopping || controlOperation) {
      throw new HttpError(409, 'SIMULATOR_CONTROL_BUSY', 'A simulator operation is still in progress.')
    }
    if (action === 'simulate' && (running || manualPauseUnconfirmed)) {
      throw new HttpError(409, 'SIMULATOR_RUNNING', 'Pause the simulator before simulating one delivery.')
    }

    function publishStatus() {
      for (const id of new Set(['demo', matchId])) {
        broadcastMatchEvent(id, { type: 'simulator', matchId: id, simulator: status() })
      }
    }

    const operation = Promise.resolve().then(async () => {
      if (action === 'simulate') return simulateOnce(matchId)
      const shouldPause = action === 'pause'
      if (shouldPause) {
        manualPauseUnconfirmed = !manuallyPaused
        await pause('manual')
      }
      if (manuallyPaused !== shouldPause || manualPauseUnconfirmed) {
        await serializeMatchWrite('demo', async () => {
          const result = await Match.updateOne(
            { matchId: 'demo' },
            { $set: { simulatorManuallyPaused: shouldPause } },
            { writeConcern: { w: 'majority' } },
          )
          if (result.matchedCount !== 1) throw new Error('Demo match is unavailable for simulator controls.')
        })
        manuallyPaused = shouldPause
        manualPauseUnconfirmed = false
      }
      if (!shouldPause) resume()
    })
    controlOperation = operation
    publishStatus()
    return operation.finally(() => {
      controlOperation = null
      publishStatus()
    })
  }

  async function stop() {
    running = false
    stopping = true
    clearTimer()
    clearIdleTimer()
    await controlOperation?.catch(() => {})
    await Promise.allSettled([...activeOperations])
    const task = inFlight
    if (task !== null) await task
    stopping = false
    started = false
  }

  return {
    start,
    stop,
    pause,
    resume,
    registerViewer,
    status,
    simulateOnce,
    runAdminControl,
    get isRunning() {
      return running
    },
    get isInFlight() {
      return inFlight !== null || activeOperations.size > 0
    },
  }
}

export const simulator = createSimulator()
