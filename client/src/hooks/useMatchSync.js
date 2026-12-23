import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { fetchBallsAfter, fetchMatches, registerMatchViewer } from '../services/matchApi.js'
import { MAX_RECENT_BALLS, useMatchStore } from '../stores/matchStore.js'
import { getApiErrorMessage } from '../utils/format.js'

const POLL_INTERVAL_MS = 2500
const VIEWER_ID = globalThis.crypto?.randomUUID?.() ??
  `viewer-${Date.now()}-${Math.random().toString(36).slice(2)}`

export function useMatchSync() {
  const activeMatchId = useMatchStore((state) => state.activeMatchId)
  const retryToken = useMatchStore((state) => state.retryToken)
  const { pathname } = useLocation()
  const tracksViewer = pathname === '/dashboard' || pathname.startsWith('/matches/')

  useEffect(() => {
    let active = true
    let timer
    let controller

    async function synchronize() {
      controller = new AbortController()
      useMatchStore.getState().beginSync()

      try {
        const matches = await fetchMatches({ signal: controller.signal })
        if (!active) return

        const snapshot = matches.find((match) => match.matchId === activeMatchId)
        if (!snapshot) {
          throw new Error(`Match "${activeMatchId}" was not found.`)
        }
        if (tracksViewer) {
          const simulatorStatus = await registerMatchViewer(activeMatchId, VIEWER_ID, {
            signal: controller.signal,
          })
          if (!active) return
          useMatchStore.getState().setSimulatorStatus(simulatorStatus)
        }

        const state = useMatchStore.getState()
        const hasSnapshot = state.currentMatch?.matchId === activeMatchId
        const since = hasSnapshot
          ? state.lastAppliedSeq
          : Math.max(0, snapshot.lastSeq - MAX_RECENT_BALLS)
        const balls = await fetchBallsAfter(activeMatchId, since, {
          signal: controller.signal,
        })
        if (!active) return

        const store = useMatchStore.getState()
        store.applySnapshot(snapshot)
        store.applyBalls(balls)
        const newestSeq = balls.reduce(
          (highest, ball) => Math.max(highest, ball.seq),
          snapshot.lastSeq,
        )
        store.advanceLastAppliedSeq(newestSeq)

        if (newestSeq > snapshot.lastSeq) {
          const refreshedMatches = await fetchMatches({ signal: controller.signal })
          if (!active) return
          const refreshed = refreshedMatches.find((match) => match.matchId === activeMatchId)
          if (!refreshed) throw new Error(`Match "${activeMatchId}" was not found.`)
          const refreshedStore = useMatchStore.getState()
          refreshedStore.applySnapshot(refreshed)
          refreshedStore.advanceLastAppliedSeq(Math.max(newestSeq, refreshed.lastSeq))
        }

        useMatchStore.getState().syncSucceeded()
      } catch (error) {
        if (active && error?.code !== 'ERR_CANCELED') {
          const message = error?.message?.includes('was not found')
            ? error.message
            : getApiErrorMessage(error)
          useMatchStore.getState().syncFailed(message)
        }
      } finally {
        if (active) timer = setTimeout(synchronize, POLL_INTERVAL_MS)
      }
    }

    void synchronize()
    return () => {
      active = false
      clearTimeout(timer)
      controller?.abort()
    }
  }, [activeMatchId, retryToken, tracksViewer])

  return null
}
