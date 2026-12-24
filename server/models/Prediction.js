import mongoose from 'mongoose'

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+']
export const PREDICTION_STATUSES = ['pending', 'settled', 'void', 'scored']

const predictionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    match: { type: mongoose.Schema.Types.ObjectId, ref: 'Match', required: true },
    cycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1 },
    // 1-based over number being predicted.
    over: { type: Number, required: true, min: 1 },
    predictedBucket: { type: String, enum: PREDICTION_BUCKETS, required: true },
    actualRuns: {
      type: Number,
      min: 0,
      default: null,
      validate: {
        validator: (value) => value === null || Number.isSafeInteger(value),
        message: 'actualRuns must be a non-negative safe integer.',
      },
    },
    actualBucket: { type: String, enum: PREDICTION_BUCKETS, default: null },
    points: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: PREDICTION_STATUSES, default: 'pending', required: true },
    submittedAt: { type: Date, default: Date.now },
    scoredAt: { type: Date, default: null },
  },
  { timestamps: true },
)

// One prediction per user, match cycle, innings and over.
predictionSchema.index(
  { user: 1, match: 1, cycle: 1, innings: 1, over: 1 },
  { unique: true },
)
// Lookup of every prediction waiting to be scored once an over completes.
predictionSchema.index({ match: 1, cycle: 1, innings: 1, over: 1 })
// Leaderboard aggregation by match cycle.
predictionSchema.index({ match: 1, cycle: 1, points: -1 })

export const Prediction = mongoose.model('Prediction', predictionSchema)
