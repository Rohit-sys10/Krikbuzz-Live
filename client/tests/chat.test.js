import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { ChatMessage } from '../src/components/FanChat.jsx'
import { api } from '../src/services/api.js'
import { fetchChatHistory, postChatMessage } from '../src/services/chatApi.js'
import { createMatchWebSocket } from '../src/services/matchWebSocket.js'
import { createChatStore, MAX_LIVE_MESSAGES } from '../src/stores/chatStore.js'

const epoch = Date.parse('2026-12-24T12:00:00.000Z')
function message(n, extras = {}) {
  return {
    id: n.toString(16).padStart(24, '0'),
    matchId: 'demo',
    createdAt: new Date(epoch + n).toISOString(),
    sender: { id: 'fan-id', name: 'Match Fan' },
    text: `Message ${n}`,
    ...extras,
  }
}

function setup(options = {}) {
  const store = createChatStore({ getSession: () => 'tab-session', ...options })
  store.getState().activate('demo')
  return store
}

function page(messages, nextCursor = null) {
  return { messages, nextCursor }
}

class FakeSocket extends EventTarget {
  static sockets = []
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 3
  readyState = FakeSocket.OPEN

  constructor() {
    super()
    FakeSocket.sockets.push(this)
  }

  emit(payload) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(payload) }))
  }

  close() {
    this.readyState = FakeSocket.CLOSED
  }
}

afterEach(() => {
  FakeSocket.sockets = []
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('uses the shared Axios client for public paged history and sends only validated chat text', async () => {
  const data = page([message(1)])
  const get = vi.spyOn(api, 'get').mockResolvedValue({ data })
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { message: message(1) } })
  const signal = new AbortController().signal
  await expect(fetchChatHistory('demo', { before: 'old-cursor', signal })).resolves.toEqual(data)
  expect(get).toHaveBeenCalledWith('/matches/demo/chat', {
    params: { before: 'old-cursor', limit: 50 }, signal,
  })
  await expect(postChatMessage('demo', 'Good over')).resolves.toEqual(message(1))
  expect(post).toHaveBeenCalledWith('/matches/demo/chat', { text: 'Good over' })
})

it('deduplicates one persisted message across two clients, HTTP, history and socket delivery', async () => {
  vi.stubGlobal('WebSocket', FakeSocket)
  const persisted = message(1, { text: 'Good over' })
  let finishPost
  const postMessage = vi.fn(() => new Promise((resolve) => { finishPost = resolve }))
  const first = setup({ postMessage })
  const second = setup({ fetchHistory: vi.fn().mockResolvedValue(page([persisted, persisted])) })
  const attach = (store) => createMatchWebSocket({
    url: 'ws://example.test/ws',
    onChat: ({ matchId, message: saved }) => store.getState().receive(matchId, saved),
  })
  attach(first)
  attach(second)
  first.getState().setDraft('  Good over  ')
  const pending = first.getState().send()
  await first.getState().send()
  expect(postMessage).toHaveBeenCalledExactlyOnceWith('demo', 'Good over')
  expect(first.getState()).toMatchObject({ sending: true, messages: [] })
  expect(second.getState().messages).toEqual([])

  for (const socket of FakeSocket.sockets) {
    socket.emit({ type: 'chat', matchId: 'demo', message: persisted })
    socket.emit({ type: 'chat', matchId: 'other', message: message(2, { matchId: 'other' }) })
  }
  finishPost(persisted)
  await pending
  await second.getState().refresh('demo')
  expect(first.getState()).toMatchObject({ sending: false, draft: '', messages: [persisted] })
  expect(second.getState().messages).toEqual([persisted])
})

it('keeps drafts on rejection and provider unavailability, then allows a new attempt', async () => {
  const postMessage = vi.fn()
    .mockRejectedValueOnce({ response: { status: 422 } })
    .mockRejectedValueOnce({ response: { status: 503 } })
    .mockResolvedValueOnce(message(1))
  const store = setup({ postMessage })
  store.getState().setDraft('A draft')
  await store.getState().send()
  expect(store.getState()).toMatchObject({ draft: 'A draft', sending: false, messages: [] })
  expect(store.getState().sendError).toMatch(/rejected/)
  store.getState().setDraft('Edited draft')
  await store.getState().send()
  expect(store.getState()).toMatchObject({ draft: 'Edited draft', sending: false, messages: [] })
  expect(store.getState().sendError).toMatch(/unavailable/)
  await store.getState().send()
  expect(store.getState()).toMatchObject({ draft: '', sending: false, messages: [message(1)] })
})

it('honors Retry-After across matches and restores sending exactly at the deadline', async () => {
  let time = 10_000
  const saved = message(1, { matchId: 'other' })
  const postMessage = vi.fn()
    .mockRejectedValueOnce({ response: { status: 429, headers: { 'retry-after': '3' } } })
    .mockResolvedValueOnce(saved)
  const store = setup({ postMessage, now: () => time })
  store.getState().setDraft('Keep this')
  await store.getState().send()
  expect(store.getState()).toMatchObject({ retryAt: 13_000, draft: 'Keep this', sending: false })
  store.getState().activate('other')
  store.getState().setDraft('Another match')
  time = 12_999
  await store.getState().send()
  expect(postMessage).toHaveBeenCalledTimes(1)
  time = 13_000
  await store.getState().send()
  expect(store.getState()).toMatchObject({ draft: '', retryAt: 0, messages: [saved] })
})

it('recovers across reconnect through the REST watermark and keeps newer socket messages', async () => {
  const saved = (start, count) => Array.from({ length: count }, (_, index) => message(start - index))
  let finishBackfill
  const fetchHistory = vi.fn()
    .mockResolvedValueOnce(page([message(1)]))
    .mockResolvedValueOnce(page(saved(61, 50), 'page-two'))
    .mockImplementationOnce(() => new Promise((resolve) => { finishBackfill = resolve }))
  const store = setup({ fetchHistory })
  await store.getState().refresh('demo')
  store.getState().receive('demo', message(61))
  const reconnect = store.getState().refresh('demo')
  await vi.waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(3))
  store.getState().receive('demo', message(62))
  finishBackfill(page(saved(11, 11)))
  await reconnect
  expect(store.getState().messages).toEqual(saved(62, 62).reverse())
  expect(fetchHistory.mock.calls[2][1].before).toBe('page-two')
})

it('ignores superseded refreshes and responses from an old match', async () => {
  let finishFirst
  let finishOldMatch
  const fetchHistory = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve }))
    .mockResolvedValueOnce(page([message(2)]))
    .mockImplementationOnce(() => new Promise((resolve) => { finishOldMatch = resolve }))
  const store = setup({ fetchHistory })
  const stale = store.getState().refresh('demo')
  await store.getState().refresh('demo')
  expect(fetchHistory.mock.calls[0][1].signal.aborted).toBe(true)
  finishFirst(page([message(1)]))
  await stale
  expect(store.getState().messages).toEqual([message(2)])
  const oldMatch = store.getState().refresh('demo')
  store.getState().activate('other')
  finishOldMatch(page([message(3)]))
  await oldMatch
  expect(store.getState()).toMatchObject({ matchId: 'other', messages: [], historyStatus: 'idle' })
})

it('recovers two pages when the first history request failed before a reconnect', async () => {
  const saved = Array.from({ length: 75 }, (_, index) => message(75 - index))
  const fetchHistory = vi.fn()
    .mockRejectedValueOnce(new Error('Disconnected'))
    .mockResolvedValueOnce(page(saved.slice(0, 50), 'page-two'))
    .mockResolvedValueOnce(page(saved.slice(50)))
  const store = setup({ fetchHistory })
  await store.getState().refresh('demo')
  expect(store.getState().historyStatus).toBe('error')
  store.getState().receive('demo', message(75))
  await store.getState().refresh('demo')
  expect(fetchHistory.mock.calls[2][1].before).toBe('page-two')
  expect(store.getState().messages).toEqual(saved.reverse())
})

it('bounds the live view, pages older records and returns to the current live messages', async () => {
  const fetchHistory = vi.fn().mockResolvedValue(page([message(2), message(1)], 'still-older'))
  const store = setup({ fetchHistory })
  for (let id = 1; id <= MAX_LIVE_MESSAGES + 2; id += 1) store.getState().receive('demo', message(id))
  expect(store.getState().messages).toHaveLength(MAX_LIVE_MESSAGES)
  await store.getState().loadOlder()
  expect(fetchHistory.mock.calls[0][1].before).toBe(`${epoch + 3}.${message(3).id}`)
  expect(store.getState().olderMessages).toEqual([message(1), message(2)])
  store.getState().receive('demo', message(MAX_LIVE_MESSAGES + 3))
  store.getState().showLive()
  expect(store.getState().olderMessages).toBeNull()
  expect(store.getState().messages.at(-1)).toEqual(message(MAX_LIVE_MESSAGES + 3))
})

it('ignores a pending POST response from a replaced tab session', async () => {
  let session = 'first'
  let finishPost
  const store = setup({
    getSession: () => session,
    postMessage: () => new Promise((resolve) => { finishPost = resolve }),
  })
  store.getState().setDraft('First session draft')
  const pending = store.getState().send()
  session = 'second'
  store.getState().resetComposer()
  store.getState().setDraft('Second session draft')
  finishPost(message(1))
  await pending
  expect(store.getState()).toMatchObject({ draft: 'Second session draft', sending: false, messages: [] })
})

it('dispatches chat without invoking the existing scoreboard or prediction handlers', () => {
  vi.stubGlobal('WebSocket', FakeSocket)
  const onBall = vi.fn()
  const onPredictionWindow = vi.fn()
  const onLeaderboard = vi.fn()
  const onSimulator = vi.fn()
  const onSync = vi.fn()
  const onChat = vi.fn()
  createMatchWebSocket({
    url: 'ws://example.test/ws', onBall, onPredictionWindow, onLeaderboard, onSimulator, onSync, onChat,
  })
  const handlers = [
    ['sync', onSync], ['ball', onBall], ['chat', onChat], ['prediction-window', onPredictionWindow],
    ['leaderboard', onLeaderboard], ['simulator', onSimulator],
  ]
  for (const [type] of handlers) FakeSocket.sockets[0].emit({ type, matchId: 'demo' })
  for (const [type, handler] of handlers) expect(handler).toHaveBeenCalledExactlyOnceWith({ type, matchId: 'demo' })
})

it('renders sender names and chat text as escaped text with a server timestamp', () => {
  const persisted = message(1, {
    text: '<script>unexpected()</script>',
    sender: { name: '<b>Fan</b>' },
  })
  const markup = renderToStaticMarkup(createElement(ChatMessage, { message: persisted }))
  expect(markup).toContain('&lt;script&gt;')
  expect(markup).toContain('&lt;b&gt;Fan&lt;/b&gt;')
  expect(markup).toContain(message(1).createdAt)
  expect(markup).not.toContain('<script>')
})
