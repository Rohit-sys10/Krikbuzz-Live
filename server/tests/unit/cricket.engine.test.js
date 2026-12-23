import { describe, expect, it } from 'vitest'
import { applyDelivery } from '../../engines/cricket.engine.js'
import { calculateRunRate, formatOvers } from '../../utils/cricket.utils.js'

function makeTeam(id, prefix) {
  const players = Array.from({ length: 11 }, (_, index) => {
    const number = index + 1
    const isBowler = number >= 3
    return {
      id: `${prefix}-player-${number}`,
      name: `${prefix.toUpperCase()} Player ${number}`,
      role: isBowler ? (number % 2 === 0 ? 'all-rounder' : 'bowler') : 'batter',
      battingOrder: number,
      bowlingStyle: isBowler ? (number % 2 === 0 ? 'off-spin' : 'right-arm-fast') : 'none',
    }
  })

  return { id, name: `${id} team`, shortName: id.slice(0, 3).toUpperCase(), players }
}

function playerRef(player) {
  return { id: player.id, name: player.name }
}

function makeState(overrides = {}) {
  const teams = [makeTeam('falcons', 'falcon'), makeTeam('waves', 'wave')]
  const state = {
    matchId: 'demo',
    cycle: 3,
    lastSeq: 20,
    teams,
    format: 'T20',
    status: 'live',
    innings: 1,
    battingTeam: 'falcons',
    bowlingTeam: 'waves',
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveryAttempts: 0,
    maxOvers: 5,
    striker: playerRef(teams[0].players[0]),
    nonStriker: playerRef(teams[0].players[1]),
    bowler: playerRef(teams[1].players[2]),
    freeHit: false,
    target: null,
    playerStats: [],
    inningsHistory: [],
    result: null,
    ...overrides,
  }
  return state
}

function makeSecondInningsState(overrides = {}) {
  const state = makeState({
    innings: 2,
    battingTeam: 'waves',
    bowlingTeam: 'falcons',
    target: 4,
    inningsHistory: [
      {
        innings: 1,
        battingTeam: 'falcons',
        bowlingTeam: 'waves',
        runs: 3,
        wickets: 0,
        legalBalls: 6,
        target: null,
        playerStats: [],
      },
    ],
    ...overrides,
  })
  state.striker = playerRef(state.teams[1].players[0])
  state.nonStriker = playerRef(state.teams[1].players[1])
  state.bowler = playerRef(state.teams[0].players[2])
  return state
}

const dotBall = { batRuns: 0 }

describe('applyDelivery scoring', () => {
  it.each([0, 1, 2, 3, 4, 6])('scores supported batter runs: %i', (batRuns) => {
    const state = makeState()
    const { event, state: nextState } = applyDelivery(state, { batRuns })

    expect(event.batRuns).toBe(batRuns)
    expect(event.totalRuns).toBe(batRuns)
    expect(nextState.runs).toBe(batRuns)
    expect(nextState.playerStats[0].batting.runs).toBe(batRuns)
    expect(nextState.playerStats[0].batting.balls).toBe(1)
    expect(nextState.playerStats[0].batting.fours).toBe(Number(batRuns === 4))
    expect(nextState.playerStats[0].batting.sixes).toBe(Number(batRuns === 6))
  })

  it('counts attempts separately and preserves a free hit through repeated wides', () => {
    let state = makeState()
    const first = applyDelivery(state, { batRuns: 0, extraType: 'wide', extras: 1 })
    state = first.state
    const second = applyDelivery(state, { batRuns: 0, extraType: 'no-ball', extras: 1 })
    state = second.state
    const third = applyDelivery(state, { batRuns: 0, extraType: 'wide', extras: 2 })

    expect([first.event.deliveryInOver, second.event.deliveryInOver, third.event.deliveryInOver]).toEqual([
      1, 2, 3,
    ])
    expect(third.event.isLegal).toBe(false)
    expect(third.state.legalBalls).toBe(0)
    expect(third.state.deliveryAttempts).toBe(3)
    expect(third.state.freeHit).toBe(true)
    expect(third.state.runs).toBe(4)
    expect(third.state.striker.id).toBe(state.nonStriker.id)
  })

  it('rejects contradictory or unsupported outcomes', () => {
    const state = makeState()
    const invalidOutcomes = [
      { batRuns: 5 },
      { batRuns: 0, extraType: 'penalty', extras: 1 },
      { batRuns: 1, extraType: 'wide', extras: 1 },
      { batRuns: 0, extras: 1 },
      { batRuns: 0, extraType: 'wide', extras: 1, isLegal: true },
      { batRuns: 0, extraType: 'wide', extras: 1, totalRuns: 2 },
      { batRuns: 0, isWicket: true, dismissalType: 'run-out' },
      { batRuns: 0, isWicket: true },
    ]

    for (const outcome of invalidOutcomes) {
      expect(() => applyDelivery(state, outcome)).toThrow()
    }
  })
})

describe('applyDelivery progression and statistics', () => {
  it('rotates strike and changes bowler after six legal deliveries', () => {
    let state = makeState({ maxOvers: 3 })
    const originalStriker = state.striker.id
    const originalBowler = state.bowler.id
    let result

    for (let ball = 0; ball < 5; ball += 1) {
      result = applyDelivery(state, dotBall)
      state = result.state
    }
    result = applyDelivery(state, { batRuns: 1 })

    expect(result.transition.overCompleted).toBe(true)
    expect(result.event.over).toBe(1)
    expect(result.event.deliveryInOver).toBe(6)
    expect(result.event.scoreAfter.legalBalls).toBe(6)
    expect(result.state.legalBalls).toBe(6)
    expect(result.state.deliveryAttempts).toBe(0)
    expect(result.state.striker.id).toBe(originalStriker)
    expect(result.state.bowler.id).not.toBe(originalBowler)

    const secondBowler = result.state.bowler.id
    state = result.state
    for (let ball = 0; ball < 6; ball += 1) {
      result = applyDelivery(state, dotBall)
      state = result.state
    }
    expect(result.event.over).toBe(2)
    expect(result.transition.overCompleted).toBe(true)
    expect(result.state.bowler.id).not.toBe(secondBowler)
  })

  it('uses the seventh delivery attempt when a wide delays over completion', () => {
    let state = makeState({ maxOvers: 2 })
    for (let ball = 0; ball < 5; ball += 1) state = applyDelivery(state, dotBall).state
    state = applyDelivery(state, { batRuns: 0, extraType: 'wide', extras: 1 }).state
    const sixthLegalBall = applyDelivery(state, dotBall)

    expect(sixthLegalBall.event.over).toBe(1)
    expect(sixthLegalBall.event.deliveryInOver).toBe(7)
    expect(sixthLegalBall.event.scoreAfter.legalBalls).toBe(6)
    expect(sixthLegalBall.transition.overCompleted).toBe(true)
  })

  it('tracks batter and bowling figures consistently across legal and illegal deliveries', () => {
    let state = makeState()
    const outcomes = [
      { batRuns: 4 },
      { batRuns: 0, extraType: 'wide', extras: 1 },
      { batRuns: 1, extraType: 'no-ball', extras: 1 },
      { batRuns: 0, extraType: 'leg-bye', extras: 2 },
      { batRuns: 0, extraType: 'bye', extras: 1 },
    ]
    for (const outcome of outcomes) state = applyDelivery(state, outcome).state

    const batter = state.playerStats.find((stats) => stats.playerId === 'falcon-player-1')
    const bowler = state.playerStats.find((stats) => stats.playerId === 'wave-player-3')
    const otherBatter = state.playerStats.find((stats) => stats.playerId === 'falcon-player-2')

    expect(state.runs).toBe(10)
    expect(state.legalBalls).toBe(3)
    expect(batter.batting).toEqual({ runs: 5, balls: 2, fours: 1, sixes: 0 })
    expect(otherBatter.batting).toEqual({ runs: 0, balls: 2, fours: 0, sixes: 0 })
    expect(bowler.bowling).toEqual({ legalBalls: 3, runs: 7, wickets: 0 })
  })

  it('preserves innings scorecards and final-ball scoreAfter while starting the chase', () => {
    let state = makeState({ maxOvers: 1 })
    for (let ball = 0; ball < 5; ball += 1) {
      state = applyDelivery(state, dotBall).state
    }
    const finalBall = applyDelivery(state, { batRuns: 3 })

    expect(finalBall.transition).toEqual({
      overCompleted: true,
      inningsCompleted: true,
      inningsChanged: true,
      matchCompleted: false,
    })
    expect(finalBall.event.scoreAfter).toEqual({ runs: 3, wickets: 0, legalBalls: 6 })
    expect(finalBall.state.inningsHistory[0]).toMatchObject({
      innings: 1,
      battingTeam: 'falcons',
      bowlingTeam: 'waves',
      runs: 3,
      legalBalls: 6,
    })
    expect(finalBall.state.inningsHistory[0].playerStats).toHaveLength(2)
    expect(finalBall.state.innings).toBe(2)
    expect(finalBall.state.battingTeam).toBe('waves')
    expect(finalBall.state.bowlingTeam).toBe('falcons')
    expect(finalBall.state.runs).toBe(0)
    expect(finalBall.state.wickets).toBe(0)
    expect(finalBall.state.legalBalls).toBe(0)
    expect(finalBall.state.deliveryAttempts).toBe(0)
    expect(finalBall.state.target).toBe(4)
    expect(finalBall.state.lastSeq).toBe(finalBall.event.seq)
    expect(finalBall.state.cycle).toBe(3)
  })
})

describe('wickets and match transitions', () => {
  it('introduces successive batters and ends a first innings after ten wickets', () => {
    let state = makeState({ maxOvers: 5 })
    let finalBall

    for (let wicket = 0; wicket < 10; wicket += 1) {
      finalBall = applyDelivery(state, { batRuns: 0, isWicket: true, dismissalType: 'bowled' })
      state = finalBall.state
      if (wicket < 9) {
        expect([state.striker.id, state.nonStriker.id]).toContain(`falcon-player-${wicket + 3}`)
      }
    }

    expect(finalBall.event.scoreAfter.wickets).toBe(10)
    expect(finalBall.transition.inningsChanged).toBe(true)
    expect(state.innings).toBe(2)
    expect(state.wickets).toBe(0)
    expect(state.inningsHistory[0].wickets).toBe(10)
  })

  it('blocks dismissals on no-balls and free hits, preserving free-hit through illegal balls', () => {
    expect(() =>
      applyDelivery(makeState(), {
        batRuns: 0,
        extraType: 'no-ball',
        extras: 1,
        isWicket: true,
        dismissalType: 'bowled',
      }),
    ).toThrow(/no-balls/)

    const noBall = applyDelivery(makeState(), {
      batRuns: 0,
      extraType: 'no-ball',
      extras: 1,
    })
    expect(noBall.state.freeHit).toBe(true)
    expect(() =>
      applyDelivery(noBall.state, { batRuns: 0, isWicket: true, dismissalType: 'bowled' }),
    ).toThrow(/free hit/)

    const repeatedNoBall = applyDelivery(noBall.state, {
      batRuns: 0,
      extraType: 'no-ball',
      extras: 1,
    })
    expect(repeatedNoBall.state.freeHit).toBe(true)
    const wide = applyDelivery(repeatedNoBall.state, {
      batRuns: 0,
      extraType: 'wide',
      extras: 1,
    })
    expect(wide.state.freeHit).toBe(true)
    expect(applyDelivery(wide.state, dotBall).state.freeHit).toBe(false)
  })

  it('allows supported stumping on a wide but rejects other wide dismissals', () => {
    const state = makeState()
    expect(
      applyDelivery(state, {
        batRuns: 0,
        extraType: 'wide',
        extras: 1,
        isWicket: true,
        dismissalType: 'stumped',
      }).event.isWicket,
    ).toBe(true)
    expect(() =>
      applyDelivery(state, {
        batRuns: 0,
        extraType: 'wide',
        extras: 1,
        isWicket: true,
        dismissalType: 'caught',
      }),
    ).toThrow(/stumping/)
  })

  it('completes a successful chase immediately and preserves the final scorecard', () => {
    const state = makeSecondInningsState({ target: 4 })
    const result = applyDelivery(state, { batRuns: 4 })

    expect(result.transition.matchCompleted).toBe(true)
    expect(result.transition.inningsCompleted).toBe(true)
    expect(result.transition.inningsChanged).toBe(false)
    expect(result.state.status).toBe('completed')
    expect(result.state.result).toEqual({ type: 'wickets', winnerTeam: 'waves', margin: 10 })
    expect(result.event.scoreAfter).toEqual({ runs: 4, wickets: 0, legalBalls: 1 })
    expect(result.state.inningsHistory).toHaveLength(2)
    expect(result.state.inningsHistory[1].runs).toBe(4)
  })

  it('determines a tie at the legal-ball limit', () => {
    let state = makeSecondInningsState({ maxOvers: 1, target: 4 })
    for (let ball = 0; ball < 5; ball += 1) state = applyDelivery(state, dotBall).state
    const result = applyDelivery(state, { batRuns: 3 })

    expect(result.transition.matchCompleted).toBe(true)
    expect(result.state.result).toEqual({ type: 'tie', winnerTeam: null, margin: 0 })
  })

  it('awards a failed chase to the defending team with the run margin', () => {
    let state = makeSecondInningsState({ maxOvers: 1, target: 8 })
    for (let ball = 0; ball < 5; ball += 1) state = applyDelivery(state, dotBall).state
    const result = applyDelivery(state, { batRuns: 1 })

    expect(result.transition.matchCompleted).toBe(true)
    expect(result.state.result).toEqual({ type: 'runs', winnerTeam: 'falcons', margin: 6 })
  })

  it('ends a chase when the batting side is all out before reaching its target', () => {
    let state = makeSecondInningsState({ maxOvers: 5, target: 50 })
    let result
    for (let wicket = 0; wicket < 10; wicket += 1) {
      result = applyDelivery(state, { batRuns: 0, isWicket: true, dismissalType: 'caught' })
      state = result.state
    }

    expect(result.transition.matchCompleted).toBe(true)
    expect(result.event.scoreAfter.wickets).toBe(10)
    expect(result.state.result).toEqual({ type: 'runs', winnerTeam: 'falcons', margin: 49 })
    expect(result.state.inningsHistory[1].wickets).toBe(10)
    expect(result.state.striker).toBeNull()
    expect(result.state.nonStriker).toBeNull()
  })
})

describe('pure utilities and input validation', () => {
  it('formats overs and calculates run rate from integer legal balls', () => {
    expect(formatOvers(0)).toBe('0.0')
    expect(formatOvers(7)).toBe('1.1')
    expect(formatOvers(12)).toBe('2.0')
    expect(formatOvers(15)).toBe('2.3')
    expect(calculateRunRate(0, 0)).toBe(0)
    expect(calculateRunRate(15, 6)).toBe(15)
    expect(calculateRunRate(30, 15)).toBe(12)
    expect(() => formatOvers(1.5)).toThrow()
    expect(() => calculateRunRate(1, -1)).toThrow()
  })

  it('rejects invalid match states without changing the caller input', () => {
    const invalidState = makeState({ legalBalls: 1, deliveryAttempts: 0 })
    const before = structuredClone(invalidState)

    expect(() => applyDelivery(invalidState, dotBall)).toThrow(/deliveryAttempts/)
    expect(invalidState).toEqual(before)
  })

  it('does not mutate nested input state while applying a delivery', () => {
    const state = makeState()
    const before = structuredClone(state)
    const result = applyDelivery(state, { batRuns: 4 })

    expect(state).toEqual(before)
    expect(result.state).not.toBe(state)
    expect(result.state.teams).not.toBe(state.teams)
    expect(result.event.scoreAfter).toEqual({ runs: 4, wickets: 0, legalBalls: 1 })
  })
})
