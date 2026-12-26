import { afterEach, expect, it, vi } from 'vitest'
import { useMatchSync } from '../src/hooks/useMatchSync.js'
import { fetchBallsAfter, fetchMatches, registerMatchViewer } from '../src/services/matchApi.js'
import { createMatchWebSocket } from '../src/services/matchWebSocket.js'
import { useMatchStore } from '../src/stores/matchStore.js'

const fixture = vi.hoisted(() => ({ cleanup: null }))
vi.mock('react', async (importOriginal) => ({
  ...await importOriginal(),
  useEffect: (effect) => { fixture.cleanup = effect() },
}))
vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/dashboard' }) }))
vi.mock('../src/stores/matchStore.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useMatchStore: Object.assign(
      (selector) => selector(actual.useMatchStore.getState()),
      actual.useMatchStore,
    ),
  }
})
vi.mock('../src/services/matchApi.js', () => ({
  fetchMatches: vi.fn(),
  fetchBallsAfter: vi.fn(async () => []),
  fetchBallsBefore: vi.fn(),
  registerMatchViewer: vi.fn(async () => ({ running: true })),
  buildMatchWebSocketUrl: vi.fn(() => 'ws://localhost/ws'),
}))
vi.mock('../src/services/matchWebSocket.js', () => ({
  createMatchWebSocket: vi.fn(() => ({ close: vi.fn() })),
}))

afterEach(() => {
  fixture.cleanup?.()
  useMatchStore.setState(useMatchStore.getInitialState())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('opens live scoring even when viewer registration fails', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  fetchMatches.mockResolvedValue([{ matchId: 'demo', cycle: 1, lastSeq: 10 }])
  registerMatchViewer.mockRejectedValueOnce(new Error('Viewer endpoint unavailable'))
  useMatchSync()
  await vi.advanceTimersByTimeAsync(0)
  expect(registerMatchViewer).toHaveBeenCalledOnce()
  expect(createMatchWebSocket).toHaveBeenCalledOnce()
})

it.each([502, 503, 504])('keeps the last snapshot through HTTP %s and a stalled WebSocket sync', async (status) => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { onLine: true })
  const current = { matchId: 'demo', cycle: 1, lastSeq: 20 }
  useMatchStore.getState().applySnapshot(current)
  fetchMatches.mockRejectedValueOnce({ response: { status } }).mockResolvedValue([current])
  useMatchSync()
  await vi.advanceTimersByTimeAsync(0)
  expect(useMatchStore.getState().currentMatch).toEqual(current)
  expect(createMatchWebSocket).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1000)
  const first = createMatchWebSocket.mock.results[0].value
  await vi.advanceTimersByTimeAsync(16_000)
  expect(first.close).toHaveBeenCalledWith(1000, 'Match synchronization timed out')
  expect(createMatchWebSocket).toHaveBeenCalledTimes(2)
  createMatchWebSocket.mock.calls[1][0].onSync({ matchId: 'demo', seq: 20 })
  await vi.advanceTimersByTimeAsync(30_000)
  expect(createMatchWebSocket).toHaveBeenCalledTimes(2)
})

it('ignores superseded bootstrap responses and cancels retries on reconnect and offline', async () => {
  vi.useFakeTimers()
  const events = new EventTarget()
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events))
  const network = { onLine: true }
  vi.stubGlobal('navigator', network)
  let finishFirst
  fetchMatches.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve }))
  const current = { matchId: 'demo', cycle: 1, lastSeq: 10 }
  fetchMatches.mockResolvedValue([current])
  useMatchSync()
  const firstSignal = fetchMatches.mock.calls[0][0].signal
  events.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(0)
  expect(firstSignal.aborted).toBe(true)
  expect(createMatchWebSocket).toHaveBeenCalledOnce()
  finishFirst([{ ...current, lastSeq: 11 }])
  await vi.advanceTimersByTimeAsync(1000)
  expect(fetchBallsAfter).toHaveBeenCalledOnce()
  expect(registerMatchViewer).toHaveBeenCalledOnce()
  expect(useMatchStore.getState().currentMatch).toBe(current)
  expect(createMatchWebSocket).toHaveBeenCalledOnce()

  createMatchWebSocket.mock.calls[0][0].onError()
  network.onLine = false
  events.dispatchEvent(new Event('offline'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetchMatches).toHaveBeenCalledTimes(2)
  expect(useMatchStore.getState().syncStatus).toBe('offline')
})
