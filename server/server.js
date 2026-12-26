import { errorDiagnostic } from './utils/errorDiagnostic.js'
import http from 'node:http'
import { createApp } from './app.js'
import { env } from './config/env.js'
import { readAiConfig } from './config/ai.js'
import { connectDatabase } from './config/db.js'
import { assertTransactionSupport, initializeDemoMatch } from './services/match.service.js'
import { simulator } from './services/simulator.service.js'
import { startBallArchiveService } from './services/ballArchive.service.js'
import { createWebSocketServer } from './services/websocket.service.js'
import { recoverPendingPredictionSettlements } from './services/prediction.service.js'
import { createAiService } from './services/ai.service.js'
import { createCommentaryWorker } from './services/commentaryWorker.js'

const ai = createAiService(readAiConfig(process.env), {
  onProviderFailure: ({ provider, purpose, code, status }) => {
    console.warn(`[ai] ${provider}/${purpose} ${code}${status ? ` (HTTP ${status})` : ''}`)
  },
})
const commentary = createCommentaryWorker({
  ai, enabled: env.ballCommentaryEnabled, intervalMs: env.simulatorIntervalMs,
})
const app = createApp({ ai, moderateChat: ai.moderateChat, commentaryStatus: commentary.status })

// The HTTP server is created separately from Express so the future WebSocket
// server (/ws?matchId=demo&since=sequence) can attach to this same instance.
export const server = http.createServer(app)
export const webSocketTransport = createWebSocketServer(server)

let database = null
let closing = false
let archiveService = null

async function start() {
  database = await connectDatabase()
  await assertTransactionSupport()
  await initializeDemoMatch()
  const recoveredPredictions = await recoverPendingPredictionSettlements()
  if (recoveredPredictions.settledCount > 0 || recoveredPredictions.voidedCount > 0) {
    console.log(
      `[predictions] Recovered ${recoveredPredictions.settledCount} settlements and voided ${recoveredPredictions.voidedCount} incomplete predictions.`,
    )
  }
  archiveService = startBallArchiveService()
  commentary.start()
  if (simulator.start()) {
    const state = simulator.status()
    console.log(
      `[simulator] Demo delivery loop ${state.paused ? `paused (${state.pauseReason})` : 'enabled'} (${env.simulatorIntervalMs} ms interval).`,
    )
  }
  if (env.ballArchiveEnabled) {
    console.log(`[archive] Completed-cycle ball archival enabled (${env.ballRetentionHours} hour retention).`)
  }

  server.listen(env.port, () => {
    console.log(`[server] Krikbuzz Live API listening on http://localhost:${env.port} (${env.nodeEnv})`)
    console.log(`[server] Health check: http://localhost:${env.port}/api/health`)
  })
}

async function shutdown(signal) {
  if (closing) return
  closing = true
  console.log(`[server] ${signal} received. Shutting down gracefully.`)

  const forceExit = setTimeout(() => {
    console.error('[server] Graceful shutdown timed out. Forcing exit.')
    process.exit(1)
  }, 10_000)
  forceExit.unref()

  const stoppingCommentary = commentary.stop()
  await webSocketTransport.close()
  await new Promise((resolve) => {
    server.close(resolve)
    server.closeIdleConnections?.()
  })

  await simulator.stop()
  await archiveService?.stop()
  await stoppingCommentary

  if (database) {
    await database.close()
  }

  clearTimeout(forceExit)
  process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

start().catch((error) => {
  console.error('[server] Failed to start.', errorDiagnostic(error))
  process.exit(1)
})
