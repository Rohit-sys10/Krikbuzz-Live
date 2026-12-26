import { WebSocket } from 'ws'

const HTTP_BASE = (process.env.API_TEST_URL ?? 'http://127.0.0.1:5000/api').replace(/\/+$/, '')
const WS_BASE = process.env.WS_TEST_URL ?? 'ws://127.0.0.1:5000/ws'
const CLIENT_COUNT = 50
const RECONNECT_COUNT = 10
const OBSERVE_DELIVERIES = 8
const TEST_TIMEOUT_MS = 45_000

function percentile(values, ratio) {
  if (values.length === 0) return null
  const ordered = [...values].sort((left, right) => left - right)
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * ratio) - 1)]
}

function latencyStats(values) {
  if (values.length === 0) return { min: null, average: null, p95: null, p99: null, max: null }
  return {
    min: Math.min(...values),
    average: Number((values.reduce((total, value) => total + value, 0) / values.length).toFixed(2)),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99),
    max: Math.max(...values),
  }
}

async function fetchJson(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`)
  return response.json()
}

function connectionUrl(since) {
  const separator = WS_BASE.includes('?') ? '&' : '?'
  return `${WS_BASE}${separator}matchId=demo&since=${since}`
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function main() {
  if (process.env.WS_LOAD_TEST !== 'true') {
    throw new Error('Set WS_LOAD_TEST=true to run the explicit local/authorized WebSocket load test.')
  }
  if (!/^wss?:\/\//i.test(WS_BASE)) throw new Error('WS_TEST_URL must use ws:// or wss://.')

  const matches = await fetchJson(`${HTTP_BASE}/matches`)
  const match = matches.matches.find((candidate) => candidate.matchId === 'demo')
  if (!match) throw new Error('The demo match was not available.')
  const knownSequence = match.lastSeq

  const clients = []
  const latencies = []
  const replayTimes = []
  let replayedDeliveries = 0
  let invalidSyncCursors = 0
  async function openClient(index, since, previous) {
    return new Promise((resolve, reject) => {
      const openedAt = performance.now()
      const socket = new WebSocket(connectionUrl(since))
      const state = {
        index,
        socket,
        lastSeq: since,
        sequences: previous?.sequences ?? new Set(),
        duplicates: previous?.duplicates ?? 0,
        outOfOrder: previous?.outOfOrder ?? 0,
        missing: [],
        synchronized: false,
      }
      socket.on('message', (data) => {
        const event = JSON.parse(data.toString())
        if (event.type === 'sync') {
          if (!state.syncResolve) return
          if (event.seq !== state.lastSeq) invalidSyncCursors += 1
          state.synchronized = true
          if (previous) replayTimes.push(performance.now() - openedAt)
          state.syncResolve()
          state.syncResolve = null
          return
        }
        if (event.type !== 'ball' || !Number.isSafeInteger(event.seq)) return
        if (previous && !state.synchronized) replayedDeliveries += 1
        if (state.sequences.has(event.seq)) state.duplicates += 1
        else state.sequences.add(event.seq)
        if (event.seq < state.lastSeq) state.outOfOrder += 1
        state.lastSeq = Math.max(state.lastSeq, event.seq)
        if (state.synchronized && Number.isSafeInteger(event.publishedAtMs)) {
          const latency = Math.max(0, Date.now() - event.publishedAtMs)
          latencies.push(latency)
        }
      })
      socket.on('error', reject)
      socket.on('close', () => {
        if (!state.closedByTest) {
          state.unexpectedClose = true
        }
      })
      state.syncPromise = new Promise((resolveSync) => {
        state.syncResolve = resolveSync
        socket.once('open', () => resolve(state))
      })
      state.waitForSync = () => state.syncPromise
    })
  }

  for (let index = 0; index < CLIENT_COUNT; index += 1) {
    clients.push(await openClient(index, knownSequence))
  }
  await Promise.all(clients.map((client) => client.waitForSync()))

  async function waitForSequence(target) {
    for (;;) {
      const latest = await fetchJson(`${HTTP_BASE}/matches`)
      const sequence = latest.matches.find((candidate) => candidate.matchId === 'demo')?.lastSeq
      if (sequence >= target) return sequence
      await sleep(250)
    }
  }

  await waitForSequence(knownSequence + OBSERVE_DELIVERIES)
  while (clients.some((client) => client.lastSeq < knownSequence + OBSERVE_DELIVERIES)) await sleep(25)

  const reconnectClients = clients.slice(0, RECONNECT_COUNT)
  for (const client of reconnectClients) {
    client.closedByTest = true
    client.socket.close(1000, 'Load-test reconnection')
  }
  await new Promise((resolve) => setTimeout(resolve, 300))

  await waitForSequence(Math.max(...reconnectClients.map((client) => client.lastSeq)) + 3)

  for (const client of reconnectClients) {
    const reconnected = await openClient(client.index, client.lastSeq, client)
    clients[client.index] = reconnected
  }
  await Promise.all(reconnectClients.map((client) => clients[client.index].waitForSync()))
  await sleep(1500)

  const finalSequence = await waitForSequence(knownSequence + OBSERVE_DELIVERIES + 4)
  while (clients.some((client) => client.lastSeq < finalSequence)) await sleep(25)
  const expectedSequences = []
  for (let seq = knownSequence + 1; seq <= finalSequence; seq += 1) expectedSequences.push(seq)

  let missingTotal = 0
  let duplicateTotal = 0
  let outOfOrderTotal = 0
  for (const client of clients) {
    for (const seq of expectedSequences) {
      if (!client.sequences.has(seq)) client.missing.push(seq)
    }
    missingTotal += client.missing.length
    duplicateTotal += client.duplicates
    outOfOrderTotal += client.outOfOrder
  }

  for (const client of clients) {
    client.closedByTest = true
    client.socket.close(1000, 'Load-test complete')
  }
  await sleep(300)

  const stats = latencyStats(latencies)
  const violations = latencies.filter((latency) => latency > 1000).length
  const unexpectedCloses = clients.filter((client) => client.unexpectedClose).length +
    reconnectClients.filter((client) => client.unexpectedClose).length
  console.log(JSON.stringify({
    configuredEndpoint: WS_BASE,
    clientCount: CLIENT_COUNT,
    reconnectCount: RECONNECT_COUNT,
    knownSequence,
    finalSequence,
    expectedDeliveryCount: expectedSequences.length,
    latencySamples: latencies.length,
    latencyMs: stats,
    latencyViolationsOver1000ms: violations,
    missingDeliveries: missingTotal,
    duplicateDeliveries: duplicateTotal,
    outOfOrderEvents: outOfOrderTotal,
    unexpectedCloses,
    completedReconnects: replayTimes.length,
    replayedDeliveries,
    maxReconnectSyncMs: Number(Math.max(...replayTimes).toFixed(2)),
    invalidSyncCursors,
  }, null, 2))

  if (missingTotal || duplicateTotal || outOfOrderTotal || violations || unexpectedCloses || invalidSyncCursors || !latencies.length) {
    process.exitCode = 1
  }
}

const deadline = setTimeout(() => {
  console.error(`WebSocket load test exceeded ${TEST_TIMEOUT_MS} ms.`)
  process.exit(1)
}, TEST_TIMEOUT_MS)
main().catch((error) => {
  console.error(error.message)
  process.exit(1)
}).finally(() => clearTimeout(deadline))
