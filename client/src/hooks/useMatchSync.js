import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { fetchBallsAfter, fetchBallsBefore, fetchMatches, registerMatchViewer } from '../services/matchApi.js'
import { createMatchWebSocket } from '../services/matchWebSocket.js'
import { buildMatchWebSocketUrl } from '../services/matchApi.js'
import { MAX_RECENT_BALLS, useMatchStore } from '../stores/matchStore.js'
import { useChatStore } from '../stores/chatStore.js'
import { getApiErrorMessage } from '../utils/format.js'

const INITIAL_RETRY_DELAY_MS = 500
const MAX_RETRY_DELAY_MS = 15_000
const VIEWER_ID = globalThis.crypto?.randomUUID?.() ??
  `viewer-${Date.now()}-${Math.random().toString(36).slice(2)}`

export function useMatchSync() {
  const activeMatchId = useMatchStore((state) => state.activeMatchId)
  const retryToken = useMatchStore((state) => state.retryToken)
  const { pathname } = useLocation()
  const tracksViewer = pathname === '/dashboard' || pathname.startsWith('/matches/')

  useEffect(() => {
    useChatStore.getState().activate(tracksViewer ? activeMatchId : null)
    let disposed = false
    let reconnectTimer = null
    let currentConnection = null
    let retryAttempts = 0
    let recoveryInProgress = false
    let bootstrapController = null
    let intentionalClose = false

    function closeConnection(reason) {
      if (currentConnection) {
        intentionalClose = true
        currentConnection.close(1000, reason)
      }
      currentConnection = null
    }

    function clearReconnect() {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    function scheduleReconnect(delayOverride) {
      if (disposed || !globalThis.navigator?.onLine) return
      clearReconnect()
      const delay = delayOverride ?? Math.min(
        MAX_RETRY_DELAY_MS,
        INITIAL_RETRY_DELAY_MS * (2 ** retryAttempts),
      )
      const jitter = Math.floor(Math.random() * 250)
      retryAttempts += 1
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        void connect()
      }, delay + jitter)
    }

    async function bootstrap() {
      if (disposed) return false
      bootstrapController?.abort()
      bootstrapController = new AbortController()
      useMatchStore.getState().beginSync()

      try {
        const matches = await fetchMatches({ signal: bootstrapController.signal })
        if (disposed) return false
        const snapshot = matches.find((match) => match.matchId === activeMatchId)
        if (!snapshot) throw new Error(`Match "${activeMatchId}" was not found.`)

        if (tracksViewer) {
          const simulatorStatus = await registerMatchViewer(activeMatchId, VIEWER_ID, {
            signal: bootstrapController.signal,
          })
          if (disposed) return false
          useMatchStore.getState().setSimulatorStatus(simulatorStatus)
        }

        const since = Math.max(0, snapshot.lastSeq - MAX_RECENT_BALLS)
        const balls = await fetchBallsAfter(activeMatchId, since, {
          signal: bootstrapController.signal,
        })
        if (disposed) return false

        const newestReplaySeq = balls.reduce(
          (highest, ball) => Math.max(highest, ball.seq),
          snapshot.lastSeq,
        )
        let authoritativeSnapshot = snapshot
        if (newestReplaySeq > snapshot.lastSeq) {
          const refreshedMatches = await fetchMatches({ signal: bootstrapController.signal })
          if (disposed) return false
          authoritativeSnapshot = refreshedMatches.find(
            (match) => match.matchId === activeMatchId,
          ) ?? snapshot
        }

        const store = useMatchStore.getState()
        store.applySnapshot(authoritativeSnapshot)
        store.applyBalls(balls)
        store.advanceLastAppliedSeq(authoritativeSnapshot.lastSeq)
        useMatchStore.getState().setSynchronizing()
        return true
      } catch (error) {
        if (!disposed && error?.code !== 'ERR_CANCELED') {
          const message = error?.message?.includes('was not found')
            ? error.message
            : getApiErrorMessage(error)
          useMatchStore.getState().syncFailed(message)
        }
        return false
      }
    }

    async function connect() {
      if (disposed || !globalThis.navigator?.onLine) return
      closeConnection('Replacing match subscription')

      const ready = await bootstrap()
      if (!ready || disposed) {
        if (!disposed) scheduleReconnect()
        return
      }

      const seq = useMatchStore.getState().lastAppliedSeq
      let url
      try {
        url = buildMatchWebSocketUrl(activeMatchId, seq)
      } catch (error) {
        if (!disposed) {
          useMatchStore.getState().syncFailed(getApiErrorMessage(error))
          scheduleReconnect()
        }
        return
      }
      intentionalClose = false

      currentConnection = createMatchWebSocket({
        url,
        onOpen: () => {
          if (!disposed) useMatchStore.getState().setSynchronizing()
        },
        onSync: (event) => {
          if (disposed || event.matchId !== activeMatchId) return
          const store = useMatchStore.getState()
          store.advanceLastAppliedSeq(event.seq)
          store.syncPredictionWindow(activeMatchId, event.predictionWindow)
          store.syncSucceeded()
          if (tracksViewer) void useChatStore.getState().refresh(activeMatchId)
          const pendingPages = new Set()
          for (const ball of [...store.historyBalls, ...store.recentBalls]) {
            if (ball.commentaryStatus !== 'pending' && ball.commentaryStatus !== 'processing') continue
            pendingPages.add(Math.ceil(ball.seq / MAX_RECENT_BALLS) * MAX_RECENT_BALLS + 1)
          }
          const signal = bootstrapController?.signal
          for (const before of pendingPages) {
            void fetchBallsBefore(activeMatchId, before, MAX_RECENT_BALLS, { signal })
              .then(({ balls }) => {
                if (disposed || signal?.aborted) return
                useMatchStore.getState().applyCommentary({
                  type: 'commentary-batch',
                  matchId: activeMatchId,
                  updates: balls.map((ball) => ({ ...ball, ballSeq: ball.seq })),
                })
              })
              .catch(() => {})
          }
          retryAttempts = 0
          clearReconnect()
        },
        onBall: (event) => {
          if (disposed) return
          const gap = useMatchStore.getState().applyLiveBallEvent(event)
          if (gap !== null) void recoverFromGap()
        },
        onSimulator: (event) => {
          if (disposed || event.matchId !== activeMatchId || !event.simulator) return
          useMatchStore.getState().setSimulatorStatus(event.simulator)
        },
        onLeaderboard: (event) => {
          if (disposed || event.matchId !== activeMatchId) return
          useMatchStore.getState().refreshLeaderboardData(activeMatchId)
        },
        onPredictionWindow: (event) => {
          if (disposed || event.matchId !== activeMatchId) return
          useMatchStore.getState().setPredictionWindow(activeMatchId, event)
        },
        onChat: (event) => {
          if (!disposed && tracksViewer && event.matchId === activeMatchId) {
            useChatStore.getState().receive(activeMatchId, event.message)
          }
        },
        onCommentary: (event) => {
          if (!disposed) useMatchStore.getState().applyCommentary(event)
        },
        onClose: (event) => {
          if (intentionalClose) {
            intentionalClose = false
            return
          }
          if (disposed || recoveryInProgress) return
          if (!globalThis.navigator?.onLine) {
            useMatchStore.getState().setOffline()
            return
          }
          useMatchStore.getState().syncFailed(
            event.code === 1008
              ? 'The live sequence needs to be restored.'
              : 'The live connection was interrupted.',
          )
          if (event.code === 1008) void recoverFromGap()
          else scheduleReconnect()
        },
        onError: () => {
          if (!disposed) {
            useMatchStore.getState().syncFailed('The live connection could not be established.')
            scheduleReconnect()
          }
        },
      })
    }

    async function recoverFromGap() {
      if (disposed || recoveryInProgress) return
      recoveryInProgress = true
      clearReconnect()
      closeConnection('Recovering match sequence')
      recoveryInProgress = false
      if (!disposed) await connect()
    }

    function handleOnline() {
      if (disposed) return
      retryAttempts = 0
      void connect()
    }

    function handleOffline() {
      if (disposed) return
      clearReconnect()
      useMatchStore.getState().setOffline()
      closeConnection('Browser offline')
    }

    globalThis.addEventListener?.('online', handleOnline)
    globalThis.addEventListener?.('offline', handleOffline)
    if (!globalThis.navigator?.onLine) useMatchStore.getState().setOffline()
    else void connect()

    return () => {
      disposed = true
      clearReconnect()
      bootstrapController?.abort()
      closeConnection('Match subscription disposed')
      globalThis.removeEventListener?.('online', handleOnline)
      globalThis.removeEventListener?.('offline', handleOffline)
    }
  }, [activeMatchId, retryToken, tracksViewer])

  return null
}
