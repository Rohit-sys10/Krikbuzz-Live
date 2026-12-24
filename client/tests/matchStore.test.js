import { beforeEach, describe, expect, it } from 'vitest'
import { useMatchStore } from '../src/stores/matchStore.js'

function ball(seq, runs = seq) {
  return {
    type: 'ball',
    matchId: 'demo',
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    deliveryInOver: seq,
    batRuns: runs,
    extras: 0,
    extraType: null,
    totalRuns: runs,
    isWicket: false,
    dismissalType: null,
    isLegal: true,
    batter: { id: 'af-ari-vale', name: 'Ari Vale' },
    bowler: { id: 'cw-asha-ember', name: 'Asha Ember' },
    scoreAfter: { runs, wickets: 0, legalBalls: seq },
  }
}

beforeEach(() => {
  useMatchStore.setState({
    activeMatchId: 'demo',
    currentMatch: {
      matchId: 'demo',
      cycle: 1,
      lastSeq: 0,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
    },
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
  })
})

describe('match store WebSocket application', () => {
  it('deduplicates already-applied and stale events', () => {
    expect(useMatchStore.getState().applyLiveBallEvent(ball(1))).toBeNull()
    expect(useMatchStore.getState().applyLiveBallEvent(ball(1))).toBeNull()
    expect(useMatchStore.getState().recentBalls).toHaveLength(1)
    expect(useMatchStore.getState().lastAppliedSeq).toBe(1)
  })

  it('detects sequence gaps instead of silently advancing', () => {
    expect(useMatchStore.getState().applyLiveBallEvent(ball(3))).toBe(3)
    expect(useMatchStore.getState().lastAppliedSeq).toBe(0)
    expect(useMatchStore.getState().syncStatus).toBe('reconnecting')
  })

  it('rejects stale snapshots but accepts the authoritative newer snapshot', () => {
    useMatchStore.getState().applySnapshot({
      matchId: 'demo',
      cycle: 1,
      lastSeq: 2,
      runs: 5,
    })
    useMatchStore.getState().applySnapshot({
      matchId: 'demo',
      cycle: 1,
      lastSeq: 1,
      runs: 2,
    })
    expect(useMatchStore.getState().currentMatch.lastSeq).toBe(2)
  })

  it('applies live scoreboard and bounded recent balls atomically', () => {
    const event = {
      ...ball(1),
      scoreboard: {
        matchId: 'demo',
        cycle: 1,
        lastSeq: 1,
        runs: 1,
        wickets: 0,
        legalBalls: 1,
        overs: '0.1',
      },
    }
    expect(useMatchStore.getState().applyLiveBallEvent(event)).toBeNull()
    expect(useMatchStore.getState().currentMatch).toMatchObject({
      matchId: 'demo',
      lastSeq: 1,
      runs: 1,
      wickets: 0,
      overs: '0.1',
    })
  })

  it('keeps prediction and leaderboard messages out of ball sequence processing', () => {
    const store = useMatchStore.getState()
    store.applyLiveBallEvent({
      type: 'leaderboard',
      matchId: 'demo',
      seq: 500,
    })
    store.applyLiveBallEvent({
      type: 'prediction-window',
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 2,
      open: true,
    })
    expect(useMatchStore.getState().lastAppliedSeq).toBe(0)
    expect(useMatchStore.getState().recentBalls).toEqual([])
  })

  it('accepts authoritative prediction-window changes and ignores stale transitions', () => {
    const store = useMatchStore.getState()
    store.setPredictionWindow('demo', { cycle: 2, innings: 1, over: 1, open: true })
    store.setPredictionWindow('demo', { cycle: 2, innings: 1, over: 1, open: false })
    store.setPredictionWindow('demo', { cycle: 2, innings: 1, over: 1, open: true })
    store.setPredictionWindow('demo', { cycle: 1, innings: 2, over: 3, open: true })

    expect(useMatchStore.getState().predictionWindow).toEqual({
      cycle: 2,
      innings: 1,
      over: 1,
      open: false,
    })
  })

  it('requests personalized and leaderboard refreshes after WebSocket sync', () => {
    useMatchStore.getState().syncPredictionWindow(
      'demo',
      { cycle: 1, innings: 2, over: 1, open: true },
    )

    expect(useMatchStore.getState().predictionWindow).toEqual({
      cycle: 1,
      innings: 2,
      over: 1,
      open: true,
    })
    expect(useMatchStore.getState().predictionRefreshRevision).toBeGreaterThan(0)
    expect(useMatchStore.getState().leaderboardRefreshRevision).toBe(1)
  })
})
