import { errorDiagnostic } from '../utils/errorDiagnostic.js'
import { WebSocket, WebSocketServer } from 'ws'
import { env } from '../config/env.js'
import { Match } from '../models/Match.js'
import { matchIdSchema } from '../validators/match.validator.js'
import { readArchivedAndLiveBallsAfterPage } from './ballArchive.service.js'
import { getPredictionWindow } from './prediction.service.js'
import { publicCommentary } from './commentaryFacts.js'

const OPEN = WebSocket.OPEN
const REPLAY_BATCH_SIZE = 500
const MAX_PENDING_EVENTS = 2000
const MAX_BUFFERED_AMOUNT = 64 * 1024

let activeTransport = null

function normalizeOrigin(origin) {
  return typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : origin
}

function publicBallEvent(ball) {
  return {
    type: 'ball',
    matchId: ball.matchId,
    seq: ball.seq,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.over,
    deliveryInOver: ball.deliveryInOver,
    batRuns: ball.batRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    dismissalType: ball.dismissalType,
    isLegal: ball.isLegal,
    batter: ball.batter,
    bowler: ball.bowler,
    scoreAfter: ball.scoreAfter,
    ...publicCommentary(ball),
    publishedAtMs: ball.createdAt instanceof Date
      ? ball.createdAt.getTime()
      : typeof ball.createdAt === 'number'
        ? ball.createdAt
        : null,
  }
}

function parseConnectionUrl(requestUrl) {
  const url = new URL(requestUrl, 'http://localhost')
  if (url.pathname !== '/ws') return { valid: false, reason: 'WEBSOCKET_PATH_INVALID' }

  const matchIds = url.searchParams.getAll('matchId')
  const sinceValues = url.searchParams.getAll('since')
  if (matchIds.length !== 1) return { valid: false, reason: 'MATCH_ID_REQUIRED' }
  if (sinceValues.length > 1) return { valid: false, reason: 'SINCE_INVALID' }

  let matchId
  try {
    matchId = matchIdSchema.parse(matchIds[0])
  } catch {
    return { valid: false, reason: 'MATCH_ID_INVALID' }
  }

  const sinceText = sinceValues[0] ?? '0'
  if (!/^(0|[1-9]\d*)$/.test(sinceText)) return { valid: false, reason: 'SINCE_INVALID' }
  const since = Number(sinceText)
  if (!Number.isSafeInteger(since) || since < 0) return { valid: false, reason: 'SINCE_INVALID' }

  return { valid: true, matchId, since }
}

export function createWebSocketServer(httpServer, {
  allowedOrigins = env.clientUrls,
  isReady = () => true,
  matchLookup = (matchId) => Match.findOne({ matchId }).lean(),
  heartbeatIntervalMs = 30_000,
  backpressureBytes = 64 * 1024,
  logger = console,
} = {}) {
  if (!httpServer || typeof httpServer.on !== 'function') {
    throw new TypeError('An HTTP server is required for WebSocket transport.')
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const connectionsByMatch = new Map()
  const permittedOrigins = new Set(allowedOrigins.map(normalizeOrigin).filter(Boolean))
  const heartbeat = setInterval(() => {
    for (const sockets of connectionsByMatch.values()) {
      for (const socket of sockets) {
        if (socket.isAlive === false) {
          socket.terminate()
          continue
        }
        socket.isAlive = false
        if (socket.readyState === OPEN) {
          try {
            socket.ping()
          } catch (error) {
            logger.error?.('[websocket] Ping failed.', errorDiagnostic(error))
            socket.terminate()
          }
        }
      }
    }
  }, heartbeatIntervalMs)
  if (typeof heartbeat.unref === 'function') heartbeat.unref()

  function register(matchId, socket) {
    let sockets = connectionsByMatch.get(matchId)
    if (!sockets) {
      sockets = new Set()
      connectionsByMatch.set(matchId, sockets)
    }
    sockets.add(socket)
  }

  function unregister(matchId, socket) {
    const sockets = connectionsByMatch.get(matchId)
    if (!sockets) return
    sockets.delete(socket)
    if (sockets.size === 0) connectionsByMatch.delete(matchId)
  }

  function closeSocket(socket, code, reason) {
    socket.replayClosed = true
    if (socket.readyState === OPEN) socket.close(code, reason)
    else if (socket.readyState !== WebSocket.CLOSED) socket.terminate()
  }

  function broadcastMatchEvent(matchId, event) {
    const normalizedMatchId = matchIdSchema.parse(matchId)
    const sockets = connectionsByMatch.get(normalizedMatchId)
    if (!sockets || sockets.size === 0) return 0

    let payload
    try {
      payload = JSON.stringify(event)
    } catch (error) {
      logger.error?.('[websocket] Event serialization failed.', errorDiagnostic(error))
      return 0
    }

    let sent = 0
    for (const socket of sockets) {
      if (socket.readyState !== OPEN) {
        unregister(normalizedMatchId, socket)
        continue
      }
      try {
        if (event?.type === 'commentary' && socket.replaying) {
          if (socket.pendingCommentary.size < 60) socket.pendingCommentary.set(event.ballSeq, event)
          continue
        }
        if (event?.type === 'chat' || event?.type === 'commentary') {
          if (socket.bufferedAmount <= backpressureBytes) {
            socket.send(payload)
            sent += 1
          }
          continue
        }
        if (socket.replaying) {
          if (event?.type === 'simulator') {
            if (socket.pendingEvents.size >= MAX_PENDING_EVENTS) {
              closeSocket(socket, 1008, 'Replay buffer limit reached')
              continue
            }
            socket.pendingEvents.set(
              `simulator:${Date.now()}:${Math.random()}`,
              event,
            )
            continue
          }
          if (!Number.isSafeInteger(event?.seq) || event.seq <= socket.since) continue
          if (socket.pendingEvents.size >= MAX_PENDING_EVENTS) {
            closeSocket(socket, 1008, 'Replay buffer limit reached')
            continue
          }
          socket.pendingEvents.set(event.seq, event)
          continue
        }
        if (event?.type !== 'ball') {
          socket.send(payload)
          sent += 1
          continue
        }
        if (!Number.isSafeInteger(event?.seq) || event.seq <= socket.latestDelivered) continue
        if (event.seq !== socket.latestDelivered + 1) {
          closeSocket(socket, 1008, 'Missing live sequence')
          continue
        }
        socket.send(payload)
        sent += 1
        socket.latestDelivered = event.seq
        if (socket.bufferedAmount > backpressureBytes) {
          socket.slowClientMisses = (socket.slowClientMisses ?? 0) + 1
          if (socket.slowClientMisses >= 2) closeSocket(socket, 1008, 'Slow client')
        } else {
          socket.slowClientMisses = 0
        }
      } catch (error) {
        logger.error?.('[websocket] Failed to send a match event.', errorDiagnostic(error))
        socket.terminate()
      }
    }
    return sent
  }

  async function handleUpgrade(request, socket, head) {
    let requestUrl
    let parsed
    try {
      requestUrl = request.url
      parsed = parseConnectionUrl(requestUrl)
    } catch {
      parsed = { valid: false, reason: 'WEBSOCKET_PATH_INVALID' }
    }

    if (!parsed.valid) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }

    const origin = normalizeOrigin(request.headers.origin)
    if (origin) {
      if (!permittedOrigins.has(origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
    }

    try {
      if (!isReady()) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
      const match = await matchLookup(parsed.matchId)
      if (!match) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
    } catch (error) {
      logger.error?.('[websocket] Match lookup failed during upgrade.', errorDiagnostic(error))
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }

    wss.handleUpgrade(request, socket, head, (client) => {
      wss.emit('connection', client, request)
    })
  }

  const upgradeHandler = (request, socket, head) => {
    let pathname
    try {
      pathname = new URL(request.url, 'http://localhost').pathname
    } catch {
      pathname = null
    }
    if (pathname !== '/ws') {
      socket.destroy()
      return
    }
    void handleUpgrade(request, socket, head)
  }
  httpServer.on('upgrade', upgradeHandler)

  wss.on('connection', (socket, request) => {
    const parsed = parseConnectionUrl(request.url)
    if (!parsed.valid) {
      closeSocket(socket, 1008, 'Malformed WebSocket parameters')
      return
    }

    socket.isAlive = true
    socket.slowClientMisses = 0
    socket.matchId = parsed.matchId
    socket.since = parsed.since
    socket.latestDelivered = parsed.since
    socket.pendingEvents = new Map()
    socket.pendingCommentary = new Map()
    socket.replaying = true
    socket.replayClosed = false
    register(parsed.matchId, socket)

    socket.on('pong', () => {
      socket.isAlive = true
    })
    socket.on('close', () => {
      socket.replayClosed = true
      socket.pendingEvents?.clear()
      socket.pendingCommentary?.clear()
      unregister(parsed.matchId, socket)
    })
    socket.on('error', (error) => {
      logger.error?.(`[websocket] Client error for match ${parsed.matchId}.`, errorDiagnostic(error))
      socket.terminate()
    })

    void (async () => {
      try {
        const match = await Match.findOne({ matchId: parsed.matchId })
          .select({ matchId: 1, lastSeq: 1 })
          .lean()
        if (!match) {
          closeSocket(socket, 1008, 'Match unavailable')
          return
        }
        if (socket.readyState !== OPEN) return
        if (parsed.since > match.lastSeq) {
          closeSocket(socket, 1008, 'Future cursor unavailable')
          return
        }

        let cursor = parsed.since
        const boundary = match.lastSeq
        while (socket.readyState === OPEN && !socket.replayClosed && cursor < boundary) {
          const page = await readArchivedAndLiveBallsAfterPage(
            parsed.matchId,
            cursor,
            REPLAY_BATCH_SIZE,
            boundary,
          )
          if (socket.readyState !== OPEN || socket.replayClosed) return
          if (page.length === 0) {
            closeSocket(socket, 1008, 'Historical replay unavailable')
            return
          }

          for (const ball of page) {
            if (ball.seq <= socket.latestDelivered) continue
            if (ball.seq !== socket.latestDelivered + 1) {
              closeSocket(socket, 1008, 'Historical replay sequence gap')
              return
            }

            const event = publicBallEvent(ball)
            if (socket.bufferedAmount > MAX_BUFFERED_AMOUNT) {
              socket.slowClientMisses = (socket.slowClientMisses ?? 0) + 1
              if (socket.slowClientMisses >= 2) {
                closeSocket(socket, 1008, 'Slow client')
                return
              }
            } else {
              socket.slowClientMisses = 0
            }
            socket.send(JSON.stringify(event))
            socket.latestDelivered = ball.seq
            cursor = ball.seq
          }
        }

        if (socket.readyState !== OPEN || socket.replayClosed) return
        if (cursor !== boundary) {
          closeSocket(socket, 1008, 'Historical replay incomplete')
          return
        }

        const pending = [...socket.pendingEvents.values()]
          .filter((event) => event.type === 'simulator' || event.seq > socket.latestDelivered)
          .sort((left, right) => {
            if (left.type === 'simulator') return -1
            if (right.type === 'simulator') return 1
            return left.seq - right.seq
          })
        socket.pendingEvents.clear()
        for (const event of pending) {
          if (socket.readyState !== OPEN) return
          if (event.seq <= socket.latestDelivered) continue
          if (event.type !== 'ball') {
            socket.send(JSON.stringify(event))
            continue
          }
          if (event.seq !== socket.latestDelivered + 1) {
            closeSocket(socket, 1008, 'Missing buffered sequence')
            return
          }
          socket.send(JSON.stringify(event))
          socket.latestDelivered = event.seq
          if (socket.bufferedAmount > backpressureBytes) {
            socket.slowClientMisses = (socket.slowClientMisses ?? 0) + 1
            if (socket.slowClientMisses >= 2) {
              closeSocket(socket, 1008, 'Slow client')
              return
            }
          }
        }

        socket.replaying = false
        if (socket.readyState !== OPEN) return
        const currentMatch = await Match.findOne({ matchId: parsed.matchId })
          .select({
            matchId: 1,
            cycle: 1,
            innings: 1,
            status: 1,
            legalBalls: 1,
            wickets: 1,
            deliveryAttempts: 1,
            maxOvers: 1,
          })
          .lean()
        if (!currentMatch) {
          closeSocket(socket, 1008, 'Match unavailable')
          return
        }
        socket.send(JSON.stringify({
          type: 'sync',
          matchId: parsed.matchId,
          seq: socket.latestDelivered,
          predictionWindow: getPredictionWindow(currentMatch),
        }))
        for (const event of socket.pendingCommentary.values()) {
          if (socket.readyState !== OPEN || socket.bufferedAmount > backpressureBytes) break
          socket.send(JSON.stringify(event))
        }
        socket.pendingCommentary.clear()
      } catch (error) {
        logger.error?.(`[websocket] Replay failed for match ${parsed.matchId}.`, errorDiagnostic(error))
        closeSocket(socket, 1011, 'Replay unavailable')
      }
    })()
  })

  const transport = {
    wss,
    broadcastMatchEvent,
    getConnectionCount(matchId) {
      const prune = (sockets) => {
        for (const socket of sockets) {
          if (socket.readyState !== OPEN) sockets.delete(socket)
        }
        return sockets
      }
      if (matchId) {
        const sockets = prune(connectionsByMatch.get(matchIdSchema.parse(matchId)) ?? new Set())
        if (sockets.size === 0) connectionsByMatch.delete(matchIdSchema.parse(matchId))
        return sockets.size
      }
      let total = 0
      for (const [currentMatchId, sockets] of connectionsByMatch) {
        prune(sockets)
        if (sockets.size === 0) connectionsByMatch.delete(currentMatchId)
        total += sockets.size
      }
      return total
    },
    close() {
      clearInterval(heartbeat)
      httpServer.removeListener('upgrade', upgradeHandler)
      for (const sockets of connectionsByMatch.values()) {
        for (const socket of sockets) closeSocket(socket, 1001, 'Server shutting down')
      }
      connectionsByMatch.clear()
      if (activeTransport === transport) activeTransport = null
      return new Promise((resolve) => {
        wss.close(() => resolve())
      })
    },
  }

  activeTransport = transport
  return transport
}

export function broadcastMatchEvent(matchId, event) {
  return activeTransport?.broadcastMatchEvent(matchId, event) ?? 0
}
