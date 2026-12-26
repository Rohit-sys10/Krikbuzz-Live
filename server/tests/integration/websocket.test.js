import http from 'node:http'
import mongoose from 'mongoose'
import { WebSocket } from 'ws'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Match } from '../../models/Match.js'
import { Prediction } from '../../models/Prediction.js'
import { User } from '../../models/User.js'
import { initializeDemoMatch, processDelivery } from '../../services/match.service.js'
import { createCommentaryWorker } from '../../services/commentaryWorker.js'
import { createWebSocketServer } from '../../services/websocket.service.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

let testDb
let httpServer
let transport
let baseUrl

function connect(path) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${baseUrl}${path}`)
    socket.syncPromise = new Promise((syncResolve, syncReject) => {
      const handleMessage = (data) => {
        try {
          const event = JSON.parse(data.toString())
          if (event.type !== 'sync') return
          socket.syncMessage = event
          socket.off('message', handleMessage)
          syncResolve()
        } catch (error) {
          socket.off('message', handleMessage)
          syncReject(error)
        }
      }
      socket.on('message', handleMessage)
      socket.once('error', syncReject)
    })
    socket.once('open', () => resolve(socket))
    socket.once('error', reject)
  })
}

function nextMessage(socket, predicate = (event) => event.type !== 'prediction-window') {
  return new Promise((resolve, reject) => {
    const handler = (data) => {
      try {
        const event = JSON.parse(data.toString())
        if (event.type === 'sync') return
        if (!predicate(event)) return
        socket.off('message', handler)
        resolve(event)
      } catch (error) {
        socket.off('message', handler)
        reject(error)
      }
    }
    socket.on('message', handler)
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

  it('broadcasts committed balls and replay while commentary is pending, then sends a separate update', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')
    await socket.syncPromise
    let release
    let started
    const generating = new Promise((resolve) => { started = resolve })
    const worker = createCommentaryWorker({
      enabled: true, intervalMs: 2500,
      now: () => Date.now() + 21_000,
      ai: {
        commentaryTarget: () => 1,
        generateBallCommentary: () => new Promise((resolve) => { release = resolve; started() }),
      },
    })
    let work
    try {
      const first = nextMessage(socket, ({ type }) => type === 'ball')
      await processDelivery('demo', { batRuns: 0 }, { commentaryEnabled: true })
      expect(await first).toMatchObject({ seq: 1, commentaryStatus: 'pending', commentary: 'Dot ball.' })
      work = worker.runOnce()
      await generating
      const second = nextMessage(socket, ({ type }) => type === 'ball')
      await processDelivery('demo', { batRuns: 1 })
      expect(await second).toMatchObject({ seq: 2, commentaryStatus: 'fallback' })
      const update = nextMessage(socket, ({ type }) => type === 'commentary')
      release(new Map([[1, 'No run off that delivery.']]))
      await work
      expect(await update).toMatchObject({ ballSeq: 1, commentaryStatus: 'completed', commentarySource: 'ai' })
      const replay = await connect('/ws?matchId=demo&since=0')
      const persisted = nextMessage(replay, ({ type, seq }) => type === 'ball' && seq === 1)
      expect(await persisted).toMatchObject({ commentary: 'No run off that delivery.', commentaryStatus: 'completed' })
      await closeSocket(replay)
    } finally {
      release?.(new Map())
      await work
      await closeSocket(socket)
    }
  })

  it('publishes only one ball when a committed delivery loses its commit acknowledgement', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')
    await socket.syncPromise
    const sequences = []
    socket.on('message', (data) => {
      const event = JSON.parse(data.toString())
      if (event.type === 'ball') sequences.push(event.seq)
    })
    const { prototype } = mongoose.mongo.ClientSession
    const commit = prototype.commitTransaction
    const unknown = new mongoose.mongo.MongoError('simulated lost commit acknowledgement')
    unknown.addErrorLabel('UnknownTransactionCommitResult')
    let calls = 0
    const commitSpy = vi.spyOn(prototype, 'commitTransaction').mockImplementation(async function () {
      calls += 1
      if (calls === 1) await commit.call(this)
      throw unknown
    })
    try {
      const first = nextMessage(socket, (event) => event.type === 'ball')
      expect((await processDelivery('demo', { batRuns: 1 })).event.seq).toBe(1)
      expect((await first).seq).toBe(1)
      expect(calls).toBe(5)
      commitSpy.mockRestore()
      const second = nextMessage(socket, (event) => event.type === 'ball')
      await processDelivery('demo', { batRuns: 1 })
      expect((await second).seq).toBe(2)
      expect(sequences).toEqual([1, 2])
    } finally {
      commitSpy.mockRestore()
      await closeSocket(socket)
    }
  })

  it('broadcasts prediction-window changes and settled leaderboard markers to all match clients', async () => {
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    const fans = await User.create([
      {
        name: 'First Fan',
        email: 'first@websocket.test',
        passwordHash: 'test-only-password-hash',
        role: 'fan',
      },
      {
        name: 'Second Fan',
        email: 'second@websocket.test',
        passwordHash: 'test-only-password-hash',
        role: 'fan',
      },
    ])
    await Prediction.create(fans.map((user, index) => ({
      user: user._id,
      match: match._id,
      cycle: 1,
      innings: 1,
      over: 1,
      predictedBucket: index === 0 ? '0-5' : '6-10',
    })))

    const first = await connect('/ws?matchId=demo&since=0')
    const second = await connect('/ws?matchId=demo&since=0')
    await Promise.all([first.syncPromise, second.syncPromise])
    expect(first.syncMessage.predictionWindow).toEqual({
      cycle: 1,
      innings: 1,
      over: 1,
      open: true,
    })
    const closeEvents = [first, second].map((socket) => nextMessage(
      socket,
      (event) => event.type === 'prediction-window' && event.open === false,
    ))
    await processDelivery('demo', { batRuns: 1 })
    expect(await Promise.all(closeEvents)).toEqual([
      expect.objectContaining({ cycle: 1, innings: 1, over: 1, open: false }),
      expect.objectContaining({ cycle: 1, innings: 1, over: 1, open: false }),
    ])

    for (let delivery = 1; delivery < 5; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }
    const sixthBall = [first, second].map((socket) => nextMessage(
      socket,
      (event) => event.type === 'ball' && event.seq === 6,
    ))
    const nextWindows = [first, second].map((socket) => nextMessage(
      socket,
      (event) => event.type === 'prediction-window' && event.open === true,
    ))
    const leaderboardUpdates = [first, second].map((socket) => nextMessage(
      socket,
      (event) => event.type === 'leaderboard',
    ))
    const result = await processDelivery('demo', { batRuns: 0 })

    const [balls, windows, updates] = await Promise.all([
      Promise.all(sixthBall),
      Promise.all(nextWindows),
      Promise.all(leaderboardUpdates),
    ])
    expect(balls.map((event) => event.seq)).toEqual([6, 6])
    expect(windows).toEqual([
      expect.objectContaining({ cycle: 1, innings: 1, over: 2, open: true }),
      expect.objectContaining({ cycle: 1, innings: 1, over: 2, open: true }),
    ])
    expect(updates[0]).toEqual(updates[1])
    expect(updates[0]).toMatchObject({
      type: 'leaderboard',
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
    })
    expect(updates[0]).not.toHaveProperty('seq')
    expect(result.event.seq).toBe(6)

    await Promise.all([closeSocket(first), closeSocket(second)])
  })

  it('isolates connections and reusable match-level events by matchId', async () => {
    const demo = await connect('/ws?matchId=demo&since=0')
    const demoMatch = await Match.findOne({ matchId: 'demo' }).lean()
    await Match.create({ ...demoMatch, _id: undefined, matchId: 'other', teams: demoMatch.teams })
    const other = await connect('/ws?matchId=other&since=0')
    const demoMessage = nextMessage(demo)
    const unexpectedOtherMessage = new Promise((resolve) => {
      const handler = (data) => {
        const event = JSON.parse(data.toString())
        if (event.type !== 'sync') {
          other.off('message', handler)
          resolve(data)
        }
      }
      other.on('message', handler)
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

  it('rejects a WebSocket upgrade from an unlisted browser origin', async () => {
    await expect(new Promise((resolve, reject) => {
      const socket = new WebSocket(`${baseUrl}/ws?matchId=demo&since=0`, { origin: 'https://other-origin.example' })
      socket.once('open', () => {
        socket.close()
        reject(new Error('Unexpected WebSocket origin accepted'))
      })
      socket.once('unexpected-response', (_request, response) => {
        response.resume()
        resolve(response.statusCode)
      })
      socket.once('error', reject)
    })).resolves.toBe(403)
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

  it('replays missed balls in ascending order and follows a new delivery', async () => {
    await processDelivery('demo', { batRuns: 1 })
    await processDelivery('demo', { batRuns: 2 })
    await processDelivery('demo', { batRuns: 3 })

    const received = []
    const socket = await connect('/ws?matchId=demo&since=1')
    const collect = new Promise((resolve) => {
      socket.on('message', (data) => {
        const event = JSON.parse(data.toString())
        if (event.type !== 'ball') return
        received.push(event)
        if (received.length >= 3) resolve()
      })
    })
    await processDelivery('demo', { batRuns: 4 })
    await Promise.race([collect, new Promise((resolve) => setTimeout(resolve, 150))])

    expect(received.map((event) => event.seq)).toEqual([2, 3, 4])
    await closeSocket(socket)
  })

  it('returns no replay events when since equals the current sequence', async () => {
    await processDelivery('demo', { batRuns: 1 })
    const socket = await connect('/ws?matchId=demo&since=1')
    let received = false
    const handler = (data) => {
      const event = JSON.parse(data.toString())
      if (event.type === 'ball') received = true
    }
    socket.on('message', handler)

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(received).toBe(false)
    socket.off('message', handler)
    await closeSocket(socket)
  })

  it('deduplicates overlap and orders buffered events after replay', async () => {
    await processDelivery('demo', { batRuns: 1 })
    await processDelivery('demo', { batRuns: 2 })

    const received = []
    const socket = await connect('/ws?matchId=demo&since=0')
    const collect = new Promise((resolve) => {
      socket.on('message', (data) => {
        const event = JSON.parse(data.toString())
        if (event.type !== 'ball') return
        received.push(event)
        if (received.length >= 3) resolve()
      })
    })
    await processDelivery('demo', { batRuns: 3 })
    transport.broadcastMatchEvent('demo', {
      type: 'ball',
      seq: 2,
      matchId: 'demo',
      batRuns: 2,
    })

    await Promise.race([collect, new Promise((resolve) => setTimeout(resolve, 100))])

    expect(received.map((event) => event.seq)).toEqual([1, 2, 3])
    await closeSocket(socket)
  })

  it('closes future cursors explicitly and keeps clients independent', async () => {
    const futureClosed = await new Promise((resolve) => {
      const socket = new WebSocket(`${baseUrl}/ws?matchId=demo&since=900`)
      socket.once('close', (code, reason) => resolve({ code, reason: reason.toString() }))
      socket.once('error', () => {})
    })
    expect(futureClosed).toMatchObject({ code: 1008 })
    expect(futureClosed.reason).toContain('Future cursor')

    const first = await connect('/ws?matchId=demo&since=0')
    await processDelivery('demo', { batRuns: 1 })
    const second = await connect('/ws?matchId=demo&since=1')
    expect(transport.getConnectionCount('demo')).toBe(2)
    await Promise.all([closeSocket(first), closeSocket(second)])
  })

  it('disconnects live delivery gaps without advancing the client state', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')
    await new Promise((resolve) => {
      const handler = (data) => {
        if (JSON.parse(data.toString()).type === 'sync') {
          socket.off('message', handler)
          resolve()
        }
      }
      socket.on('message', handler)
    })

    const closed = new Promise((resolve) => {
      socket.once('close', (code, reason) => resolve({ code, reason: reason.toString() }))
    })
    transport.broadcastMatchEvent('demo', { type: 'ball', matchId: 'demo', seq: 5 })
    await expect(closed).resolves.toMatchObject({ code: 1008 })
  })

  it('disconnects persistently slow replay/live sockets', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')
    await new Promise((resolve) => {
      const handler = (data) => {
        if (JSON.parse(data.toString()).type === 'sync') {
          socket.off('message', handler)
          resolve()
        }
      }
      socket.on('message', handler)
    })
    const serverSocket = [...transport.wss.clients].find((client) =>
      client.readyState === WebSocket.OPEN,
    )
    expect(serverSocket).toBeTruthy()
    Object.defineProperty(serverSocket, 'bufferedAmount', {
      configurable: true,
      get: () => 128 * 1024,
    })
    const closed = new Promise((resolve) => {
      socket.once('close', (code) => resolve(code))
    })

    transport.broadcastMatchEvent('demo', { type: 'ball', matchId: 'demo', seq: 1 })
    transport.broadcastMatchEvent('demo', { type: 'ball', matchId: 'demo', seq: 2 })
    await expect(closed).resolves.toBe(1008)
    await closeSocket(socket)
  })

  it('cleans replay resources immediately when a client closes during replay', async () => {
    await processDelivery('demo', { batRuns: 1 })
    await processDelivery('demo', { batRuns: 2 })
    const socket = await connect('/ws?matchId=demo&since=0')
    await closeSocket(socket)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(transport.getConnectionCount('demo')).toBe(0)
  })

  it('closes the transport and all match rooms cleanly', async () => {
    const socket = await connect('/ws?matchId=demo&since=0')
    await transport.close()
    await new Promise((resolve) => {
      if (socket.readyState === WebSocket.CLOSED) resolve()
      else socket.once('close', resolve)
    })
    expect(transport.getConnectionCount()).toBe(0)
  })

  it('broadcasts match-specific simulator status changes', async () => {
    transport = createWebSocketServer(httpServer)
    const socket = await connect('/ws?matchId=demo&since=0')
    await new Promise((resolve) => {
      const handler = (data) => {
        if (JSON.parse(data.toString()).type === 'sync') {
          socket.off('message', handler)
          resolve()
        }
      }
      socket.on('message', handler)
    })
    const status = nextMessage(socket)
    transport.broadcastMatchEvent('demo', {
      type: 'simulator',
      matchId: 'demo',
      simulator: { running: false, paused: true, pauseReason: 'manual' },
    })
    await expect(status).resolves.toMatchObject({
      type: 'simulator',
      matchId: 'demo',
      simulator: { paused: true, pauseReason: 'manual' },
    })
    await closeSocket(socket)
  })
})
