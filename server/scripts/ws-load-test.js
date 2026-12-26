import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { availableParallelism, cpus, platform, release } from 'node:os'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { Match } from '../models/Match.js'
import { createApp } from '../app.js'
import { createCommentaryWorker } from '../services/commentaryWorker.js'
import { initializeDemoMatch, processDelivery } from '../services/match.service.js'
import { createSimulator } from '../services/simulator.service.js'
import { createWebSocketServer } from '../services/websocket.service.js'
import { startTestDatabase } from '../tests/helpers/testDb.js'

const CLIENTS = 50
const RECONNECTS = 10
const DELIVERIES = 14
const INTERVAL_MS = 2500
const TARGET_MS = 1000
const deadline = AbortSignal.timeout(55_000)
const emergencyExit = setTimeout(() => {
  console.error('Benchmark and cleanup exceeded 65 seconds.')
  process.exit(1)
}, 65_000)

function stats(values) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const percentile = (ratio) => Number(sorted[Math.ceil(sorted.length * ratio) - 1].toFixed(2))
  return { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: percentile(1) }
}

function memory() {
  const { rss, heapUsed } = process.memoryUsage()
  return { rss, heapUsed }
}

async function waitFor(predicate, label, timeout = 3000) {
  const expires = performance.now() + timeout
  while (!predicate()) {
    if (performance.now() >= expires) throw new Error(label)
    await sleep(10, undefined, { signal: deadline })
  }
}

const clients = Array.from({ length: CLIENTS }, () => ({
  balls: new Map(), commentary: 0, last: 0, matchId: 'demo',
}))
const sockets = new Set()
const openedSockets = []
const timings = new Map()
const connectTimes = []
const reconnectTimes = []
const reconnectSyncTimes = []
const counts = { missing: 0, duplicate: 0, outOfOrder: 0, wrongMatch: 0, badCycle: 0,
  badCommentary: 0, badSync: 0, unexpectedClose: 0, socketErrors: 0, recovered: 0,
  overlapInjected: 0, pings: 0 }
const eventLoop = monitorEventLoopDelay({ resolution: 10 })
let database
let server
let transport
let worker
let workerRun
let releaseProvider
let roomProbe
let begin
let persistenceStart
let lastPublished
let peakConnections = 0
let initialConnected = 0
let before
let high
let cpu
let measuredMs
let cleanup
let failure
let live
let endToEnd
let qualification

function observeResources() {
  const current = memory()
  high.rss = Math.max(high.rss, current.rss)
  high.heapUsed = Math.max(high.heapUsed, current.heapUsed)
  peakConnections = Math.max(peakConnections, transport.getConnectionCount())
}

async function connect(client, reconnect = false) {
  assert.ok(sockets.size < CLIENTS)
  const started = performance.now()
  client.synced = false
  const { port } = server.address()
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=${client.matchId}&since=${client.last}`, {
    handshakeTimeout: 3000,
  })
  sockets.add(socket)
  openedSockets.push(socket)
  client.socket = socket
  const handshake = reconnect ? reconnectTimes : connectTimes
  socket.once('open', () => handshake.push(performance.now() - started))
  socket.on('ping', () => { counts.pings += 1 })
  socket.on('error', () => { counts.socketErrors += 1 })
  socket.once('close', () => {
    if (!socket.benchmarkClosing) counts.unexpectedClose += 1
    sockets.delete(socket)
    socket.removeAllListeners()
  })
  socket.on('message', (data) => {
    const received = performance.now()
    const event = JSON.parse(data)
    if (event.matchId !== client.matchId) {
      counts.wrongMatch += 1
      return
    }
    if (event.type === 'sync') {
      if (event.seq !== client.last) counts.badSync += 1
      if (reconnect && !client.synced) reconnectSyncTimes.push(received - started)
      client.synced = true
    } else if (event.type === 'ball') {
      if (client.balls.has(event.seq)) counts.duplicate += 1
      if (event.seq !== client.last + 1) counts.outOfOrder += 1
      client.last = Math.max(client.last, event.seq)
      if (!client.balls.has(event.seq)) client.balls.set(event.seq, { received, cycle: event.cycle })
      if (reconnect && !client.synced) counts.recovered += 1
      if (event.cycle !== (event.seq <= 12 ? 1 : 2)) counts.badCycle += 1
    } else if (event.type === 'commentary') {
      if (event.ballSeq !== 1 || event.cycle !== client.balls.get(event.ballSeq)?.cycle ||
          event.commentaryStatus !== 'completed' || ++client.commentary !== 1) counts.badCommentary += 1
    }
  })
  await waitFor(() => client.synced, `Sync incomplete for ${client.matchId} at ${client.last}`)
  observeResources()
}

async function disconnect(client) {
  const socket = client.socket
  socket.benchmarkClosing = true
  if (socket.readyState === WebSocket.CLOSED) return
  socket.close()
  await waitFor(() => !sockets.has(socket), 'Socket did not close')
}

async function publishDelivery(simulator, seq, scheduled) {
  await sleep(Math.max(0, scheduled - performance.now()), undefined, { signal: deadline })
  begin = performance.now()
  const result = await simulator.simulateOnce()
  assert.equal(result.event.seq, seq)
  const expected = seq >= 9 && seq <= 11 ? clients.slice(RECONNECTS) : clients
  // Continue to report missing deliveries even if a live client misses the one-second target.
  const until = performance.now() + TARGET_MS + 100
  while (expected.some((client) => !client.balls.has(seq)) && performance.now() < until) {
    await sleep(5, undefined, { signal: deadline })
  }
  observeResources()
}

try {
  database = await startTestDatabase({ transactionSupport: true })
  const demo = await initializeDemoMatch({ maxOvers: 1 })
  const { _id, ...fixture } = demo
  await Match.create({ ...fixture, matchId: 'benchmark-other' })
  server = createServer(createApp())
  const upgradeListenersBefore = server.listenerCount('upgrade')
  transport = createWebSocketServer(server, { heartbeatIntervalMs: 1000 })
  const broadcast = transport.broadcastMatchEvent
  transport.broadcastMatchEvent = (matchId, event) => {
    if (matchId === 'demo' && event.type === 'ball') {
      const published = performance.now()
      timings.set(event.seq, { published, persistenceStart, begin })
      lastPublished = event
    }
    return broadcast(matchId, event)
  }
  const listening = once(server, 'listening', { signal: deadline })
  server.listen(0, '127.0.0.1')
  await listening

  before = memory()
  high = { ...before }
  const cpuStart = process.cpuUsage()
  const measuredStart = performance.now()
  eventLoop.enable()
  // Sequential handshakes keep the connection burst bounded and reproducible.
  for (const client of clients) await connect(client)
  initialConnected = transport.getConnectionCount('demo')
  const initialConnectMs = performance.now() - measuredStart

  let providerStarted = false
  const pending = new Promise((resolve) => { releaseProvider = resolve })
  worker = createCommentaryWorker({
    enabled: true, intervalMs: INTERVAL_MS,
    ai: {
      commentaryTarget: () => 1,
      async generateBallCommentary(jobs) {
        providerStarted = true
        await pending
        return new Map(jobs.map(({ seq, lines }) => [seq, lines[0]]))
      },
    },
  })

  let commentaryEnabled = true
  const simulator = createSimulator({
    intervalMs: INTERVAL_MS, randomSource: () => 0,
    deliver(matchId, outcome) {
      persistenceStart = performance.now()
      return processDelivery(matchId, outcome, { commentaryEnabled })
    },
  })
  const scheduledStart = performance.now()
  const reconnecting = clients.slice(0, RECONNECTS)
  for (let seq = 1; seq <= DELIVERIES; seq += 1) {
    if (seq === 9) {
      await Promise.all(reconnecting.map(disconnect))
      assert.equal(transport.getConnectionCount('demo'), CLIENTS - RECONNECTS)
      roomProbe = { matchId: 'benchmark-other', last: 0, balls: new Map(), commentary: 0 }
      await connect(roomProbe)
      await processDelivery(roomProbe.matchId, { batRuns: 0 }, { commentaryEnabled: false })
      await waitFor(() => roomProbe.balls.has(1), 'Other room did not receive its committed delivery')
    }
    if (seq === 12) {
      await disconnect(roomProbe)
      const repeatCommitted = (socket) => {
        assert.equal(socket.replaying, true)
        // Inject one previously committed event into the normal live path during
        // each handshake. Persisted replay also contains this sequence.
        broadcast('demo', lastPublished)
        counts.overlapInjected += 1
      }
      transport.wss.on('connection', repeatCommitted)
      try {
        for (const client of reconnecting) await connect(client, true)
      } finally {
        transport.wss.off('connection', repeatCommitted)
      }
    }
    await publishDelivery(simulator, seq, scheduledStart + (seq - 1) * INTERVAL_MS)
    if (seq === 1) {
      commentaryEnabled = false
      workerRun = worker.runOnce(deadline)
      await waitFor(() => providerStarted, 'Mock commentary provider did not start')
    }
    if (seq === 2) {
      releaseProvider()
      await workerRun
      await waitFor(() => clients.every((client) => client.commentary === 1), 'Commentary did not reach all clients')
    }
  }
  assert.equal(roomProbe.balls.size, 1)
  measuredMs = performance.now() - measuredStart
  cpu = process.cpuUsage(cpuStart)
  eventLoop.disable()
  live = []
  endToEnd = []
  for (const [index, client] of clients.entries()) {
    for (let seq = 1; seq <= DELIVERIES; seq += 1) {
      const receipt = client.balls.get(seq)
      if (!receipt) counts.missing += 1
      else if (!(index < RECONNECTS && seq >= 9 && seq <= 11)) {
        const timing = timings.get(seq)
        live.push(receipt.received - timing.published)
        endToEnd.push(receipt.received - timing.begin)
      }
    }
  }
  qualification = { initialConnectMs, otherRoomDeliveries: roomProbe.balls.size,
    expectedLive: CLIENTS * DELIVERIES - RECONNECTS * 3,
    withinTarget: live.filter((latency) => latency <= TARGET_MS).length }
  qualification.targetCompliancePercent = 100 * qualification.withinTarget / qualification.expectedLive
  cleanup = { upgradeListenersBefore, before: transport.getConnectionCount() }
} catch (error) {
  failure = error
} finally {
  eventLoop.disable()
  releaseProvider?.()
  try {
    await workerRun?.catch(() => {})
    await worker?.stop()
    const remaining = [...sockets]
    for (const socket of remaining) {
      socket.benchmarkClosing = true
      socket.terminate()
    }
    // Give close callbacks a separate cleanup budget if the run deadline expired.
    for (let attempt = 0; sockets.size && attempt < 100; attempt += 1) await sleep(10)
    if (transport) await transport.close()
    if (server?.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    await database?.stop()
    cleanup = { ...cleanup, serverSockets: transport?.wss.clients.size,
      roomConnections: transport?.getConnectionCount(), clientSockets: sockets.size,
    retainedClientListeners: openedSockets.reduce((sum, socket) =>
        sum + socket.eventNames().reduce((total, event) => total + socket.listenerCount(event), 0), 0),
      upgradeListenersAfter: server?.listenerCount('upgrade'), httpListening: server?.listening }
  } catch (error) {
    failure ??= error
  } finally {
    clearTimeout(emergencyExit)
  }
}

const operations = [...timings.values()]
const publishGaps = operations.slice(1).map((timing, i) => timing.published - operations[i].published)
console.log(JSON.stringify({
  environment: { node: process.version, os: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model, availableParallelism: availableParallelism() },
  configuredClients: CLIENTS, initialConnected, peakConnections,
  initialHandshakeMs: stats(connectTimes.slice(0, CLIENTS)),
  reconnectHandshakeMs: stats(reconnectTimes), reconnectSyncMs: stats(reconnectSyncTimes),
  reconnects: reconnectSyncTimes.length,
  committedDemoDeliveries: operations.length, expectedDeliveries: CLIENTS * DELIVERIES,
  receivedDeliveries: clients.reduce((sum, client) => sum + client.balls.size, 0),
  commentaryDeliveries: clients.reduce((sum, client) => sum + client.commentary, 0),
  ...qualification, liveSamples: live?.length,
  latencyMs: { postCommitToReceipt: stats(live ?? []), simulatorCallToReceipt: stats(endToEnd ?? []),
    transactionAndMatchCompute: stats(operations.map((t) => t.published - t.persistenceStart)),
    publicationGap: stats(publishGaps) },
  integrity: counts, durationMs: measuredMs, cpuMicroseconds: cpu,
  eventLoopDelayMs: { p50: eventLoop.percentile(50) / 1e6, p95: eventLoop.percentile(95) / 1e6,
    p99: eventLoop.percentile(99) / 1e6, max: eventLoop.max / 1e6 },
  memoryBytes: { before, sampledPeak: high, after: memory() }, cleanup,
  failure: failure?.message,
}, null, 2))

if (failure || initialConnected !== CLIENTS || peakConnections !== CLIENTS ||
    operations.length !== DELIVERIES || qualification?.withinTarget !== qualification?.expectedLive ||
    counts.recovered !== RECONNECTS * 3 || counts.overlapInjected !== RECONNECTS ||
    reconnectSyncTimes.length !== RECONNECTS || counts.pings === 0 ||
    ['missing', 'duplicate', 'outOfOrder', 'wrongMatch', 'badCycle', 'badCommentary', 'badSync',
      'unexpectedClose', 'socketErrors'].some((name) => counts[name] !== 0) ||
    publishGaps.some((gap) => gap > 3000) ||
    cleanup?.serverSockets !== 0 || cleanup.roomConnections !== 0 || cleanup.clientSockets !== 0 ||
    cleanup.retainedClientListeners !== 0 || cleanup.upgradeListenersBefore !== cleanup.upgradeListenersAfter ||
    cleanup.httpListening !== false) process.exitCode = 1
