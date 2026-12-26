import { errorDiagnostic } from './utils/errorDiagnostic.js'
import http from 'node:http'
import { once } from 'node:events'
import mongoose from 'mongoose'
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
let closing = false
let initialized = false
const startupController = new AbortController()
const isReady = () => initialized && !closing && mongoose.connection.readyState === 1
const app = createApp({ ai, moderateChat: ai.moderateChat, commentaryStatus: commentary.status, isReady })

// HTTP and the native WebSocket transport share the same listening server.
export const server = http.createServer(app)
export const webSocketTransport = createWebSocketServer(server, { isReady })

let database = null
let archiveService = null
let startupStage = 'database connection'

async function start() {
  database = await connectDatabase()
  if (closing) return
  startupStage = 'transaction support'
  await assertTransactionSupport()
  if (closing) return
  startupStage = 'demo match initialization'
  const demo = await initializeDemoMatch()
  if (closing) return
  startupStage = 'prediction recovery'
  const recoveredPredictions = await recoverPendingPredictionSettlements()
  if (closing) return
  if (recoveredPredictions.settledCount > 0 || recoveredPredictions.voidedCount > 0) {
    console.log(
      `[predictions] Recovered ${recoveredPredictions.settledCount} settlements and voided ${recoveredPredictions.voidedCount} incomplete predictions.`,
    )
  }
  const listenOptions = { port: env.port, ...(env.isProduction && { host: '0.0.0.0' }) }
  startupStage = 'HTTP listen'
  const listening = once(server, 'listening', { signal: startupController.signal })
  server.listen(listenOptions)
  await listening
  if (closing) return
  startupStage = 'worker startup'
  archiveService = startBallArchiveService()
  commentary.start()
  if (simulator.start({ restoreManualPause: demo.simulatorManuallyPaused })) {
    const state = simulator.status()
    console.log(
      `[simulator] Demo delivery loop ${state.paused ? `paused (${state.pauseReason})` : 'enabled'} (${env.simulatorIntervalMs} ms interval).`,
    )
  }
  if (env.ballArchiveEnabled) {
    console.log(`[archive] Completed-cycle ball archival enabled (${env.ballRetentionHours} hour retention).`)
  }

  initialized = true
  console.log(`[server] Krikbuzz Live API listening on port ${env.port} (${env.nodeEnv}).`)
}

async function shutdown(signal, exitCode = 0) {
  if (closing) return
  closing = true
  startupController.abort()
  console.log(`[server] ${signal} received. Shutting down gracefully.`)

  const forceExit = setTimeout(() => {
    console.error('[server] Graceful shutdown timed out. Forcing exit.')
    process.exit(1)
  }, 10_000)
  forceExit.unref()

  // Stop scheduling work before draining requests or waiting for socket close handshakes.
  const stoppingSimulator = simulator.stop()
  const stoppingCommentary = commentary.stop()
  const stoppingArchive = archiveService?.stop()
  const closingSockets = webSocketTransport.close()
  const closingHttp = new Promise((resolve) => {
    server.close(resolve)
    server.closeIdleConnections?.()
  })
  const completed = await Promise.allSettled([
    stoppingSimulator, stoppingCommentary, stoppingArchive, closingSockets, closingHttp, startup,
  ])
  if (completed.some(({ status, reason }) => status === 'rejected' && reason?.code !== 'ABORT_ERR')) exitCode = 1

  try {
    await database?.close()
  } catch (error) {
    console.error('[server] Database shutdown failed.', errorDiagnostic(error))
    exitCode = 1
  }

  clearTimeout(forceExit)
  process.exit(exitCode)
}

function startFailed(error) {
  if (closing) return
  console.error(`[server] Startup failed during ${startupStage}.`, errorDiagnostic(error))
  void shutdown('Startup failure', 1)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
server.once('error', startFailed)

const startup = start()
void startup.catch(startFailed)
