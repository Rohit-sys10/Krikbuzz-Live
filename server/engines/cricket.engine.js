import {
  SUPPORTED_BAT_RUNS,
  SUPPORTED_DISMISSALS,
  SUPPORTED_EXTRAS,
  calculateRunRate,
  getBowlerRuns,
  getCompletedRuns,
  getEligibleBowlers,
  getNextBatter,
  getPlayerReference,
  isSafeNonNegativeInteger,
} from '../utils/cricket.utils.js'

const OUTCOME_FIELDS = new Set([
  'batRuns',
  'extras',
  'extraType',
  'totalRuns',
  'isLegal',
  'isWicket',
  'dismissalType',
  'commentary',
])

function assertInteger(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new TypeError(`${name} must be a safe integer between ${min} and ${max}.`)
  }
}

function findTeam(state, teamId) {
  return state.teams.find((team) => team.id === teamId)
}

function validateTeam(team, allPlayerIds) {
  if (
    !team ||
    typeof team.id !== 'string' ||
    typeof team.name !== 'string' ||
    !Array.isArray(team.players) ||
    team.players.length < 11
  ) {
    throw new TypeError('Each team must have an id, name and at least 11 players.')
  }

  const battingOrders = new Set()
  for (const [index, player] of team.players.entries()) {
    if (
      !player ||
      typeof player.id !== 'string' ||
      player.id.length === 0 ||
      typeof player.name !== 'string' ||
      player.name.length === 0 ||
      allPlayerIds.has(player.id)
    ) {
      throw new TypeError('Player identifiers must be unique and each player must have an id and name.')
    }

    allPlayerIds.add(player.id)
    const battingOrder = Number.isSafeInteger(player.battingOrder) ? player.battingOrder : index + 1
    assertInteger(battingOrder, `${player.id}.battingOrder`, { min: 1 })
    if (battingOrders.has(battingOrder)) {
      throw new TypeError('Player batting orders must be unique within a team.')
    }
    battingOrders.add(battingOrder)
  }
  for (let order = 1; order <= 11; order += 1) {
    if (!battingOrders.has(order)) {
      throw new TypeError('Each team must have batting-order positions 1 through 11.')
    }
  }

  if (getEligibleBowlers(team).length < 2) {
    throw new TypeError('Each team must have at least two eligible bowlers.')
  }
}

function validatePlayerReference(reference, team, label) {
  if (
    !reference ||
    typeof reference.id !== 'string' ||
    typeof reference.name !== 'string' ||
    !team.players.some((player) => player.id === reference.id && player.name === reference.name)
  ) {
    throw new TypeError(`${label} must reference a player in the appropriate team.`)
  }
}

function validateState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new TypeError('Match state must be an object.')
  }
  if (
    typeof state.matchId !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(state.matchId) ||
    state.matchId.length > 64
  ) {
    throw new TypeError('matchId must be a normalized public match identifier.')
  }
  assertInteger(state.cycle, 'cycle', { min: 1 })
  assertInteger(state.lastSeq, 'lastSeq')
  assertInteger(state.innings, 'innings', { min: 1, max: 2 })
  assertInteger(state.runs, 'runs')
  assertInteger(state.wickets, 'wickets', { max: 10 })
  assertInteger(state.legalBalls, 'legalBalls')
  assertInteger(state.deliveryAttempts, 'deliveryAttempts')
  assertInteger(state.maxOvers, 'maxOvers', { min: 1 })

  if (!Number.isSafeInteger(state.maxOvers * 6)) {
    throw new TypeError('maxOvers is too large to calculate a legal-ball limit.')
  }
  if (state.legalBalls >= state.maxOvers * 6) {
    throw new TypeError('The innings has already reached its configured legal-ball limit.')
  }
  if (state.wickets >= 10) {
    throw new TypeError('The innings has already lost all 10 wickets.')
  }
  if (state.deliveryAttempts < state.legalBalls % 6) {
    throw new TypeError('deliveryAttempts cannot be less than legal balls bowled in the current over.')
  }
  if (!Array.isArray(state.teams) || state.teams.length !== 2) {
    throw new TypeError('Match state must contain exactly two teams.')
  }
  if (!Array.isArray(state.playerStats) || !Array.isArray(state.inningsHistory)) {
    throw new TypeError('playerStats and inningsHistory must be arrays.')
  }
  if (typeof state.freeHit !== 'boolean') {
    throw new TypeError('freeHit must be a boolean.')
  }
  if (state.status !== 'upcoming' && state.status !== 'live') {
    throw new TypeError('Only upcoming or live matches can accept a delivery.')
  }

  const allPlayerIds = new Set()
  for (const team of state.teams) validateTeam(team, allPlayerIds)
  if (state.teams[0].id === state.teams[1].id) {
    throw new TypeError('Team identifiers must be unique.')
  }

  const battingTeam = findTeam(state, state.battingTeam)
  const bowlingTeam = findTeam(state, state.bowlingTeam)
  if (!battingTeam || !bowlingTeam || battingTeam.id === bowlingTeam.id) {
    throw new TypeError('battingTeam and bowlingTeam must identify the two opposing teams.')
  }
  validatePlayerReference(state.striker, battingTeam, 'striker')
  validatePlayerReference(state.nonStriker, battingTeam, 'nonStriker')
  if (state.striker.id === state.nonStriker.id) {
    throw new TypeError('striker and nonStriker must be different players.')
  }
  validatePlayerReference(state.bowler, bowlingTeam, 'bowler')
  if (!getEligibleBowlers(bowlingTeam).some((player) => player.id === state.bowler.id)) {
    throw new TypeError('bowler must be eligible to bowl.')
  }

  if (state.innings === 1 && state.target !== null) {
    throw new TypeError('The first innings cannot have a target.')
  }
  if (state.innings === 2) {
    assertInteger(state.target, 'target', { min: 1 })
    if (state.runs >= state.target) {
      throw new TypeError('A chase at or above its target must already be complete.')
    }
  }

  const statPlayerIds = new Set()
  for (const stats of state.playerStats) {
    if (!stats || !allPlayerIds.has(stats.playerId)) {
      throw new TypeError('Player statistics must refer to a player in this match.')
    }
    if (statPlayerIds.has(stats.playerId)) {
      throw new TypeError('Player statistics must have one entry per player.')
    }
    statPlayerIds.add(stats.playerId)
    for (const [section, fields] of Object.entries({
      batting: ['runs', 'balls', 'fours', 'sixes'],
      bowling: ['legalBalls', 'runs', 'wickets'],
    })) {
      if (!stats[section]) throw new TypeError(`${section} statistics are required.`)
      for (const field of fields) {
        assertInteger(stats[section][field], `${stats.playerId}.${section}.${field}`)
      }
    }
  }
}

function normalizeOutcome(outcome, state) {
  if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) {
    throw new TypeError('Delivery outcome must be an object.')
  }
  for (const field of Object.keys(outcome)) {
    if (!OUTCOME_FIELDS.has(field)) throw new TypeError(`Unsupported delivery field: ${field}.`)
  }

  const batRuns = outcome.batRuns
  const extras = outcome.extras ?? 0
  const extraType = outcome.extraType ?? null
  const isWicket = outcome.isWicket ?? false
  const dismissalType = outcome.dismissalType ?? null
  const isLegal = extraType !== 'wide' && extraType !== 'no-ball'
  const totalRuns = batRuns + extras

  if (!SUPPORTED_BAT_RUNS.includes(batRuns)) {
    throw new TypeError('batRuns must be one of 0, 1, 2, 3, 4 or 6.')
  }
  if (!isSafeNonNegativeInteger(extras)) {
    throw new TypeError('extras must be a non-negative safe integer.')
  }
  if (extraType !== null && !SUPPORTED_EXTRAS.includes(extraType)) {
    throw new TypeError('extraType is not supported.')
  }
  if (extraType === null && extras !== 0) {
    throw new TypeError('extras require a supported extraType.')
  }
  if (extraType !== null && extras < 1) {
    throw new TypeError('A supported extraType must include at least one extra run.')
  }
  if ((extraType === 'wide' || extraType === 'bye' || extraType === 'leg-bye') && batRuns !== 0) {
    throw new TypeError(`${extraType} deliveries cannot include batter runs.`)
  }
  if (outcome.isLegal !== undefined && outcome.isLegal !== isLegal) {
    throw new TypeError('isLegal contradicts the selected extraType.')
  }
  if (outcome.totalRuns !== undefined && outcome.totalRuns !== totalRuns) {
    throw new TypeError('totalRuns must equal batRuns plus extras.')
  }
  if (typeof isWicket !== 'boolean') {
    throw new TypeError('isWicket must be a boolean.')
  }
  if (isWicket) {
    if (!SUPPORTED_DISMISSALS.includes(dismissalType)) {
      throw new TypeError('dismissalType is not supported by this engine.')
    }
    if (extraType === 'no-ball' || state.freeHit) {
      throw new TypeError('Wickets are not allowed on no-balls or free hits in this rules subset.')
    }
    if (extraType === 'wide' && dismissalType !== 'stumped') {
      throw new TypeError('Only stumping is supported as a dismissal on a wide.')
    }
    if (batRuns !== 0 || getCompletedRuns({ batRuns, extras, extraType }) !== 0) {
      throw new TypeError('Wicket deliveries cannot include completed runs in this rules subset.')
    }
  } else if (dismissalType !== null) {
    throw new TypeError('dismissalType requires isWicket to be true.')
  }
  if (outcome.commentary !== undefined && outcome.commentary !== null && typeof outcome.commentary !== 'string') {
    throw new TypeError('commentary must be a string or null.')
  }
  if (typeof outcome.commentary === 'string' && outcome.commentary.trim().length > 1000) {
    throw new TypeError('commentary must be at most 1000 characters.')
  }

  return {
    batRuns,
    extras,
    extraType,
    totalRuns,
    isWicket,
    dismissalType,
    isLegal,
    commentary: outcome.commentary?.trim() || null,
  }
}

function getOrCreatePlayerStats(state, playerId) {
  let stats = state.playerStats.find((entry) => entry.playerId === playerId)
  if (!stats) {
    stats = {
      playerId,
      batting: { runs: 0, balls: 0, fours: 0, sixes: 0 },
      bowling: { legalBalls: 0, runs: 0, wickets: 0 },
    }
    state.playerStats.push(stats)
  }
  return stats
}

function addInningsScorecard(state) {
  state.inningsHistory.push({
    innings: state.innings,
    battingTeam: state.battingTeam,
    bowlingTeam: state.bowlingTeam,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    target: state.target,
    playerStats: structuredClone(state.playerStats),
  })
}

function getOpeningPlayers(team) {
  return [
    getNextBatter(team, 1),
    getNextBatter(team, 2),
  ]
}

function getFirstEligibleBowler(team) {
  const bowler = getEligibleBowlers(team)[0]
  if (!bowler) throw new TypeError('The bowling team has no eligible bowlers.')
  return bowler
}

function selectNextBowler(team, currentBowlerId) {
  const bowlers = getEligibleBowlers(team)
  const currentIndex = bowlers.findIndex((player) => player.id === currentBowlerId)
  if (bowlers.length < 2 || currentIndex < 0) {
    throw new TypeError('A different eligible bowler is required after each completed over.')
  }
  return bowlers[(currentIndex + 1) % bowlers.length]
}

function rotateStrike(state) {
  const previousStriker = state.striker
  state.striker = state.nonStriker
  state.nonStriker = previousStriker
}

function finishInnings(state, transition) {
  addInningsScorecard(state)
  transition.inningsCompleted = true

  if (state.innings === 1) {
    const nextBattingTeam = findTeam(state, state.bowlingTeam)
    const nextBowlingTeam = findTeam(state, state.battingTeam)
    const [striker, nonStriker] = getOpeningPlayers(nextBattingTeam)
    const bowler = getFirstEligibleBowler(nextBowlingTeam)
    const firstInningsRuns = state.runs

    state.innings = 2
    state.battingTeam = nextBattingTeam.id
    state.bowlingTeam = nextBowlingTeam.id
    state.runs = 0
    state.wickets = 0
    state.legalBalls = 0
    state.deliveryAttempts = 0
    state.striker = getPlayerReference(striker)
    state.nonStriker = getPlayerReference(nonStriker)
    state.bowler = getPlayerReference(bowler)
    state.freeHit = false
    state.target = firstInningsRuns + 1
    state.playerStats = []
    transition.inningsChanged = true
    return
  }

  if (state.runs >= state.target) {
    state.result = {
      type: 'wickets',
      winnerTeam: state.battingTeam,
      margin: 10 - state.wickets,
    }
  } else if (state.runs === state.target - 1) {
    state.result = { type: 'tie', winnerTeam: null, margin: 0 }
  } else {
    state.result = {
      type: 'runs',
      winnerTeam: state.bowlingTeam,
      margin: state.target - 1 - state.runs,
    }
  }
  if (state.wickets === 10) {
    state.striker = null
    state.nonStriker = null
  }
  state.status = 'completed'
  transition.matchCompleted = true
}

/**
 * Apply one validated delivery outcome to a plain Match-shaped state.
 * Returns a Ball-shaped event, a new state, and transition flags.
 */
export function applyDelivery(matchState, deliveryOutcome) {
  validateState(matchState)
  if (matchState.lastSeq === Number.MAX_SAFE_INTEGER) {
    throw new RangeError('lastSeq cannot be incremented safely.')
  }
  if (matchState.deliveryAttempts === Number.MAX_SAFE_INTEGER) {
    throw new RangeError('deliveryAttempts cannot be incremented safely.')
  }

  const outcome = normalizeOutcome(deliveryOutcome, matchState)
  const state = structuredClone(matchState)
  const battingStats = getOrCreatePlayerStats(state, state.striker.id).batting
  const bowlingStats = getOrCreatePlayerStats(state, state.bowler.id).bowling
  const event = {
    matchId: state.matchId,
    seq: state.lastSeq + 1,
    cycle: state.cycle,
    innings: state.innings,
    over: Math.floor(state.legalBalls / 6) + 1,
    deliveryInOver: state.deliveryAttempts + 1,
    batRuns: outcome.batRuns,
    extras: outcome.extras,
    extraType: outcome.extraType,
    totalRuns: outcome.totalRuns,
    isWicket: outcome.isWicket,
    dismissalType: outcome.dismissalType,
    isLegal: outcome.isLegal,
    batter: getPlayerReference(state.striker),
    bowler: getPlayerReference(state.bowler),
    commentary: outcome.commentary,
    scoreAfter: {
      runs: state.runs + outcome.totalRuns,
      wickets: state.wickets + Number(outcome.isWicket),
      legalBalls: state.legalBalls + Number(outcome.isLegal),
    },
  }

  if (!isSafeNonNegativeInteger(event.scoreAfter.runs)) {
    throw new RangeError('The resulting score exceeds the safe integer range.')
  }
  if (event.scoreAfter.wickets > 10) {
    throw new TypeError('An innings cannot exceed 10 wickets.')
  }
  if (event.scoreAfter.legalBalls > state.maxOvers * 6) {
    throw new TypeError('The delivery exceeds the configured innings limit.')
  }

  battingStats.runs += outcome.batRuns
  if (outcome.extraType !== 'wide') battingStats.balls += 1
  if (outcome.batRuns === 4) battingStats.fours += 1
  if (outcome.batRuns === 6) battingStats.sixes += 1
  bowlingStats.legalBalls += Number(outcome.isLegal)
  bowlingStats.runs += getBowlerRuns(outcome)
  bowlingStats.wickets += Number(outcome.isWicket)
  for (const [label, value] of [
    ['batting runs', battingStats.runs],
    ['balls faced', battingStats.balls],
    ['fours', battingStats.fours],
    ['sixes', battingStats.sixes],
    ['bowling legal balls', bowlingStats.legalBalls],
    ['bowling runs', bowlingStats.runs],
    ['bowling wickets', bowlingStats.wickets],
  ]) {
    if (!isSafeNonNegativeInteger(value)) {
      throw new RangeError(`${label} exceeds the safe integer range.`)
    }
  }

  state.runs = event.scoreAfter.runs
  state.wickets = event.scoreAfter.wickets
  state.legalBalls = event.scoreAfter.legalBalls
  state.deliveryAttempts += 1
  state.lastSeq = event.seq
  state.status = 'live'
  state.freeHit = outcome.extraType === 'no-ball' ? true : outcome.isLegal ? false : state.freeHit

  const completedRuns = getCompletedRuns(outcome)
  if (completedRuns % 2 === 1) {
    rotateStrike(state)
  }

  if (outcome.isWicket && state.wickets < 10) {
    const battingTeam = findTeam(state, state.battingTeam)
    const nextBatter = getNextBatter(battingTeam, state.wickets + 2)
    state.striker = getPlayerReference(nextBatter)
  }

  const overCompleted = outcome.isLegal && state.legalBalls % 6 === 0
  if (overCompleted) {
    state.deliveryAttempts = 0
    rotateStrike(state)
  }

  const chaseComplete = state.innings === 2 && state.runs >= state.target
  const inningsLimitReached = state.wickets === 10 || state.legalBalls === state.maxOvers * 6
  const transition = {
    overCompleted,
    inningsCompleted: false,
    inningsChanged: false,
    matchCompleted: false,
  }

  if (chaseComplete || inningsLimitReached) {
    finishInnings(state, transition)
  } else if (overCompleted) {
    const bowlingTeam = findTeam(state, state.bowlingTeam)
    const nextBowler = selectNextBowler(bowlingTeam, state.bowler.id)
    state.bowler = getPlayerReference(nextBowler)
  }

  return { event, state, transition }
}
