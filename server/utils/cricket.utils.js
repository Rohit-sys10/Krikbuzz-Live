export const SUPPORTED_BAT_RUNS = [0, 1, 2, 3, 4, 6]
export const SUPPORTED_DISMISSALS = ['bowled', 'caught', 'lbw', 'stumped', 'hit-wicket']
export const SUPPORTED_EXTRAS = ['wide', 'no-ball', 'bye', 'leg-bye']

export function isSafeNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0
}

export function formatOvers(legalBalls) {
  if (!isSafeNonNegativeInteger(legalBalls)) {
    throw new TypeError('legalBalls must be a non-negative safe integer.')
  }
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

export function calculateRunRate(runs, legalBalls) {
  if (!isSafeNonNegativeInteger(runs) || !isSafeNonNegativeInteger(legalBalls)) {
    throw new TypeError('runs and legalBalls must be non-negative safe integers.')
  }
  return legalBalls === 0 ? 0 : (runs * 6) / legalBalls
}

export function getPlayerReference(player) {
  return { id: player.id, name: player.name }
}

export function getEligibleBowlers(team) {
  return team.players.filter(
    (player) =>
      player.bowlingStyle !== 'none' ||
      player.role === 'bowler' ||
      player.role === 'all-rounder',
  )
}

export function getNextBatter(team, battingOrder) {
  const player = team.players.find((candidate, index) => {
    const order = Number.isSafeInteger(candidate.battingOrder) ? candidate.battingOrder : index + 1
    return order === battingOrder
  })

  if (!player) {
    throw new RangeError(`No batter is available at batting order ${battingOrder}.`)
  }
  return player
}

export function getBowlerRuns({ batRuns, extras, extraType }) {
  const nonBowlerExtras = extraType === 'bye' || extraType === 'leg-bye' ? extras : 0
  return batRuns + extras - nonBowlerExtras
}

export function getCompletedRuns({ batRuns, extras, extraType }) {
  const penalty = extraType === 'wide' || extraType === 'no-ball' ? 1 : 0
  return batRuns + extras - penalty
}
