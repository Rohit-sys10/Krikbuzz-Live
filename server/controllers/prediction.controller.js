import {
  getMatchLeaderboard,
  listUserPredictions,
  submitPrediction,
} from '../services/prediction.service.js'

function publicPrediction(prediction, matchId) {
  return {
    id: prediction._id.toString(),
    matchId,
    cycle: prediction.cycle,
    innings: prediction.innings,
    over: prediction.over,
    bucket: prediction.predictedBucket,
    actualRuns: prediction.actualRuns,
    actualBucket: prediction.actualBucket,
    points: prediction.points,
    status: prediction.status,
    submittedAt: prediction.submittedAt,
    scoredAt: prediction.scoredAt,
  }
}

export async function createPrediction(req, res) {
  const result = await submitPrediction({
    matchId: req.params.id,
    userId: req.user._id,
    ...req.body,
  })
  res.status(201).json({
    prediction: publicPrediction(result.prediction, result.matchId),
  })
}

export async function getUserPredictions(req, res) {
  const result = await listUserPredictions({
    matchId: req.params.id,
    userId: req.user._id,
  })
  res.json({
    predictions: result.predictions.map((prediction) => publicPrediction(prediction, result.matchId)),
  })
}

export async function getLeaderboard(req, res) {
  res.json(await getMatchLeaderboard(req.params.id))
}
