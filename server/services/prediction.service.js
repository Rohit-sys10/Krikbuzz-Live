import { Ball } from '../models/Ball.js'
import { Match } from '../models/Match.js'
import { PREDICTION_BUCKETS, Prediction } from '../models/Prediction.js'
import { User } from '../models/User.js'
import { HttpError } from '../utils/HttpError.js'
import { matchIdSchema } from '../validators/match.validator.js'
import { runMatchTransaction, serializeMatchWrite } from './matchWrite.js'
import { readArchivedAndLiveBallsAfter } from './ballArchive.service.js'

const LEADERBOARD_STATUSES = ['settled', 'scored']

export function predictionBucketForRuns(runs) {
  if (!Number.isSafeInteger(runs) || runs < 0) {
    throw new TypeError('runs must be a non-negative safe integer.')
  }
  if (runs <= 5) return '0-5'
  if (runs <= 10) return '6-10'
  return '11+'
}

export function scorePredictionBucket(predictedBucket, actualBucket) {
  const predictedIndex = PREDICTION_BUCKETS.indexOf(predictedBucket)
  const actualIndex = PREDICTION_BUCKETS.indexOf(actualBucket)
  if (predictedIndex < 0 || actualIndex < 0) {
    throw new TypeError('Predicted and actual buckets must be supported prediction buckets.')
  }
  const distance = Math.abs(predictedIndex - actualIndex)
  return distance === 0 ? 10 : distance === 1 ? 3 : 0
}

export function getPredictionWindow(match) {
  const over = Math.floor(match.legalBalls / 6) + 1
  const open =
    (match.status === 'upcoming' || match.status === 'live') &&
    match.wickets < 10 &&
    match.legalBalls < match.maxOvers * 6 &&
    match.deliveryAttempts === 0
  return {
    cycle: match.cycle,
    innings: match.innings,
    over,
    open,
  }
}

export async function settlePendingPredictionsForOver({
  match,
  cycle,
  innings,
  over,
  actualRuns,
  session,
}) {
  const actualBucket = predictionBucketForRuns(actualRuns)
  const filter = { match, cycle, innings, over, status: 'pending' }
  const bucketQuery = Prediction.aggregate([
    { $match: filter },
    { $group: { _id: '$predictedBucket' } },
  ])
  if (session) bucketQuery.session(session)
  const buckets = await bucketQuery
  let modifiedCount = 0

  for (const { _id: predictedBucket } of buckets) {
    const result = await Prediction.updateMany(
      { ...filter, predictedBucket },
      {
        $set: {
          actualRuns,
          actualBucket,
          points: scorePredictionBucket(predictedBucket, actualBucket),
          status: 'settled',
          scoredAt: new Date(),
        },
      },
      session ? { session } : {},
    )
    modifiedCount += result.modifiedCount
  }
  return modifiedCount
}

export async function voidPendingPredictionsForCycle({ match, cycle, session }) {
  return Prediction.updateMany(
    { match, cycle, status: 'pending' },
    {
      $set: {
        actualRuns: null,
        actualBucket: null,
        points: 0,
        status: 'void',
        scoredAt: new Date(),
      },
    },
    session ? { session } : {},
  ).then((result) => result.modifiedCount)
}

export async function voidPendingPredictionsForOver({ match, cycle, innings, over, session }) {
  return Prediction.updateMany(
    { match, cycle, innings, over, status: 'pending' },
    {
      $set: {
        actualRuns: null,
        actualBucket: null,
        points: 0,
        status: 'void',
        scoredAt: new Date(),
      },
    },
    session ? { session } : {},
  ).then((result) => result.modifiedCount)
}

function isClosedPredictionOver(match, { cycle, innings, over }) {
  if (cycle < match.cycle) return true
  if (cycle > match.cycle || innings > match.innings) return false
  if (innings < match.innings || match.status === 'completed') return true
  return over < Math.floor(match.legalBalls / 6) + 1
}

async function loadPredictionOverBalls(match, group, archivedBalls) {
  if (group.cycle < match.cycle) {
    return archivedBalls.filter(
      (ball) =>
        ball.cycle === group.cycle &&
        ball.innings === group.innings &&
        ball.over === group.over,
    )
  }
  return Ball.find({
    matchId: match.matchId,
    cycle: group.cycle,
    innings: group.innings,
    over: group.over,
  })
    .sort({ seq: 1 })
    .lean()
}

async function isValidCompletedOver(match, group, balls, archivedBalls) {
  const legalDeliveries = balls.reduce((count, ball) => count + Number(ball.isLegal), 0)
  if (legalDeliveries >= 6) return true

  const inningsEnded =
    group.cycle < match.cycle ||
    group.innings < match.innings ||
    (match.status === 'completed' && group.innings === match.innings)
  if (!inningsEnded || balls.length === 0) return false

  const inningsBalls = group.cycle < match.cycle
    ? archivedBalls.filter(
      (ball) => ball.cycle === group.cycle && ball.innings === group.innings,
    )
    : await Ball.find({
      matchId: match.matchId,
      cycle: group.cycle,
      innings: group.innings,
    })
      .select({ over: 1, seq: 1 })
      .sort({ seq: 1 })
      .lean()
  return Math.max(...inningsBalls.map((ball) => ball.over)) === group.over
}

export async function recoverPendingPredictionSettlements() {
  const matches = await Match.find()
    .select({ _id: 1, matchId: 1, cycle: 1, innings: 1, status: 1, legalBalls: 1 })
    .lean()
  let settledCount = 0
  let voidedCount = 0

  for (const match of matches) {
    const pendingGroups = await Prediction.aggregate([
      { $match: { match: match._id, status: 'pending' } },
      { $group: { _id: { cycle: '$cycle', innings: '$innings', over: '$over' } } },
    ])
    const closedGroups = pendingGroups
      .map(({ _id }) => _id)
      .filter((group) => isClosedPredictionOver(match, group))
    if (closedGroups.length === 0) continue

    const needsArchivedBalls = closedGroups.some((group) => group.cycle < match.cycle)
    const archivedBalls = needsArchivedBalls
      ? await readArchivedAndLiveBallsAfter(match.matchId, 0)
      : []

    for (const group of closedGroups) {
      const balls = await loadPredictionOverBalls(match, group, archivedBalls)
      if (await isValidCompletedOver(match, group, balls, archivedBalls)) {
        const actualRuns = balls.reduce((total, ball) => total + ball.totalRuns, 0)
        settledCount += await settlePendingPredictionsForOver({
          match: match._id,
          ...group,
          actualRuns,
        })
      } else {
        voidedCount += await voidPendingPredictionsForOver({
          match: match._id,
          ...group,
        })
      }
    }
  }
  return { settledCount, voidedCount }
}

function assertPredictionWindow(match, innings, over) {
  if (match.status === 'completed') {
    throw new HttpError(409, 'MATCH_COMPLETED', 'Predictions are unavailable for a completed match.')
  }
  if (match.status !== 'upcoming' && match.status !== 'live') {
    throw new HttpError(409, 'MATCH_NOT_ACTIVE', 'This match cannot accept predictions.')
  }
  if (
    match.wickets >= 10 ||
    match.legalBalls >= match.maxOvers * 6
  ) {
    throw new HttpError(409, 'INNINGS_COMPLETED', 'Predictions are unavailable for a completed innings.')
  }

  const eligibleOver = Math.floor(match.legalBalls / 6) + 1
  if (innings !== match.innings) {
    throw new HttpError(409, 'PREDICTION_INNINGS_UNAVAILABLE', 'Predictions are only available for the active innings.')
  }
  if (over < eligibleOver) {
    throw new HttpError(409, 'PREDICTION_OVER_LOCKED', 'Predictions for this over are locked.')
  }
  if (over > eligibleOver || eligibleOver > match.maxOvers) {
    throw new HttpError(409, 'PREDICTION_OVER_UNAVAILABLE', 'Predictions are only available for the next eligible over.')
  }
  if (match.deliveryAttempts !== 0) {
    throw new HttpError(409, 'PREDICTION_OVER_LOCKED', 'Predictions are locked after the first delivery attempt of the over.')
  }
}

export async function submitPrediction({ matchId, userId, cycle, innings, over, bucket }) {
  const normalizedMatchId = matchIdSchema.parse(matchId)
  const predictionId = await serializeMatchWrite(normalizedMatchId, () =>
    persistPrediction({ normalizedMatchId, userId, cycle, innings, over, bucket }))
  const prediction = await Prediction.findById(predictionId).lean()
  if (!prediction) {
    throw new Error('Committed prediction could not be loaded.')
  }
  return { matchId: normalizedMatchId, prediction }
}

async function persistPrediction({ normalizedMatchId, userId, cycle, innings, over, bucket }) {
  try {
    return await runMatchTransaction(async (session) => {
      const match = await Match.findOne({ matchId: normalizedMatchId }).session(session).lean()
      if (!match) {
        throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
      }

      if (cycle !== undefined && cycle !== match.cycle) {
        throw new HttpError(409, 'PREDICTION_WINDOW_CLOSED', 'The match cycle changed. Choose a prediction for the current over.')
      }
      assertPredictionWindow(match, innings, over)

      const lock = await Match.updateOne(
        {
          _id: match._id,
          cycle: match.cycle,
          innings: match.innings,
          status: match.status,
          legalBalls: match.legalBalls,
          deliveryAttempts: match.deliveryAttempts,
        },
        { $inc: { predictionWriteVersion: 1 } },
        { session },
      )
      if (lock.matchedCount !== 1) {
        throw new HttpError(409, 'PREDICTION_WINDOW_CLOSED', 'The prediction window changed; please refresh the match.')
      }

      const [prediction] = await Prediction.create(
        [{
          user: userId,
          match: match._id,
          cycle: match.cycle,
          innings,
          over,
          predictedBucket: bucket,
        }],
        { session },
      )
      return prediction._id
    }, {
      resolveUnknownCommit: async (id) => Boolean(await Prediction.exists({ _id: id })),
    })
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(
        409,
        'PREDICTION_ALREADY_SUBMITTED',
        'You have already submitted a prediction for this over.',
      )
    }
    throw error
  }
}

export async function listUserPredictions({ matchId, userId }) {
  const normalizedMatchId = matchIdSchema.parse(matchId)
  const match = await Match.findOne({ matchId: normalizedMatchId }).select({ _id: 1 }).lean()
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }

  const predictions = await Prediction.find({ match: match._id, user: userId })
    .sort({ cycle: -1, innings: 1, over: 1 })
    .lean()
  return { matchId: normalizedMatchId, predictions }
}

export async function getMatchLeaderboard(matchId) {
  const normalizedMatchId = matchIdSchema.parse(matchId)
  const match = await Match.findOne({ matchId: normalizedMatchId }).select({ _id: 1 }).lean()
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }

  const standings = await Prediction.aggregate([
    { $match: { match: match._id, status: { $in: LEADERBOARD_STATUSES } } },
    {
      $group: {
        _id: '$user',
        totalPoints: { $sum: '$points' },
        predictionCount: { $sum: 1 },
        correctPredictionCount: {
          $sum: { $cond: [{ $eq: ['$predictedBucket', '$actualBucket'] }, 1, 0] },
        },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        let: { userId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$_id', '$$userId'] },
                  { $eq: ['$role', 'fan'] },
                ],
              },
            },
          },
          { $project: { _id: 1, name: 1 } },
        ],
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $addFields: { userNameSort: { $toLower: '$user.name' } } },
    {
      $sort: {
        totalPoints: -1,
        correctPredictionCount: -1,
        predictionCount: -1,
        userNameSort: 1,
        'user._id': 1,
      },
    },
    {
      $project: {
        _id: 0,
        user: { id: '$user._id', name: '$user.name' },
        totalPoints: 1,
        predictionCount: 1,
        correctPredictionCount: 1,
      },
    },
  ])

  return {
    matchId: normalizedMatchId,
    leaderboard: standings.map((entry, index) => ({ rank: index + 1, ...entry })),
  }
}
