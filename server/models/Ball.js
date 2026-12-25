import mongoose from 'mongoose'

export const EXTRA_TYPES = ['wide', 'no-ball', 'bye', 'leg-bye']
export const DISMISSAL_TYPES = ['bowled', 'caught', 'lbw', 'run-out', 'stumped', 'hit-wicket']
export const MAX_COMMENTARY_LENGTH = 160

function integerField({ min = 0, max } = {}) {
  const field = {
    type: Number,
    required: true,
    min,
    validate: {
      validator: Number.isSafeInteger,
      message: '{PATH} must be a non-negative safe integer.',
    },
  }
  if (max !== undefined) field.max = max
  return field
}

const playerRefSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
  },
  { _id: false },
)

const scoreAfterSchema = new mongoose.Schema(
  {
    runs: integerField(),
    wickets: integerField({ max: 10 }),
    legalBalls: integerField(),
  },
  { _id: false },
)

const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 64,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    seq: integerField({ min: 1 }),
    cycle: integerField({ min: 1 }),
    innings: integerField({ min: 1, max: 4 }),
    over: integerField({ min: 1 }),
    deliveryInOver: integerField({ min: 1 }),
    batRuns: integerField(),
    extras: integerField(),
    extraType: { type: String, enum: EXTRA_TYPES, default: null },
    totalRuns: integerField(),
    isWicket: { type: Boolean, required: true, default: false },
    dismissalType: { type: String, enum: DISMISSAL_TYPES, default: null },
    isLegal: { type: Boolean, required: true, default: true },
    batter: { type: playerRefSchema, required: true },
    bowler: { type: playerRefSchema, required: true },
    scoreAfter: { type: scoreAfterSchema, required: true },
    commentary: {
      type: String, default: null, trim: true, maxlength: 1000,
      validate: {
        validator(text) { return !this.commentarySource || (typeof text === 'string' && text.length <= MAX_COMMENTARY_LENGTH) },
        message: 'Sourced commentary must be at most 160 characters.',
      },
    },
    commentaryStatus: {
      type: String,
      enum: ['not-requested', 'ready', 'failed', 'pending', 'processing', 'completed', 'fallback'],
      default: 'not-requested',
      required: true,
    },
    commentarySource: { type: String, enum: ['template', 'ai'] },
    commentaryAttempts: { ...integerField({ max: 2 }), required: false },
    commentaryLeaseUntil: Date,
    commentaryClaim: String,
  },
  { timestamps: true },
)

ballSchema.pre('validate', function validateDeliveryOutcome() {
  const illegalExtra = this.extraType === 'wide' || this.extraType === 'no-ball'
  if (this.isLegal === illegalExtra) {
    this.invalidate('isLegal', 'Wide and no-ball deliveries are illegal; other supported extras are legal.')
  }

  if ((this.extraType === null && this.extras !== 0) || (this.extraType !== null && this.extras < 1)) {
    this.invalidate('extras', 'Extras must match the selected extra type.')
  }

  if (this.extraType === 'bye' || this.extraType === 'leg-bye') {
    if (this.batRuns !== 0) {
      this.invalidate('batRuns', 'Bye and leg-bye deliveries cannot include batter runs.')
    }
  }

  if (this.totalRuns !== this.batRuns + this.extras) {
    this.invalidate('totalRuns', 'Total runs must equal bat runs plus extras.')
  }

  if (this.isWicket !== (this.dismissalType !== null && this.dismissalType !== undefined)) {
    this.invalidate('dismissalType', 'A wicket must have a supported dismissal type, and vice versa.')
  }
})

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true })
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 })
ballSchema.index({ commentaryStatus: 1, createdAt: 1, _id: 1 }, {
  partialFilterExpression: { commentaryStatus: { $in: ['pending', 'processing'] } },
})

export const Ball = mongoose.model('Ball', ballSchema)
