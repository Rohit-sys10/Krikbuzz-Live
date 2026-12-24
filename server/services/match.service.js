import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { Ball } from '../models/Ball.js'
import { BallArchive } from '../models/BallArchive.js'
import { Match } from '../models/Match.js'
import { readArchivedAndLiveBallsAfter, readBallsBefore } from './ballArchive.service.js'
import { applyDelivery } from '../engines/cricket.engine.js'
import {
  calculateRunRate,
  formatOvers,
  getEligibleBowlers,
  getNextBatter,
  getPlayerReference,
  isSafeNonNegativeInteger,
} from '../utils/cricket.utils.js'
import { matchIdSchema } from '../validators/match.validator.js'
import { DEMO_TEAMS } from '../data/demoTeams.js'
import { broadcastMatchEvent } from './websocket.service.js'
import {
  getPredictionWindow,
  settlePendingPredictionsForOver,
  voidPendingPredictionsForCycle,
  voidPendingPredictionsForOver,
} from './prediction.service.js'

const MAX_TRANSACTION_ATTEMPTS = 8
const MAX_COMMIT_ATTEMPTS = 5

const MATCH_STATE_FIELDS = [
  'status',
  'innings',
  'battingTeam',
  'bowlingTeam',
  'runs',
  'wickets',
  'legalBalls',
  'deliveryAttempts',
  'lastSeq',
  'striker',
  'nonStriker',
  'bowler',
  'freeHit',
  'target',
  'playerStats',
  'inningsHistory',
  'result',
]

class RetryableMatchWriteError extends Error {
  constructor(message) {
    super(message)
    this.name = 'RetryableMatchWriteError'
    this.retryable = true
  }
}

function hasErrorLabel(error, label) {
  return typeof error?.hasErrorLabel === 'function' && error.hasErrorLabel(label)
}

function isDuplicateSequence(error) {
  return (
    error?.code === 11000 &&
    ((error.keyPattern?.matchId === 1 && error.keyPattern?.seq === 1) ||
      String(error.message).includes('matchId_1_seq_1'))
  )
}

function isRetryableTransactionError(error) {
  return (
    error?.retryable === true ||
    error?.code === 112 ||
    error?.code === 251 ||
    isDuplicateSequence(error) ||
    hasErrorLabel(error, 'TransientTransactionError')
  )
}

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

export async function assertTransactionSupport() {
  const database = mongoose.connection.db
  if (!database) throw new Error('MongoDB must be connected before checking transaction support.')
  const hello = await database.admin().command({ hello: 1 })
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error('Transactional match services require a MongoDB replica set or mongos.')
  }
}

async function commitWithRetry(session) {
  for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt += 1) {
    try {
      await session.commitTransaction()
      return
    } catch (error) {
      if (!hasErrorLabel(error, 'UnknownTransactionCommitResult') || attempt === MAX_COMMIT_ATTEMPTS) {
        throw error
      }
      await pause(attempt * 10)
    }
  }
}

async function runTransaction(work, { resolveUnknownCommit } = {}) {
  let finalError
  let unknownCommit

  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    const session = await mongoose.startSession()
    let result
    try {
      session.startTransaction()
      result = await work(session)
      await commitWithRetry(session)
      return result
    } catch (error) {
      finalError = error
      if (hasErrorLabel(error, 'UnknownTransactionCommitResult')) {
        unknownCommit = { error, result, abortError: null }
        if (session.inTransaction()) {
          try {
            await session.abortTransaction()
          } catch (abortError) {
            unknownCommit.abortError = abortError
          }
        }
        break
      }
      if (session.inTransaction()) {
        try {
          await session.abortTransaction()
        } catch (abortError) {
          throw new AggregateError(
            [error, abortError],
            'The transaction failed and its abort could not be confirmed.',
          )
        }
      }

      if (!isRetryableTransactionError(error) || attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw error
      }
      await pause(Math.min(attempt * 15, 100))
    } finally {
      await session.endSession()
    }
  }

  if (unknownCommit) {
    if (resolveUnknownCommit && unknownCommit.result) {
      try {
        if (await resolveUnknownCommit(unknownCommit.result)) return unknownCommit.result
      } catch (resolutionError) {
        throw new AggregateError(
          [unknownCommit.error, unknownCommit.abortError, resolutionError].filter(Boolean),
          'The transaction commit result is unknown and could not be resolved.',
        )
      }
    }
    if (unknownCommit.abortError) {
      throw new AggregateError(
        [unknownCommit.error, unknownCommit.abortError],
        'The transaction commit result is unknown and its abort could not be confirmed.',
      )
    }
    throw unknownCommit.error
  }

  throw finalError
}

function normalizeMatchId(matchId) {
  return matchIdSchema.parse(matchId)
}

function matchStateForUpdate(state) {
  return Object.fromEntries(MATCH_STATE_FIELDS.map((field) => [field, state[field]]))
}

function buildScoreboard(state) {
  return {
    matchId: state.matchId,
    cycle: state.cycle,
    status: state.status,
    innings: state.innings,
    battingTeam: state.battingTeam,
    bowlingTeam: state.bowlingTeam,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: formatOvers(state.legalBalls),
    runRate: calculateRunRate(state.runs, state.legalBalls),
    maxOvers: state.maxOvers,
    target: state.target,
    striker: state.striker,
    nonStriker: state.nonStriker,
    bowler: state.bowler,
    freeHit: state.freeHit,
    lastSeq: state.lastSeq,
    result: state.result,
  }
}

function buildBroadcastScoreboard(state) {
  const scoreboard = buildScoreboard(state)
  return {
    ...scoreboard,
    teams: state.teams.map((team) => ({
      id: team.id,
      name: team.name,
      shortName: team.shortName,
      players: team.players.map((player) => ({
        id: player.id,
        name: player.name,
        battingOrder: player.battingOrder,
      })),
    })),
    playerStats: (state.playerStats ?? []).map(({ playerId, batting, bowling }) => ({
      playerId,
      batting: {
        runs: batting.runs,
        balls: batting.balls,
        fours: batting.fours,
        sixes: batting.sixes,
      },
      bowling: {
        legalBalls: bowling.legalBalls,
        runs: bowling.runs,
        wickets: bowling.wickets,
      },
    })),
    inningsHistory: (state.inningsHistory ?? []).map((innings) => ({
      innings: innings.innings,
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      runs: innings.runs,
      wickets: innings.wickets,
      legalBalls: innings.legalBalls,
      overs: formatOvers(innings.legalBalls),
      target: innings.target,
    })),
  }
}

function broadcastPredictionWindow(state) {
  broadcastMatchEvent(state.matchId, {
    type: 'prediction-window',
    matchId: state.matchId,
    ...getPredictionWindow(state),
    updatedAtMs: Date.now(),
  })
}

function makeInitialDemoMatch(maxOvers) {
  const teams = structuredClone(DEMO_TEAMS)
  const firstBattingTeam = teams[0]
  const firstBowlingTeam = teams[1]
  const openingBowler = getEligibleBowlers(firstBowlingTeam)[0]

  return {
    matchId: 'demo',
    cycle: 1,
    teams,
    format: 'T20',
    status: 'upcoming',
    innings: 1,
    battingTeam: firstBattingTeam.id,
    bowlingTeam: firstBowlingTeam.id,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveryAttempts: 0,
    lastSeq: 0,
    maxOvers,
    striker: getPlayerReference(getNextBatter(firstBattingTeam, 1)),
    nonStriker: getPlayerReference(getNextBatter(firstBattingTeam, 2)),
    bowler: getPlayerReference(openingBowler),
    freeHit: false,
    target: null,
    playerStats: [],
    inningsHistory: [],
    result: null,
  }
}

export async function initializeDemoMatch({ maxOvers = env.demoMaxOvers } = {}) {
  if (!isSafeNonNegativeInteger(maxOvers) || maxOvers < 1) {
    throw new TypeError('maxOvers must be a positive safe integer.')
  }

  const initialState = makeInitialDemoMatch(maxOvers)
  try {
    const match = await Match.findOneAndUpdate(
      { matchId: 'demo' },
      { $setOnInsert: initialState },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
    ).lean()
    if (!match) throw new Error('Demo match initialization returned no match document.')
    return match
  } catch (error) {
    if (error?.code !== 11000) throw error
    const existing = await Match.findOne({ matchId: 'demo' }).lean()
    if (!existing) throw error
    return existing
  }
}

export async function listMatches() {
  return Match.find().sort({ matchId: 1 }).lean()
}

export async function getMatchById(matchId) {
  return Match.findOne({ matchId: normalizeMatchId(matchId) }).lean()
}

export async function listBallsAfter(matchId, since = 0) {
  if (!isSafeNonNegativeInteger(since)) {
    throw new TypeError('since must be a non-negative safe integer.')
  }

  return readArchivedAndLiveBallsAfter(normalizeMatchId(matchId), since)
}

export async function listBallsBefore(matchId, before, limit = 60) {
  if (!isSafeNonNegativeInteger(before) || before < 1) {
    throw new TypeError('before must be a positive safe integer.')
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new TypeError('limit must be an integer from 1 through 100.')
  }
  return readBallsBefore(normalizeMatchId(matchId), before, limit)
}

export async function processDelivery(matchId, deliveryOutcome) {
  const normalizedMatchId = normalizeMatchId(matchId)

  const result = await runTransaction(async (session) => {
    const match = await Match.findOne({ matchId: normalizedMatchId }).session(session).lean()
    if (!match) throw new Error(`Match "${normalizedMatchId}" was not found.`)
    if (match.status === 'completed') {
      throw new Error(`Match "${normalizedMatchId}" is complete; start its next cycle first.`)
    }

    const latestBall = await Ball.findOne({ matchId: normalizedMatchId })
      .sort({ seq: -1 })
      .select({ seq: 1, _id: 0 })
      .session(session)
      .lean()
    const latestArchive = await BallArchive.findOne({ matchId: normalizedMatchId })
      .sort({ lastSeq: -1 })
      .select({ lastSeq: 1, _id: 0 })
      .session(session)
      .lean()
    const lastCommittedSeq = Math.max(latestBall?.seq ?? 0, latestArchive?.lastSeq ?? 0)
    if (match.lastSeq !== lastCommittedSeq) {
      throw new Error(
        `Match sequence state is inconsistent: lastSeq=${match.lastSeq}, last committed ball=${lastCommittedSeq}.`,
      )
    }

    const { event, state, transition } = applyDelivery(match, deliveryOutcome)
    if (event.seq !== lastCommittedSeq + 1) {
      throw new Error('The engine generated a sequence other than last committed seq plus one.')
    }

    await new Ball(event).save({ session })
    let settledPredictionCount = 0
    let voidedPredictionCount = 0
    if (transition.overCompleted || transition.inningsCompleted) {
      const [overTotals] = await Ball.aggregate([
        {
          $match: {
            matchId: normalizedMatchId,
            cycle: event.cycle,
            innings: event.innings,
            over: event.over,
          },
        },
        {
          $group: {
            _id: null,
            actualRuns: { $sum: '$totalRuns' },
            legalDeliveries: { $sum: { $cond: ['$isLegal', 1, 0] } },
            deliveryCount: { $sum: 1 },
          },
        },
      ]).session(session)
      const hasFinalResult =
        overTotals?.deliveryCount > 0 &&
        (transition.inningsCompleted || overTotals.legalDeliveries >= 6) &&
        Number.isSafeInteger(overTotals.actualRuns)

      if (hasFinalResult) {
        settledPredictionCount = await settlePendingPredictionsForOver({
          match: match._id,
          cycle: event.cycle,
          innings: event.innings,
          over: event.over,
          actualRuns: overTotals.actualRuns,
          session,
        })
      } else {
        voidedPredictionCount = await voidPendingPredictionsForOver({
          match: match._id,
          cycle: event.cycle,
          innings: event.innings,
          over: event.over,
          session,
        })
      }
    }

    const update = await Match.updateOne(
      { _id: match._id, lastSeq: lastCommittedSeq },
      { $set: matchStateForUpdate(state) },
      { session, runValidators: true },
    )
    if (update.matchedCount !== 1) {
      throw new RetryableMatchWriteError('Match state changed during delivery processing.')
    }

    return {
      event,
      scoreboard: buildScoreboard(state),
      transition,
      state,
      settledPredictionCount,
      voidedPredictionCount,
    }
  }, {
    resolveUnknownCommit: async ({ event }) => {
      const [committedBall, currentMatch] = await Promise.all([
        Ball.findOne({ matchId: normalizedMatchId, seq: event.seq }).lean(),
        Match.findOne({ matchId: normalizedMatchId }).select({ lastSeq: 1 }).lean(),
      ])
      return Boolean(
        committedBall &&
          currentMatch?.lastSeq >= event.seq &&
          committedBall.cycle === event.cycle &&
          committedBall.innings === event.innings &&
          committedBall.over === event.over &&
          committedBall.deliveryInOver === event.deliveryInOver &&
          committedBall.batRuns === event.batRuns &&
          committedBall.extras === event.extras &&
          committedBall.extraType === event.extraType &&
          committedBall.totalRuns === event.totalRuns &&
          committedBall.isWicket === event.isWicket &&
          committedBall.dismissalType === event.dismissalType &&
          committedBall.isLegal === event.isLegal &&
          committedBall.commentary === event.commentary &&
          committedBall.batter.id === event.batter.id &&
          committedBall.bowler.id === event.bowler.id &&
          committedBall.scoreAfter.runs === event.scoreAfter.runs &&
          committedBall.scoreAfter.wickets === event.scoreAfter.wickets &&
          committedBall.scoreAfter.legalBalls === event.scoreAfter.legalBalls,
      )
    },
  })

  broadcastMatchEvent(normalizedMatchId, {
    type: 'ball',
    seq: result.event.seq,
    publishedAtMs: Date.now(),
    ...result.event,
    scoreboard: buildBroadcastScoreboard(result.state),
  })
  if (result.event.deliveryInOver === 1) {
    broadcastMatchEvent(normalizedMatchId, {
      type: 'prediction-window',
      matchId: normalizedMatchId,
      cycle: result.event.cycle,
      innings: result.event.innings,
      over: result.event.over,
      open: false,
      updatedAtMs: Date.now(),
    })
  }
  if (result.transition.overCompleted || result.transition.inningsCompleted) {
    broadcastPredictionWindow(result.state)
  }
  if (result.settledPredictionCount > 0) {
    broadcastMatchEvent(normalizedMatchId, {
      type: 'leaderboard',
      matchId: normalizedMatchId,
      cycle: result.event.cycle,
      innings: result.event.innings,
      over: result.event.over,
      updatedAtMs: Date.now(),
    })
  }
  return result
}

export async function advanceDemoCycle(matchId = 'demo') {
  const normalizedMatchId = normalizeMatchId(matchId)
  let cycleAdvanced = false

  const nextState = await runTransaction(async (session) => {
    cycleAdvanced = false
    const match = await Match.findOne({ matchId: normalizedMatchId }).session(session).lean()
    if (!match) throw new Error(`Match "${normalizedMatchId}" was not found.`)
    if (match.status !== 'completed') return match
    if (!Number.isSafeInteger(match.cycle + 1)) {
      throw new RangeError('Match cycle cannot be incremented safely.')
    }

    const battingTeam = match.teams[0]
    const bowlingTeam = match.teams[1]
    const nextState = {
      ...match,
      cycle: match.cycle + 1,
      status: 'upcoming',
      innings: 1,
      battingTeam: battingTeam.id,
      bowlingTeam: bowlingTeam.id,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      deliveryAttempts: 0,
      striker: getPlayerReference(getNextBatter(battingTeam, 1)),
      nonStriker: getPlayerReference(getNextBatter(battingTeam, 2)),
      bowler: getPlayerReference(getEligibleBowlers(bowlingTeam)[0]),
      freeHit: false,
      target: null,
      playerStats: [],
      inningsHistory: [],
      result: null,
    }

    await voidPendingPredictionsForCycle({
      match: match._id,
      cycle: match.cycle,
      session,
    })
    const update = await Match.updateOne(
      {
        _id: match._id,
        status: 'completed',
        cycle: match.cycle,
        lastSeq: match.lastSeq,
      },
      {
        $set: {
          ...matchStateForUpdate(nextState),
          cycle: nextState.cycle,
        },
      },
      { session, runValidators: true },
    )
    if (update.matchedCount !== 1) {
      throw new RetryableMatchWriteError('Match cycle changed during restart.')
    }
    cycleAdvanced = true
    return nextState
  })
  if (cycleAdvanced) broadcastPredictionWindow(nextState)
  return nextState
}
