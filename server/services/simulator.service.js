import { env } from '../config/env.js'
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
  let stopping = false
  let timer = null
  let inFlight = null
  let deliveryQueue = Promise.resolve()
  const activeOperations = new Set()

  function schedule(delay) {
    if (!running || stopping || timer !== null) return
    timer = setTimeoutFn(() => {
      timer = null
      void tick()
    }, delay)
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
      const message = error instanceof Error ? error.message : String(error)
      logger.error?.(`[simulator] Delivery cycle failed: ${message}`, error)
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

  function start() {
    if (!enabled || stopping) return false
    if (running) return true
    running = true
    schedule(0)
    return true
  }

  async function stop() {
    running = false
    stopping = true
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
    await Promise.allSettled([...activeOperations])
    const task = inFlight
    if (task !== null) await task
    stopping = false
  }

  return {
    start,
    stop,
    simulateOnce,
    get isRunning() {
      return running
    },
    get isInFlight() {
      return inFlight !== null || activeOperations.size > 0
    },
  }
}

export const simulator = createSimulator()
