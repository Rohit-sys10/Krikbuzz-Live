import http from 'node:http'
import request from 'supertest'
import { WebSocket } from 'ws'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'
import { ChatMessage } from '../../models/ChatMessage.js'
import { Match } from '../../models/Match.js'
import { User } from '../../models/User.js'
import { initializeDemoMatch, processDelivery } from '../../services/match.service.js'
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
  expect(limited.status).toBe(429)
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0)
  expect(moderateChat).toHaveBeenCalledTimes(5)
  expect(await ChatMessage.countDocuments()).toBe(5)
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
    const other = watchChat(server, 'other')
    await Promise.all([demo.seen('sync'), other.seen('sync')])
    const response = await post('  Good over!  ', {
      target: server,
      extra: { user: 'spoofed', createdAt: 'spoofed', moderationStatus: 'blocked' },
    })
    expect(response.status).toBe(201)
    const event = await demo.seen('chat')
    expect(event).toEqual({ type: 'chat', matchId: 'demo', message: response.body.message })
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
