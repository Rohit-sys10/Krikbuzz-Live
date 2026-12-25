import http from 'node:http'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import { WebSocket } from 'ws'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'
import { ChatMessage } from '../../models/ChatMessage.js'
import { Match } from '../../models/Match.js'
import { User } from '../../models/User.js'
import { readAiConfig } from '../../config/ai.js'
import { env } from '../../config/env.js'
import { createAiService } from '../../services/ai.service.js'
import { initializeDemoMatch, processDelivery } from '../../services/match.service.js'
import { createSimulator } from '../../services/simulator.service.js'
import { createWebSocketServer } from '../../services/websocket.service.js'
import { signToken } from '../../utils/token.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

const chatPath = '/api/matches/demo/chat'
let db
let user
let match
let app
let moderateChat

function post(text, { target = app, path = chatPath, token = signToken(user), extra = {} } = {}) {
  return request(target).post(path).set('Authorization', `Bearer ${token}`).send({ text, ...extra })
}

async function addOtherMatch() {
  return Match.create({ ...match, _id: undefined, matchId: 'other' })
}

function watchChat(server, matchId, since = 0) {
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=${matchId}&since=${since}`)
  const events = []
  socket.on('message', (data) => events.push(JSON.parse(data.toString())))
  const seen = async (type) => {
    await vi.waitFor(() => expect(events.some((event) => event.type === type)).toBe(true))
    return events.find((event) => event.type === type)
  }
  return { events, seen }
}

beforeAll(async () => {
  db = await startTestDatabase({ transactionSupport: true })
})

afterAll(async () => {
  await db?.stop()
})

beforeEach(async () => {
  await clearDatabase()
  await initializeDemoMatch()
  match = await Match.findOne({ matchId: 'demo' }).lean()
  user = await User.create({
    name: 'Chat Fan',
    email: 'private@example.test',
    passwordHash: 'test-only-hash',
  })
  moderateChat = vi.fn().mockResolvedValue(true)
  app = createApp({ moderateChat })
})

it('authenticates before validation and rejects invalid text and matches before moderation', async () => {
  expect((await request(app).post(chatPath).send({ text: '' })).status).toBe(401)
  expect((await post('Hello', { token: 'invalid' })).status).toBe(401)
  for (const text of [undefined, 5, '   ', 'x'.repeat(281)]) {
    expect((await post(text)).status).toBe(400)
  }
  expect((await post('Hello', { path: '/api/matches/bad_id/chat' })).status).toBe(400)
  expect((await post('Hello', { path: '/api/matches/missing/chat' })).status).toBe(404)
  expect(moderateChat).not.toHaveBeenCalled()
  expect(await ChatMessage.countDocuments()).toBe(0)
})

it('fails closed for missing, declining, and failing moderation', async () => {
  expect((await post('Hello', { target: createApp() })).status).toBe(503)
  moderateChat.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('provider failure'))
  expect((await post('Hello')).status).toBe(422)
  expect((await post('Hello')).status).toBe(503)
  expect(await ChatMessage.countDocuments()).toBe(0)
})

it('rate limits across matches for the authenticated sender before moderation', async () => {
  await addOtherMatch()
  const accepted = await Promise.all(Array.from({ length: 5 }, () => post('Hello')))
  expect(accepted.map(({ status }) => status)).toEqual([201, 201, 201, 201, 201])
  const limited = await post('Hello', { path: '/api/matches/other/chat' })
    .set('Origin', env.clientUrls[0])
  expect(limited.status).toBe(429)
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
  expect(limited.headers['access-control-expose-headers']).toBe('Retry-After')
  expect(moderateChat).toHaveBeenCalledTimes(5)
  expect(await ChatMessage.countDocuments()).toBe(5)
})

it('counts rejected attempts across concurrent requests and reopens at the sliding-window boundary', async () => {
  const then = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(then)
  moderateChat.mockResolvedValue(false)
  try {
    const tabTokens = [signToken(user), jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, { expiresIn: '2h' })]
    expect(tabTokens[0]).not.toBe(tabTokens[1])
    const otherFan = await User.create({
      name: 'Another Fan', email: 'other@example.test', passwordHash: 'test-only-hash',
    })
    const responses = await Promise.all(Array.from({ length: 7 }, (_, index) =>
      post('Synthetic rejection', { token: tabTokens[index % tabTokens.length] })))
    expect(responses.map(({ status }) => status).sort()).toEqual([422, 422, 422, 422, 422, 429, 429])
    clock.mockReturnValue(then + 9999)
    const limited = await post('Synthetic rejection')
    expect(limited.status).toBe(429)
    expect(limited.headers['retry-after']).toBe('1')
    expect((await post('Synthetic rejection', { token: signToken(otherFan) })).status).toBe(422)
    clock.mockReturnValue(then + 10_000)
    expect((await post('Synthetic rejection')).status).toBe(422)
    expect(moderateChat).toHaveBeenCalledTimes(7)
    expect(await ChatMessage.countDocuments()).toBe(0)
  } finally {
    clock.mockRestore()
  }
})

it('persists and streams automatic balls while provider moderation is pending', async () => {
  let release
  const fetch = vi.fn(() => new Promise((resolve) => { release = resolve }))
  const ai = createAiService(readAiConfig({
    OPENAI_MODERATION_API_KEY: 'synthetic-key',
    OPENAI_MODERATION_MODEL: 'omni-moderation-latest',
    OPENAI_MODERATION_RPM: '1',
    OPENAI_MODERATION_RPD: '1',
  }), { fetch })
  const server = http.createServer(createApp({ moderateChat: ai.moderateChat }))
  const transport = createWebSocketServer(server)
  const simulator = createSimulator({ enabled: true, intervalMs: 40, randomSource: () => 0 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  let pending
  try {
    const demo = watchChat(server, 'demo')
    await demo.seen('sync')
    pending = post('Good over', { target: server }).then((response) => response)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    simulator.start()
    await vi.waitFor(() => {
      expect(demo.events.filter(({ type }) => type === 'ball').length).toBeGreaterThanOrEqual(2)
    })
    await simulator.stop()
    expect((await Match.findById(match._id)).lastSeq).toBeGreaterThanOrEqual(2)
    expect(await ChatMessage.countDocuments()).toBe(0)
    release(Response.json({}, { status: 503 }))
    expect((await pending).status).toBe(503)
    expect(fetch).toHaveBeenCalledTimes(1)
  } finally {
    release?.(Response.json({}, { status: 503 }))
    await pending
    await simulator.stop()
    await transport.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

it('never broadcasts unavailable, blocked, or rate-limited messages', async () => {
  const categories = Object.fromEntries([
    'harassment', 'harassment/threatening', 'hate', 'hate/threatening', 'illicit', 'illicit/violent',
    'self-harm', 'self-harm/intent', 'self-harm/instructions', 'sexual', 'sexual/minors',
    'violence', 'violence/graphic',
  ].map((key) => [key, key === 'harassment']))
  const fetch = vi.fn()
    .mockImplementationOnce(async () => Response.json({}, { status: 429, headers: { 'Retry-After': '1' } }))
    .mockImplementation(async () => Response.json({ results: [{ flagged: true, categories }] }))
  let providerTime = 0
  const ai = createAiService(readAiConfig({
    OPENAI_MODERATION_API_KEY: 'synthetic-key',
    OPENAI_MODERATION_MODEL: 'omni-moderation-latest',
    OPENAI_MODERATION_RPM: '10',
    OPENAI_MODERATION_RPD: '10',
  }), { fetch, now: () => providerTime })
  const server = http.createServer(createApp({ moderateChat: ai.moderateChat }))
  const transport = createWebSocketServer(server)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const demo = watchChat(server, 'demo')
    await demo.seen('sync')
    const send = () => post('Synthetic message', { target: server })
    expect((await send()).status).toBe(503)
    expect((await send()).status).toBe(503)
    providerTime = 1000
    for (let i = 0; i < 3; i += 1) expect((await send()).status).toBe(422)
    expect((await send()).status).toBe(429)
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(await ChatMessage.countDocuments()).toBe(0)
    transport.broadcastMatchEvent('demo', { type: 'test-marker' })
    await demo.seen('test-marker')
    expect(demo.events.some(({ type }) => type === 'chat')).toBe(false)
  } finally {
    await transport.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

it('paginates approved history by timestamp and ID without crossing match boundaries', async () => {
  const other = await addOtherMatch()
  const createdAt = new Date('2026-01-01T00:00:00.000Z')
  const base = { match: match._id, user: user._id, createdAt }
  const approved = await ChatMessage.create(['One', 'Two', 'Three'].map((text) => ({
    ...base, text, moderationStatus: 'approved',
  })))
  await ChatMessage.create({ ...base, text: 'Pending' })
  await ChatMessage.create({ ...base, match: other._id, text: 'Other', moderationStatus: 'approved' })
  const first = await request(app).get(chatPath).query({ limit: 2 })
  expect(first.status).toBe(200)
  expect(first.body.messages.map(({ id }) => id)).toEqual([approved[2].id, approved[1].id])
  expect(first.body.messages[0].sender).toEqual({ id: user.id, name: user.name })
  const last = await request(app).get(chatPath).query({ limit: 2, before: first.body.nextCursor })
  expect(last.body.messages.map(({ id }) => id)).toEqual([approved[0].id])
  expect(last.body.nextCursor).toBeNull()
  expect((await request(app).get(chatPath).query({ before: 'invalid' })).status).toBe(400)
  expect((await request(app).get(chatPath).query({ limit: 51 })).status).toBe(400)
  expect((await request(app).get('/api/matches/missing/chat')).status).toBe(404)
})

it('persists once with the authenticated sender before broadcasting outside ball sequencing', async () => {
  await addOtherMatch()
  const server = http.createServer(app)
  const transport = createWebSocketServer(server)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const demo = watchChat(server, 'demo')
    const peer = watchChat(server, 'demo')
    const other = watchChat(server, 'other')
    await Promise.all([demo.seen('sync'), peer.seen('sync'), other.seen('sync')])
    const response = await post('  Good over!  ', {
      target: server,
      extra: { user: 'spoofed', createdAt: 'spoofed', moderationStatus: 'blocked' },
    })
    expect(response.status).toBe(201)
    const event = await demo.seen('chat')
    expect(event).toEqual({ type: 'chat', matchId: 'demo', message: response.body.message })
    expect(await peer.seen('chat')).toEqual(event)
    const saved = await ChatMessage.findById(event.message.id).lean()
    expect(saved).toMatchObject({
      user: user._id, match: match._id, text: 'Good over!', moderationStatus: 'approved',
    })
    expect(event.message.createdAt).toBe(saved.createdAt.toISOString())
    expect(event.message.sender).toEqual({ id: user.id, name: user.name })
    expect(await ChatMessage.countDocuments()).toBe(1)
    expect(moderateChat).toHaveBeenCalledExactlyOnceWith('Good over!')
    expect((await Match.findById(match._id)).lastSeq).toBe(0)
    transport.broadcastMatchEvent('other', { type: 'test-marker' })
    await other.seen('test-marker')
    expect(other.events.some(({ type }) => type === 'chat')).toBe(false)
    await processDelivery('demo', { batRuns: 1 })
    expect((await demo.seen('ball')).seq).toBe(1)
    expect(demo.events.filter(({ type }) => type === 'chat')).toHaveLength(1)
    const reconnect = watchChat(server, 'demo')
    await reconnect.seen('sync')
    expect(reconnect.events.filter(({ type }) => type === 'ball').map(({ seq }) => seq)).toEqual([1])
    expect(reconnect.events.some(({ type }) => type === 'chat')).toBe(false)
  } finally {
    await transport.close()
    await new Promise((resolve) => server.close(resolve))
  }
})
