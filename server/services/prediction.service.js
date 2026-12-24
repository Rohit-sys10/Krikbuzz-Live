import mongoose from 'mongoose'
import { Match } from '../models/Match.js'
import { Prediction } from '../models/Prediction.js'
import { HttpError } from '../utils/HttpError.js'
import { matchIdSchema } from '../validators/match.validator.js'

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

export async function submitPrediction({ matchId, userId, innings, over, bucket }) {
  const normalizedMatchId = matchIdSchema.parse(matchId)
  const session = await mongoose.startSession()
  let predictionId

  try {
    await session.withTransaction(async () => {
      const match = await Match.findOne({ matchId: normalizedMatchId }).session(session).lean()
      if (!match) {
        throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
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
      predictionId = prediction._id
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
  } finally {
    await session.endSession()
  }

  const prediction = await Prediction.findById(predictionId).lean()
  if (!prediction) {
    throw new Error('Committed prediction could not be loaded.')
  }
  return { matchId: normalizedMatchId, prediction }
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
