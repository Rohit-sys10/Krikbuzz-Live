import mongoose from 'mongoose'

export const EXTRA_TYPES = ['wide', 'no-ball', 'bye', 'leg-bye']
export const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'run-out', 'stumped', 'hit-wicket']
export const COMMENTARY_STATUSES = ['pending', 'ready', 'failed']

const playerRefSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
  },
  { _id: false },
)

const wicketSchema = new mongoose.Schema(
  {
    type: { type: String, enum: WICKET_TYPES, required: true },
    batter: { type: playerRefSchema, required: true },
    fielder: { type: playerRefSchema, default: null },
  },
  { _id: false },
)

const scoreAfterSchema = new mongoose.Schema(
  {
    runs: { type: Number, required: true, min: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, min: 0 },
  },
  { _id: false },
)

const ballSchema = new mongoose.Schema(
  {
    match: { type: mongoose.Schema.Types.ObjectId, ref: 'Match', required: true },
    cycle: { type: Number, required: true, min: 1 },
    // Monotonic across match cycles, never reset.
    sequence: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1 },
    // 1-based over number as shown on a scorecard (over 1 is the first over).
    over: { type: Number, required: true, min: 1 },
    // 1-based position within the over, including illegal deliveries.
    delivery: { type: Number, required: true, min: 1 },
    batter: { type: playerRefSchema, required: true },
    bowler: { type: playerRefSchema, required: true },
    // Runs credited to the batter (extras excluded).
    runs: { type: Number, required: true, default: 0, min: 0 },
    extras: { type: Number, required: true, default: 0, min: 0 },
    extraType: { type: String, enum: EXTRA_TYPES, default: null },
    totalRuns: { type: Number, required: true, min: 0 },
    isLegal: { type: Boolean, required: true, default: true },
    wicket: { type: wicketSchema, default: null },
    scoreAfter: { type: scoreAfterSchema, required: true },
    commentary: { type: String, default: '', trim: true, maxlength: 1000 },
    commentaryStatus: {
      type: String,
      enum: COMMENTARY_STATUSES,
      required: true,
      default: 'pending',
    },
  },
  { timestamps: true },
)

// One delivery per sequence for a match; also serves "deliveries after seq" queries.
ballSchema.index({ match: 1, sequence: 1 }, { unique: true })
ballSchema.index({ match: 1, cycle: 1, innings: 1, over: 1 })

export const Ball = mongoose.model('Ball', ballSchema)
