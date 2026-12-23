import { create } from 'zustand'

export const MAX_RECENT_BALLS = 60

export const useMatchStore = create((set) => ({
  activeMatchId: 'demo',
  currentMatch: null,
  recentBalls: [],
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
