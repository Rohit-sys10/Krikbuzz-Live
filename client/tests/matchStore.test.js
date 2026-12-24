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
})
