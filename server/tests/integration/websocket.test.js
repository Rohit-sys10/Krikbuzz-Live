import http from 'node:http'
import { WebSocket } from 'ws'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Match } from '../../models/Match.js'
import { initializeDemoMatch, processDelivery } from '../../services/match.service.js'
import { createWebSocketServer } from '../../services/websocket.service.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

let testDb
let httpServer
let transport
let baseUrl

function connect(path) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${baseUrl}${path}`)
    socket.once('open', () => resolve(socket))
    socket.once('error', reject)
  })
}

function nextMessage(socket) {
  return new Promise((resolve, reject) => {
    socket.once('message', (data) => {
      try {
        resolve(JSON.parse(data.toString()))
      } catch (error) {
        reject(error)
      }
    })
  })
}

function closeSocket(socket) {
  return new Promise((resolve) => {
    if (socket.readyState === WebSocket.CLOSED) {
      resolve()
      return
    }
    socket.once('close', resolve)
    socket.close()
  })
}

beforeAll(async () => {
  testDb = await startTestDatabase({ transactionSupport: true })
  httpServer = http.createServer((_request, response) => {
    response.writeHead(200)
    response.end('ok')
  })
  transport = createWebSocketServer(httpServer)
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  const address = httpServer.address()
  baseUrl = `ws://127.0.0.1:${address.port}`
})

beforeEach(async () => {
  await clearDatabase()
  await initializeDemoMatch({ maxOvers: 5 })
})

afterAll(async () => {
  await transport.close()
  await new Promise((resolve) => httpServer.close(resolve))
  await testDb.stop()
})

describe('WebSocket match transport', () => {
  it('connects a standard client with matchId and reserved since parameters', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')

    expect(socket.readyState).toBe(WebSocket.OPEN)
    expect(transport.getConnectionCount('demo')).toBe(1)
    await closeSocket(socket)
  })

  it('broadcasts identical committed ball events to every demo client', async () => {
    const first = await connect('/ws?matchId=demo&since=0')
    const second = await connect('/ws?matchId=demo&since=0')
    const firstMessage = nextMessage(first)
    const secondMessage = nextMessage(second)

    const result = await processDelivery('demo', { batRuns: 4 })
    const [firstEvent, secondEvent] = await Promise.all([firstMessage, secondMessage])

    expect(firstEvent).toEqual(secondEvent)
    expect(firstEvent).toMatchObject({
      type: 'ball',
      seq: 1,
      matchId: 'demo',
      batRuns: 4,
      totalRuns: 4,
      scoreAfter: { runs: 4, wickets: 0, legalBalls: 1 },
      scoreboard: { matchId: 'demo', runs: 4, wickets: 0, lastSeq: 1 },
    })
    expect(Number.isSafeInteger(firstEvent.seq)).toBe(true)
    expect(result.event.seq).toBe(firstEvent.seq)

    await Promise.all([closeSocket(first), closeSocket(second)])
  })

  it('isolates connections and reusable match-level events by matchId', async () => {
    const demo = await connect('/ws?matchId=demo&since=0')
    const demoMatch = await Match.findOne({ matchId: 'demo' }).lean()
    await Match.create({ ...demoMatch, _id: undefined, matchId: 'other', teams: demoMatch.teams })
    const other = await connect('/ws?matchId=other&since=0')
    const demoMessage = nextMessage(demo)
    const unexpectedOtherMessage = new Promise((resolve) => {
      other.once('message', resolve)
    })

    transport.broadcastMatchEvent('demo', { type: 'test', seq: 99, matchId: 'demo' })
    const event = await demoMessage
    expect(event).toMatchObject({ type: 'test', seq: 99, matchId: 'demo' })

    let receivedOtherData = false
    unexpectedOtherMessage.then(() => {
      receivedOtherData = true
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(receivedOtherData).toBe(false)
    expect(transport.getConnectionCount('demo')).toBe(1)
    expect(transport.getConnectionCount('other')).toBe(1)

    await Promise.all([closeSocket(demo), closeSocket(other)])
  })

  it('removes closed connections and rejects malformed parameters', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')
    await closeSocket(socket)
    await new Promise((resolve) => setImmediate(resolve))
    expect(transport.getConnectionCount('demo')).toBe(0)

    await expect(
      new Promise((resolve, reject) => {
        const malformed = new WebSocket(`${baseUrl}/ws?matchId=bad/id&since=0`)
        malformed.once('open', () => reject(new Error('Malformed connection opened')))
        malformed.once('unexpected-response', (_request, response) => {
          resolve(response.statusCode)
        })
        malformed.once('close', (code) => resolve(code))
      }),
    ).resolves.toBe(400)
  })

  it('rejects unknown matches and invalid since values', async () => {
    const unknown = await new Promise((resolve) => {
      const socket = new WebSocket(`${baseUrl}/ws?matchId=missing&since=0`)
      socket.once('unexpected-response', (_request, response) => resolve(response.statusCode))
      socket.once('error', () => {})
    })
    expect(unknown).toBe(404)

    const invalid = await new Promise((resolve) => {
      const socket = new WebSocket(`${baseUrl}/ws?matchId=demo&since=-1`)
      socket.once('unexpected-response', (_request, response) => resolve(response.statusCode))
      socket.once('close', (code) => resolve(code))
      socket.once('error', () => {})
    })
    expect(invalid).toBe(400)
  })
})
