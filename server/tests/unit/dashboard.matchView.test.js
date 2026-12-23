import { describe, expect, it } from 'vitest'
import {
  formatBallNotation,
  getCurrentAndPreviousOverBalls,
  groupCommentaryBalls,
} from '../../../client/src/utils/matchView.js'

const match = { cycle: 2, innings: 2, status: 'live', legalBalls: 14 }

function ball(over, deliveryInOver, overrides = {}) {
  return {
    cycle: 2,
    innings: 2,
    over,
    deliveryInOver,
    seq: over * 10 + deliveryInOver,
    ...overrides,
  }
}

describe('dashboard commentary presentation', () => {
  it('limits the default feed to the current and preceding over in the active innings/cycle', () => {
    const deliveries = [
      ball(3, 1),
      ball(3, 2, { extraType: 'wide', isLegal: false }),
      ball(3, 3, { extraType: 'no-ball', isLegal: false }),
      ball(2, 6, { isWicket: true }),
      ball(1, 1),
      ball(2, 1, { cycle: 1 }),
      ball(2, 2, { innings: 1 }),
    ]

    expect(getCurrentAndPreviousOverBalls(match, deliveries)).toEqual(deliveries.slice(0, 4))
  })

  it('groups newest overs first while preserving persisted delivery order within each over', () => {
    const groups = groupCommentaryBalls([
      ball(2, 2),
      ball(3, 3, { extraType: 'wide', isLegal: false }),
      ball(3, 1),
      ball(3, 2, { isWicket: true }),
    ])

    expect(groups.map(({ over, deliveries }) => [
      over,
      deliveries.map((delivery) => delivery.deliveryInOver),
    ])).toEqual([
      [3, [1, 2, 3]],
      [2, [2]],
    ])
    expect(formatBallNotation(ball(3, 3))).toBe('3.3')
    expect(formatBallNotation(ball(3, 4, { isLegal: false }))).toBe('3.4')
    expect(formatBallNotation({ over: 0, deliveryInOver: 1 })).toBe('—')
  })
})
