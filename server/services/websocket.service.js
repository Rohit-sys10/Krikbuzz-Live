import { WebSocket, WebSocketServer } from 'ws'
import { env } from '../config/env.js'
import { Match } from '../models/Match.js'
import { matchIdSchema } from '../validators/match.validator.js'

const OPEN = WebSocket.OPEN

let activeTransport = null

function normalizeOrigin(origin) {
  return typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : origin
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
  matchLookup = (matchId) => Match.findOne({ matchId }).lean(),
  heartbeatIntervalMs = 30_000,
  backpressureBytes = 64 * 1024,
  logger = console,
} = {}) {
  if (!httpServer || typeof httpServer.on !== 'function') {
    throw new TypeError('An HTTP server is required for WebSocket transport.')
  }

  const wss = new WebSocketServer({ noServer: true })
  const connectionsByMatch = new Map()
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
            logger.error?.('[websocket] Ping failed.', error)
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
      logger.error?.('[websocket] Event serialization failed.', error)
      return 0
    }

    let sent = 0
    for (const socket of sockets) {
      if (socket.readyState !== OPEN) {
        unregister(normalizedMatchId, socket)
        continue
      }
      try {
        socket.send(payload)
        sent += 1
        if (socket.bufferedAmount > backpressureBytes) {
          socket.slowClientMisses = (socket.slowClientMisses ?? 0) + 1
          if (socket.slowClientMisses >= 2) closeSocket(socket, 1008, 'Slow client')
        } else {
          socket.slowClientMisses = 0
        }
      } catch (error) {
        logger.error?.('[websocket] Failed to send a match event.', error)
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
      const permitted = new Set(allowedOrigins.map(normalizeOrigin).filter(Boolean))
      if (!permitted.has(origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
    }

    try {
      const match = await matchLookup(parsed.matchId)
      if (!match) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
    } catch (error) {
      logger.error?.('[websocket] Match lookup failed during upgrade.', error)
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }

    wss.handleUpgrade(request, socket, head, (client) => {
      wss.emit('connection', client, request)
    })
  }

  httpServer.on('upgrade', (request, socket, head) => {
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
  })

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
    register(parsed.matchId, socket)

    socket.on('pong', () => {
      socket.isAlive = true
    })
    socket.on('close', () => unregister(parsed.matchId, socket))
    socket.on('error', (error) => {
      logger.error?.(`[websocket] Client error for match ${parsed.matchId}.`, error)
      socket.terminate()
    })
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
