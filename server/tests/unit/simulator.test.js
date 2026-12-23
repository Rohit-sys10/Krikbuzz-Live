import { describe, expect, it, vi } from 'vitest'
import {
  createSimulator,
  generateDeliveryOutcome,
  SIMULATOR_WEIGHTS,
} from '../../services/simulator.service.js'

function fakeTimers() {
  const timers = []
  return {
    timers,
    setTimeoutFn(callback, delay) {
      const timer = { callback, delay, active: true }
      timers.push(timer)
      return timer
    },
    clearTimeoutFn(timer) {
      timer.active = false
    },
    fireNext() {
      const timer = timers.find((candidate) => candidate.active)
      if (!timer) throw new Error('No active fake timer.')
      timer.active = false
      timer.callback()
      return timer
    },
    fire(timer) {
      if (!timer?.active) throw new Error('The requested fake timer is not active.')
      timer.active = false
      timer.callback()
      return timer
    },
    activeTimers() {
      return timers.filter((timer) => timer.active)
    },
  }
}

const activeMatch = { matchId: 'demo', status: 'live', wickets: 0, freeHit: false }

describe('generateDeliveryOutcome', () => {
  it('uses the documented weights for every supported outcome', () => {
    expect(SIMULATOR_WEIGHTS).toEqual([
      { outcome: 'dot', weight: 28 },
      { outcome: 'single', weight: 30 },
      { outcome: 'double', weight: 12 },
      { outcome: 'triple', weight: 2 },
      { outcome: 'four', weight: 14 },
      { outcome: 'six', weight: 5 },
      { outcome: 'wicket', weight: 5 },
      { outcome: 'wide', weight: 3 },
      { outcome: 'no-ball', weight: 1 },
    ])
    expect(SIMULATOR_WEIGHTS.reduce((total, entry) => total + entry.weight, 0)).toBe(100)

    const cases = [
      [0.14, { batRuns: 0 }],
      [0.43, { batRuns: 1 }],
      [0.64, { batRuns: 2 }],
      [0.71, { batRuns: 3 }],
      [0.79, { batRuns: 4 }],
      [0.885, { batRuns: 6 }],
      [0.935, { batRuns: 0, isWicket: true, dismissalType: 'lbw' }],
      [0.975, { batRuns: 0, extras: 1, extraType: 'wide' }],
      [0.995, { batRuns: 0, extras: 1, extraType: 'no-ball' }],
    ]

    for (const [outcomeRoll, expected] of cases) {
      const values = outcomeRoll === 0.935 ? [outcomeRoll, 0.4] : [outcomeRoll]
      let index = 0
      expect(generateDeliveryOutcome(activeMatch, () => values[index++])).toEqual(expected)
    }
  })

  it('never generates a wicket on a free hit and rejects invalid random values', () => {
    expect(
      generateDeliveryOutcome({ ...activeMatch, freeHit: true }, () => 0.935),
    ).toEqual({ batRuns: 0 })
    expect(() => generateDeliveryOutcome(activeMatch, () => 1)).toThrow(/range/)
    expect(() => generateDeliveryOutcome({ ...activeMatch, status: 'completed' }, () => 0)).toThrow(
      /completed/,
    )
  })
})

describe('automatic simulator lifecycle', () => {
  it('does not start when disabled', async () => {
    const timers = fakeTimers()
    const simulator = createSimulator({
      intervalMs: 2500,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    })

    expect(simulator.start()).toBe(false)
    expect(simulator.isRunning).toBe(false)
    expect(timers.activeTimers()).toHaveLength(0)
    await simulator.stop()
  })

  it('prevents duplicate timers and waits for in-flight work during stop', async () => {
    const timers = fakeTimers()
    let resolveDelivery
    let deliveries = 0
    const pendingDelivery = new Promise((resolve) => {
      resolveDelivery = resolve
    })
    const simulator = createSimulator({
      enabled: true,
      intervalMs: 2500,
      randomSource: () => 0,
      loadMatch: async () => activeMatch,
      deliver: () => {
        deliveries += 1
        return pendingDelivery
      },
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    })

    expect(simulator.start()).toBe(true)
    expect(simulator.start()).toBe(true)
    expect(timers.activeTimers()).toHaveLength(1)
    timers.fireNext()
    expect(simulator.isInFlight).toBe(true)
    await new Promise((resolve) => setImmediate(resolve))
    expect(deliveries).toBe(1)
    expect(timers.activeTimers()).toHaveLength(0)

    const stopping = simulator.stop()
    expect(simulator.isRunning).toBe(false)
    resolveDelivery()
    await stopping
    expect(simulator.isInFlight).toBe(false)
    expect(timers.activeTimers()).toHaveLength(0)
    expect(deliveries).toBe(1)
  })

  it('serializes administrator-triggered deliveries with the automatic loop', async () => {
    const timers = fakeTimers()
    let activeDeliveries = 0
    let maxActiveDeliveries = 0
    let resolveFirstDelivery
    const firstDelivery = new Promise((resolve) => {
      resolveFirstDelivery = resolve
    })
    let deliveryCount = 0
    const simulator = createSimulator({
      enabled: true,
      intervalMs: 2500,
      randomSource: () => 0,
      loadMatch: async () => activeMatch,
      deliver: async () => {
        activeDeliveries += 1
        maxActiveDeliveries = Math.max(maxActiveDeliveries, activeDeliveries)
        deliveryCount += 1
        if (deliveryCount === 1) await firstDelivery
        activeDeliveries -= 1
      },
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    })

    simulator.start()
    timers.fireNext()
    await new Promise((resolve) => setImmediate(resolve))
    const manualDelivery = simulator.simulateOnce()

    expect(deliveryCount).toBe(1)
    resolveFirstDelivery()
    await manualDelivery
    await new Promise((resolve) => setImmediate(resolve))

    expect(deliveryCount).toBe(2)
    expect(maxActiveDeliveries).toBe(1)
    await simulator.stop()
  })

  it('allows a controlled delivery when automatic scheduling is disabled', async () => {
    const timers = fakeTimers()
    const deliver = vi.fn()
    const simulator = createSimulator({
      enabled: false,
      intervalMs: 2500,
      loadMatch: async () => activeMatch,
      deliver,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    })

    await simulator.simulateOnce()

    expect(simulator.start()).toBe(false)
    expect(deliver).toHaveBeenCalledOnce()
    expect(timers.activeTimers()).toHaveLength(0)
    await simulator.stop()
  })

  it('logs a failed tick, continues scheduling and accounts for processing time', async () => {
    const timers = fakeTimers()
    const errors = []
    let nowMs = 0
    let loads = 0
    const simulator = createSimulator({
      enabled: true,
      intervalMs: 1000,
      now: () => nowMs,
      randomSource: () => 0,
      loadMatch: async () => {
        loads += 1
        if (loads === 1) throw new Error('temporary database failure')
        return activeMatch
      },
      deliver: async () => {
        nowMs = 250
      },
      logger: { error: (...args) => errors.push(args) },
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    })

    simulator.start()
    timers.fireNext()
    await new Promise((resolve) => setImmediate(resolve))
    expect(errors).toHaveLength(1)
    expect(timers.activeTimers().map((timer) => timer.delay)).toEqual([1000])

    timers.fireNext()
    await new Promise((resolve) => setImmediate(resolve))
    expect(timers.activeTimers().map((timer) => timer.delay)).toEqual([750])
    await simulator.stop()
    expect(timers.activeTimers()).toHaveLength(0)
  })

  it('starts a new cycle before generating the next delivery after completion', async () => {
    const timers = fakeTimers()
    const calls = []
    const simulator = createSimulator({
      enabled: true,
      intervalMs: 2500,
      randomSource: () => 0,
      loadMatch: async () => ({ ...activeMatch, status: 'completed' }),
      advanceCycle: async (matchId) => {
        calls.push(['cycle', matchId])
        return { ...activeMatch, cycle: 2 }
      },
      deliver: async (matchId, outcome) => calls.push(['delivery', matchId, outcome]),
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
      logger: { error: vi.fn() },
    })

    simulator.start()
    timers.fireNext()
    await new Promise((resolve) => setImmediate(resolve))

    expect(calls).toEqual([
      ['cycle', 'demo'],
      ['delivery', 'demo', { batRuns: 0 }],
    ])
    await simulator.stop()
  })

  it('pauses idempotently after viewer inactivity and resumes only for viewer activity', async () => {
    const timers = fakeTimers()
    let nowMs = 0
    const simulator = createSimulator({
      enabled: true,
      idlePauseEnabled: true,
      idleTimeoutMs: 30_000,
      intervalMs: 2500,
      now: () => nowMs,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
      loadMatch: async () => activeMatch,
      deliver: vi.fn(),
    })

    expect(simulator.start()).toBe(true)
    expect(simulator.start()).toBe(true)
    expect(timers.activeTimers().filter((timer) => timer.delay === 0)).toHaveLength(1)
    nowMs = 30_000
    timers.fire(timers.activeTimers().find((timer) => timer.delay === 30_000))
    await new Promise((resolve) => setImmediate(resolve))
    expect(simulator.status()).toMatchObject({ paused: true, pauseReason: 'idle' })
    expect(timers.activeTimers()).toHaveLength(0)

    simulator.registerViewer('viewer-id-123')
    expect(simulator.status()).toMatchObject({ running: true, paused: false, activeViewers: 1 })
    await simulator.pause()
    const paused = simulator.status()
    await simulator.pause()
    expect(paused).toMatchObject({ paused: true, pauseReason: 'manual' })
    expect(simulator.registerViewer('viewer-id-123').pauseReason).toBe('manual')
    expect(simulator.status().running).toBe(false)
    await simulator.stop()
  })

  it('honors configured start-paused state until an explicit resume', async () => {
    const timers = fakeTimers()
    const simulator = createSimulator({
      enabled: true,
      startPaused: true,
      idlePauseEnabled: true,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    })

    simulator.start()
    expect(simulator.status()).toMatchObject({ paused: true, pauseReason: 'configured' })
    simulator.registerViewer('viewer-id-123')
    expect(simulator.status().pauseReason).toBe('configured')
    expect(timers.activeTimers()).toHaveLength(0)
    expect(simulator.resume()).toMatchObject({ running: true, paused: false })
    expect(timers.activeTimers()).toHaveLength(2)
    await simulator.stop()
  })

  it('lets an in-flight delivery settle before pause returns and does not reschedule', async () => {
    const timers = fakeTimers()
    let resolveDelivery
    const pendingDelivery = new Promise((resolve) => {
      resolveDelivery = resolve
    })
    const simulator = createSimulator({
      enabled: true,
      idlePauseEnabled: false,
      intervalMs: 2500,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
      loadMatch: async () => activeMatch,
      deliver: () => pendingDelivery,
    })

    simulator.start()
    timers.fireNext()
    await new Promise((resolve) => setImmediate(resolve))
    const pausing = simulator.pause()
    expect(simulator.status().running).toBe(false)
    resolveDelivery()
    await pausing
    expect(simulator.status()).toMatchObject({ paused: true, pauseReason: 'manual' })
    expect(timers.activeTimers()).toHaveLength(0)
    await simulator.stop()
  })

  it('rejects intervals that exceed the three-second delivery target', () => {
    expect(() => createSimulator({ intervalMs: 3001 })).toThrow(/3000/)
  })
})
