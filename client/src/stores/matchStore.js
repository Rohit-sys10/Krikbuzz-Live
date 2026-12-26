import { create } from 'zustand'
import { commentaryKey, mergeCommentary, mergeStoredBall, validCommentaryUpdate } from '../utils/commentary.js'

export const MAX_RECENT_BALLS = 60
const MAX_HISTORY_BALLS = 240

function formatOvers(legalBalls = 0) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

function mergeScoreboard(current, scoreboard) {
  if (!scoreboard || scoreboard.matchId !== current?.matchId) return current
  return { ...current, ...scoreboard, overs: scoreboard.overs ?? formatOvers(scoreboard.legalBalls ?? current.legalBalls) }
}

function getBallCommentary(updates, ball) {
  return updates.get(commentaryKey({ matchId: ball.matchId, cycle: ball.cycle, ballSeq: ball.seq }))
}

function updateBallList(balls, updates) {
  let changed = false
  const merged = balls.map((ball) => {
    const next = mergeCommentary(ball, getBallCommentary(updates, ball))
    changed ||= next !== ball
    return next
  })
  return changed ? merged : balls
}

export const useMatchStore = create((set, get) => ({
  activeMatchId: 'demo',
  currentMatch: null,
  recentBalls: [],
  historyBalls: [],
  historyHasMore: null,
  commentaryUpdates: [],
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
        commentaryUpdates: [],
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
      // Bootstrap can already have fetched this delivery before its socket event arrives.
      const bySequence = new Map(state.recentBalls.map((ball) => [ball.seq, ball]))
      const stored = bySequence.get(event.seq)
      const commentary = state.commentaryUpdates.find((update) =>
        update.ballSeq === event.seq && update.cycle === event.cycle)
      bySequence.set(event.seq, mergeCommentary(mergeStoredBall(stored, event), commentary))
      const recentBalls = [...bySequence.values()].sort((a, b) => a.seq - b.seq).slice(-MAX_RECENT_BALLS)
      const historyBalls = state.historyBalls
      const displaced = state.recentBalls.filter((ball) => ball.seq < recentBalls[0].seq)
      const canExtendHistory = displaced.length > 0 && historyBalls.at(-1)?.seq === displaced[0].seq - 1 &&
        historyBalls.length + displaced.length <= MAX_HISTORY_BALLS

      return {
        currentMatch,
        recentBalls,
        ...(canExtendHistory && { historyBalls: [...historyBalls, ...displaced] }),
        lastAppliedSeq: event.seq,
        syncStatus: 'live',
        isSyncing: false,
        error: '',
        lastSyncedAt: Date.now(),
      }
    })
    return gap
  },

  applyCommentary(event) {
    const incoming = event?.type === 'commentary-batch'
      ? (Array.isArray(event.updates) ? event.updates : [])
        .filter((entry) => entry && (entry.matchId == null || entry.matchId === event.matchId) &&
          (event.cycle == null || entry.cycle == null || entry.cycle === event.cycle))
        .map((entry) => ({ ...entry, matchId: event.matchId, cycle: entry.cycle ?? event.cycle }))
      : [event]

    set((state) => {
      const updates = new Map()
      for (const update of incoming) {
        if (update?.matchId !== state.activeMatchId || !validCommentaryUpdate(update)) continue
        const key = commentaryKey(update)
        if (!updates.has(key)) updates.set(key, update)
      }
      if (!updates.size) return state
      const recentBalls = updateBallList(state.recentBalls, updates)
      const historyBalls = updateBallList(state.historyBalls, updates)
      const known = new Map(state.commentaryUpdates.map((update) => [commentaryKey(update), update]))
      const previousSize = known.size
      for (const [key, update] of updates) {
        // Keep a short buffer for deliveries and REST pages already in flight.
        if (!known.has(key)) known.set(key, update)
      }
      if (known.size === previousSize && recentBalls === state.recentBalls &&
          historyBalls === state.historyBalls) return state
      return {
        recentBalls,
        historyBalls,
        commentaryUpdates: known.size === previousSize
          ? state.commentaryUpdates : [...known.values()].slice(-MAX_RECENT_BALLS),
      }
    })
  },

  applyBalls(incoming) {
    set((state) => {
      const recent = new Map(state.recentBalls.map((ball) => [ball.seq, ball]))
      const older = new Map(state.historyBalls.map((ball) => [ball.seq, ball]))
      const updates = new Map(state.commentaryUpdates.map((update) => [commentaryKey(update), update]))
      for (const ball of incoming) {
        if (ball.matchId !== state.activeMatchId) continue
        const target = older.has(ball.seq) ? older : recent
        const merged = mergeStoredBall(target.get(ball.seq), ball)
        target.set(ball.seq, mergeCommentary(merged, getBallCommentary(updates, ball)))
      }
      const recentBalls = [...recent.values()].sort((a, b) => a.seq - b.seq).slice(-MAX_RECENT_BALLS)
      const historyBalls = [...older.values()]
      const changes = {
        ...(recentBalls.length !== state.recentBalls.length ||
          recentBalls.some((ball, index) => ball !== state.recentBalls[index]) ? { recentBalls } : {}),
        ...(historyBalls.some((ball, index) => ball !== state.historyBalls[index]) ? { historyBalls } : {}),
      }
      return Object.keys(changes).length ? changes : state
    })
  },

  prependHistoryBalls(matchId, incoming, hasMore) {
    set((state) => {
      if (matchId !== state.activeMatchId) return state
      const recent = new Map(state.recentBalls.map((ball) => [ball.seq, ball]))
      const older = new Map(state.historyBalls.map((ball) => [ball.seq, ball]))
      const updates = new Map(state.commentaryUpdates.map((update) => [commentaryKey(update), update]))
      for (const ball of incoming) {
        if (ball.matchId !== matchId) continue
        const target = recent.has(ball.seq) ? recent : older
        const merged = mergeStoredBall(target.get(ball.seq), ball)
        target.set(ball.seq, mergeCommentary(merged, getBallCommentary(updates, ball)))
      }
      const recentBalls = [...recent.values()]
      const historyBalls = [...older.values()]
        .filter((ball) => ball.seq < (recentBalls[0]?.seq ?? Infinity))
        .sort((a, b) => a.seq - b.seq)
        .slice(0, MAX_HISTORY_BALLS)
      return {
        ...(recentBalls.some((ball, index) => ball !== state.recentBalls[index]) ? { recentBalls } : {}),
        historyBalls,
        historyHasMore: hasMore,
      }
    })
  },

  resetHistory() {
    set({ historyBalls: [], historyHasMore: null })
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
