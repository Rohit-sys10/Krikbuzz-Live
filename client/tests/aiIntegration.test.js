import { afterEach, expect, it, vi } from 'vitest'
import { createMatchWebSocket } from '../src/services/matchWebSocket.js'
import { askMatch } from '../src/services/matchApi.js'
import { api } from '../src/services/api.js'
import { askRetryDeadline, describeAskAnswer } from '../src/utils/askMatch.js'
import { commentaryLabel } from '../src/utils/commentary.js'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('dispatches commentary singles and batches on the match socket without routing them as balls', () => {
  const socket = new EventTarget()
  const WebSocket = vi.fn(function () { return socket })
  vi.stubGlobal('WebSocket', WebSocket)
  const onBall = vi.fn()
  const onCommentary = vi.fn()
  createMatchWebSocket({ url: 'ws://localhost/ws', onBall, onCommentary })
  const single = { type: 'commentary', ballSeq: 1 }
  const batch = { type: 'commentary-batch', updates: [{ ballSeq: 2 }] }
  for (const event of [single, batch, { type: 'ball', seq: 3 }]) {
    socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) }))
  }
  expect(WebSocket).toHaveBeenCalledTimes(1)
  expect(onCommentary.mock.calls).toEqual([[single], [batch]])
  expect(onBall.mock.calls).toEqual([[{ type: 'ball', seq: 3 }]])
})

it('labels only completed AI wording as AI and identifies pending template text', () => {
  expect(commentaryLabel({ commentaryStatus: 'fallback', commentarySource: 'template' })).toBe('Delivery summary')
  expect(commentaryLabel({ commentaryStatus: 'processing', commentarySource: 'template' })).toContain('pending')
  expect(commentaryLabel({ commentaryStatus: 'completed', commentarySource: 'ai', commentary: 'One run.' }))
    .toBe('AI-selected wording')
})

it('uses the existing Axios API and allows ball delivery while an Ask request fails', async () => {
  let rejectAsk
  const post = vi.spyOn(api, 'post').mockReturnValue(new Promise((_, reject) => { rejectAsk = reject }))
  const controller = new AbortController()
  const response = askMatch('demo', 'Current score?', { signal: controller.signal })
  const socket = new EventTarget()
  vi.stubGlobal('WebSocket', function () { return socket })
  const onBall = vi.fn()
  createMatchWebSocket({ url: 'ws://localhost/ws', onBall })
  socket.dispatchEvent(new MessageEvent('message', { data: '{"type":"ball","seq":1}' }))
  expect(onBall).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledWith('/matches/demo/ask', { question: 'Current score?' }, { signal: controller.signal })
  rejectAsk(new Error('Service unavailable'))
  await expect(response).rejects.toThrow('Service unavailable')
})

it('distinguishes verified answers, recorded fallback, unsupported questions and stale cycles', () => {
  const prefix = ' (cycle 2, innings 1, delivery 12): '
  expect(describeAskAnswer('Verified match data' + prefix + '3/1.', 2).label).toBe('Verified answer')
  expect(describeAskAnswer('Match data' + prefix + '3/1.', 2).label).toBe('Recorded-data fallback')
  expect(describeAskAnswer('Match data' + prefix + '3/1.', 1).label).toBe('Match cycle changed')
  expect(describeAskAnswer('I can answer questions about the score.', 2).label).toBe('Unsupported question')
})

it('honors Retry-After seconds and dates with a one-minute default', () => {
  const now = Date.parse('2026-12-26T00:00:00Z')
  expect(askRetryDeadline({ 'retry-after': '4' }, now)).toBe(now + 4_000)
  expect(askRetryDeadline(new Headers({ 'Retry-After': new Date(now + 8_000).toUTCString() }), now))
    .toBe(now + 8_000)
  expect(askRetryDeadline({}, now)).toBe(now + 60_000)
})

it('forwards only the conversation identifier and describes clarification and expiration', async () => {
  const id = '029108dd-5874-4df4-9d6a-974cd6935cfc'
  const data = { answer: 'Which over do you mean?', status: 'clarify' }
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data })
  await expect(askMatch('demo', 'That over?', { conversationId: id, withMetadata: true }))
    .resolves.toEqual(data)
  expect(post).toHaveBeenCalledWith('/matches/demo/ask', { question: 'That over?', conversationId: id }, { signal: undefined })
  expect(describeAskAnswer(data.answer, 1, data.status)).toEqual({ label: 'Please clarify', text: data.answer })
  expect(describeAskAnswer('Start again.', 1, 'reset').label).toBe('Start a new question')
})
