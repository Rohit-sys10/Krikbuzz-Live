import { create } from 'zustand'

export const MAX_RECENT_BALLS = 60

function formatOvers(legalBalls = 0) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

function mergeScoreboard(current, scoreboard) {
  if (!scoreboard || scoreboard.matchId !== current?.matchId) return current
  return { ...current, ...scoreboard, overs: scoreboard.overs ?? formatOvers(scoreboard.legalBalls ?? current.legalBalls) }
}

export const useMatchStore = create((set, get) => ({
  activeMatchId: 'demo',
  currentMatch: null,
  recentBalls: [],
  historyBalls: [],
  historyHasMore: null,
  simulatorStatus: null,
  predictionWindow: null,
  predictionRefreshRevision: 0,
  leaderboardRefreshRevision: 0,
  lastAppliedSeq: 0,
  syncStatus: 'loading',
  isSyncing: false,
  error: '',
  lastSyncedAt: null,
  retryToken: 0,

  setActiveMatchId(matchId) {
    const normalizedMatchId = String(matchId).trim().toLowerCase()
    set((state) => {
      if (!normalizedMatchId || state.activeMatchId === normalizedMatchId) return state
      return {
        activeMatchId: normalizedMatchId,
        currentMatch: null,
        recentBalls: [],
        historyBalls: [],
        historyHasMore: null,
        simulatorStatus: null,
        predictionWindow: null,
        predictionRefreshRevision: state.predictionRefreshRevision + 1,
        leaderboardRefreshRevision: state.leaderboardRefreshRevision + 1,
        lastAppliedSeq: 0,
        syncStatus: 'loading',
        isSyncing: false,
        error: '',
        lastSyncedAt: null,
      }
    })
  },

  applySnapshot(snapshot) {
    set((state) => {
      if (snapshot?.matchId !== state.activeMatchId) return state
      const current = state.currentMatch
      if (
        current &&
        (snapshot.cycle < current.cycle ||
          (snapshot.cycle === current.cycle && snapshot.lastSeq < current.lastSeq))
      ) {
        return state
      }
      return { currentMatch: snapshot }
    })
  },

  setPredictionWindow(matchId, window) {
    if (
      typeof matchId !== 'string' ||
      !Number.isSafeInteger(window?.cycle) ||
      window.cycle < 1 ||
      !Number.isSafeInteger(window?.innings) ||
      window.innings < 1 ||
      !Number.isSafeInteger(window?.over) ||
      window.over < 1 ||
      typeof window?.open !== 'boolean'
    ) {
      return
    }

    set((state) => {
      if (matchId !== state.activeMatchId) return state
      const current = state.predictionWindow
      if (current) {
        const incomingKey = [window.cycle, window.innings, window.over]
        const currentKey = [current.cycle, current.innings, current.over]
        const firstDifference = incomingKey.findIndex((value, index) => value !== currentKey[index])
        const isOlder =
          firstDifference >= 0 &&
          incomingKey[firstDifference] < currentKey[firstDifference]
        const sameWindow = incomingKey.every((value, index) => value === currentKey[index])
        if (isOlder || (sameWindow && !current.open && window.open)) return state
        if (sameWindow && current.open === window.open) return state
      }
      return {
        predictionWindow: {
          cycle: window.cycle,
          innings: window.innings,
          over: window.over,
          open: window.open,
        },
        predictionRefreshRevision: state.predictionRefreshRevision + 1,
      }
    })
  },

  syncPredictionWindow(matchId, window) {
    get().setPredictionWindow(matchId, window)
    set((state) => {
      if (matchId !== state.activeMatchId) return state
      return {
        predictionRefreshRevision: state.predictionRefreshRevision + 1,
        leaderboardRefreshRevision: state.leaderboardRefreshRevision + 1,
      }
    })
  },

  refreshPredictionData(matchId) {
    set((state) => matchId !== state.activeMatchId
      ? state
      : { predictionRefreshRevision: state.predictionRefreshRevision + 1 })
  },

  refreshLeaderboardData(matchId) {
    set((state) => matchId !== state.activeMatchId
      ? state
      : { leaderboardRefreshRevision: state.leaderboardRefreshRevision + 1 })
  },

  applyLiveBallEvent(event) {
    let gap = null
    set((state) => {
      if (event?.type !== 'ball' || event.matchId !== state.activeMatchId) return state
      if (!Number.isSafeInteger(event.seq) || event.seq < 1) return state
      if (event.seq <= state.lastAppliedSeq) return state
      if (event.seq !== state.lastAppliedSeq + 1) {
        gap = event.seq
        return {
          syncStatus: 'reconnecting',
          isSyncing: true,
          error: `A missing match sequence was detected at seq ${event.seq}.`,
        }
      }

      const currentMatch = mergeScoreboard(state.currentMatch, event.scoreboard)
      const bySequence = new Map(
        state.recentBalls.map((ball) => [`${ball.matchId}:${ball.seq}`, ball]),
      )
      bySequence.set(`${event.matchId}:${event.seq}`, event)
      const recentBalls = [...bySequence.values()]
        .sort((left, right) => left.seq - right.seq)
        .slice(-MAX_RECENT_BALLS)

      return {
        currentMatch,
        recentBalls,
        lastAppliedSeq: event.seq,
        syncStatus: 'live',
        isSyncing: false,
        error: '',
        lastSyncedAt: Date.now(),
      }
    })
    return gap
  },

  applyBalls(incoming) {
    set((state) => {
      const bySequence = new Map(
        state.recentBalls.map((ball) => [`${ball.matchId}:${ball.seq}`, ball]),
      )
      for (const ball of incoming) {
        if (ball.matchId === state.activeMatchId) {
          bySequence.set(`${ball.matchId}:${ball.seq}`, ball)
        }
      }
      const recentBalls = [...bySequence.values()]
        .sort((left, right) => left.seq - right.seq)
        .slice(-MAX_RECENT_BALLS)
      return recentBalls.length === state.recentBalls.length &&
        recentBalls.every((ball, index) => ball === state.recentBalls[index])
        ? state
        : { recentBalls }
    })
  },

  prependHistoryBalls(incoming, hasMore) {
    set((state) => {
      const bySequence = new Map(
        [...state.historyBalls, ...state.recentBalls].map((ball) => [
          `${ball.matchId}:${ball.seq}`,
          ball,
        ]),
      )
      for (const ball of incoming) {
        if (ball.matchId === state.activeMatchId) {
          bySequence.set(`${ball.matchId}:${ball.seq}`, ball)
        }
      }
      const historyBalls = [...bySequence.values()]
        .filter((ball) => ball.seq < (state.recentBalls[0]?.seq ?? Number.MAX_SAFE_INTEGER))
        .sort((left, right) => left.seq - right.seq)
      return { historyBalls, historyHasMore: hasMore }
    })
  },

  setSimulatorStatus(simulatorStatus) {
    set((state) => {
      const current = state.simulatorStatus
      if (
        current &&
        current.running === simulatorStatus.running &&
        current.paused === simulatorStatus.paused &&
        current.pauseReason === simulatorStatus.pauseReason &&
        current.activeViewers === simulatorStatus.activeViewers &&
        current.manualControlsEnabled === simulatorStatus.manualControlsEnabled
      ) {
        return state
      }
      return { simulatorStatus }
    })
  },

  advanceLastAppliedSeq(sequence) {
    set((state) => ({
      lastAppliedSeq: Math.max(state.lastAppliedSeq, sequence),
    }))
  },

  beginSync() {
    set((state) => ({
      isSyncing: true,
      syncStatus: state.currentMatch ? state.syncStatus : 'loading',
    }))
  },

  setSynchronizing() {
    set((state) => ({
      isSyncing: true,
      syncStatus: 'synchronizing',
      error: '',
    }))
  },

  setOffline() {
    set((state) => ({
      isSyncing: false,
      syncStatus: 'offline',
      error: state.currentMatch ? 'The browser is offline.' : 'You are offline.',
    }))
  },

  syncSucceeded() {
    set({
      isSyncing: false,
      syncStatus: 'live',
      error: '',
      lastSyncedAt: Date.now(),
    })
  },

  syncFailed(error) {
    set((state) => ({
      isSyncing: false,
      syncStatus: state.currentMatch ? 'reconnecting' : 'error',
      error,
    }))
  },

  retrySync() {
    set((state) => ({ retryToken: state.retryToken + 1 }))
  },
}))
