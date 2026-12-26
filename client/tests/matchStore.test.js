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
  })
})

describe('match store WebSocket application', () => {
  it('applies a sequence-linked commentary update without moving the ball cursor or accepting stale text', () => {
    const state = useMatchStore.getState()
    const pending = {
      ...ball(1), commentary: '1 run off the bat.', commentarySource: 'template', commentaryStatus: 'pending',
    }
    const update = {
      matchId: 'demo', cycle: 1, ballSeq: 1,
      commentary: '1 run to the batter.', commentarySource: 'ai', commentaryStatus: 'completed',
    }
    state.applyCommentary(update)
    expect(useMatchStore.getState().lastAppliedSeq).toBe(0)
    state.applyLiveBallEvent(pending)
    state.applyBalls([pending])
    state.applyCommentary({ ...update, commentary: 'Stale message.' })
    expect(useMatchStore.getState().lastAppliedSeq).toBe(1)
    expect(useMatchStore.getState().recentBalls[0]).toMatchObject({
      commentary: update.commentary, commentaryStatus: 'completed',
    })
  })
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

describe('commentary reconciliation', () => {
  const pending = (seq, cycle = 1) => ({
    ...ball(seq), cycle, commentary: 'Recorded delivery.',
    commentarySource: 'template', commentaryStatus: 'pending',
  })
  const ai = (ballSeq, cycle = 1) => ({
    matchId: 'demo', cycle, ballSeq, commentary: 'AI-selected delivery wording.',
    commentarySource: 'ai', commentaryStatus: 'completed', totalRuns: 99,
  })

  it('merges a batch once by match, cycle and sequence without changing score, outcomes or count', () => {
    const store = useMatchStore.getState()
    store.applyLiveBallEvent(pending(1))
    store.applyLiveBallEvent(pending(2))
    const before = useMatchStore.getState()
    store.applyCommentary({
      type: 'commentary-batch', matchId: 'demo', updates: [
        ai(1, 2), ai(1), { ...ai(2), matchId: 'away' }, ai(3),
      ],
    })
    const after = useMatchStore.getState()
    expect(after.currentMatch).toBe(before.currentMatch)
    expect(after.lastAppliedSeq).toBe(before.lastAppliedSeq)
    expect(after.recentBalls).toHaveLength(2)
    expect(after.recentBalls[0]).toMatchObject({ commentaryStatus: 'completed', totalRuns: 1 })
    expect(after.recentBalls[0].scoreAfter).toBe(before.recentBalls[0].scoreAfter)
    expect(after.recentBalls[1]).toBe(before.recentBalls[1])
    store.applyCommentary(ai(1))
    expect(useMatchStore.getState()).toBe(after)
    store.applyLiveBallEvent(pending(3))
    expect(useMatchStore.getState().recentBalls.at(-1).commentaryStatus).toBe('completed')
  })

  it('reconciles archived and live REST pages with in-flight socket updates without duplicate balls', () => {
    const store = useMatchStore.getState()
    store.applyBalls([pending(4), pending(5)])
    store.applyCommentary(ai(2))
    const archivedFallback = { ...pending(1), commentaryStatus: 'fallback' }
    store.prependHistoryBalls('demo', [archivedFallback, pending(2), pending(3), pending(4)], false)
    store.applyBalls([pending(1), { ...pending(4), ...ai(4) }, pending(5)])
    store.prependHistoryBalls('demo', [pending(1), pending(2), pending(3), pending(4)], false)
    const state = useMatchStore.getState()
    expect([...state.historyBalls, ...state.recentBalls].map(({ seq, commentaryStatus }) =>
      [seq, commentaryStatus])).toEqual([
      [1, 'fallback'], [2, 'completed'], [3, 'pending'], [4, 'completed'], [5, 'pending'],
    ])
  })

  it('bounds history while letting the cursor reach older archive pages', () => {
    const store = useMatchStore.getState()
    store.applyBalls(Array.from({ length: 60 }, (_, index) => pending(index + 301)))
    for (const start of [241, 181, 121, 61, 1]) {
      store.prependHistoryBalls('demo', Array.from({ length: 60 }, (_, index) => pending(start + index)), start > 1)
    }
    const state = useMatchStore.getState()
    expect(state.recentBalls).toHaveLength(60)
    expect(state.historyBalls).toHaveLength(240)
    expect(state.historyBalls[0].seq).toBe(1)
    expect(state.historyHasMore).toBe(false)
    store.prependHistoryBalls('away', [], true)
    expect(useMatchStore.getState()).toBe(state)
  })
})
