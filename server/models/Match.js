import mongoose from 'mongoose'

export const MATCH_STATUSES = ['upcoming', 'live', 'completed']
export const MATCH_FORMATS = ['T10', 'T20', 'ODI', 'Test']
export const PLAYER_ROLES = ['batter', 'bowler', 'all-rounder', 'wicketkeeper']
export const BOWLING_STYLES = [
  'right-arm-fast',
  'left-arm-fast',
  'right-arm-medium',
  'left-arm-medium',
  'off-spin',
  'leg-spin',
  'left-arm-orthodox',
  'none',
]
export const MATCH_RESULT_TYPES = ['runs', 'wickets', 'tie', 'draw', 'no-result']

function integerField({ min = 0, max, defaultValue, required = true, allowNull = false } = {}) {
  const field = {
    type: Number,
    required,
    min,
    validate: {
      validator: (value) => (allowNull && value === null) || Number.isSafeInteger(value),
      message: '{PATH} must be a safe integer.',
    },
  }
  if (max !== undefined) field.max = max
  if (defaultValue !== undefined) field.default = defaultValue
  return field
}

const playerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: PLAYER_ROLES, default: 'batter' },
    battingOrder: {
      ...integerField({ min: 1, max: 11, required: false, defaultValue: null, allowNull: true }),
      default: null,
    },
    bowlingStyle: { type: String, enum: BOWLING_STYLES, default: null },
  },
  { _id: false },
)

const teamSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, maxlength: 4 },
    players: {
      type: [playerSchema],
      default: [],
      validate: {
        validator: (players) => players.length <= 22,
        message: 'A team roster cannot contain more than 22 players.',
      },
    },
  },
  { _id: false },
)

const playerRefSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
  },
  { _id: false },
)

const battingStatsSchema = new mongoose.Schema(
  {
    runs: integerField({ defaultValue: 0 }),
    balls: integerField({ defaultValue: 0 }),
    fours: integerField({ defaultValue: 0 }),
    sixes: integerField({ defaultValue: 0 }),
  },
  { _id: false },
)

const bowlingStatsSchema = new mongoose.Schema(
  {
    legalBalls: integerField({ defaultValue: 0 }),
    runs: integerField({ defaultValue: 0 }),
    wickets: integerField({ defaultValue: 0, max: 10 }),
  },
  { _id: false },
)

const playerStatsSchema = new mongoose.Schema(
  {
    playerId: { type: String, required: true, trim: true },
    batting: { type: battingStatsSchema, default: () => ({}) },
    bowling: { type: bowlingStatsSchema, default: () => ({}) },
  },
  { _id: false },
)

const inningsHistorySchema = new mongoose.Schema(
  {
    innings: integerField({ min: 1, max: 4 }),
    battingTeam: { type: String, required: true, trim: true },
    bowlingTeam: { type: String, required: true, trim: true },
    runs: integerField({ defaultValue: 0 }),
    wickets: integerField({ defaultValue: 0, max: 10 }),
    legalBalls: integerField({ defaultValue: 0 }),
    target: {
      ...integerField({ min: 1, required: false, defaultValue: null, allowNull: true }),
      default: null,
    },
    playerStats: {
      type: [playerStatsSchema],
      default: [],
      validate: {
        validator: (stats) => stats.length <= 44,
        message: 'Player statistics cannot contain more than 44 entries.',
      },
    },
  },
  { _id: false },
)

const resultSchema = new mongoose.Schema(
  {
    type: { type: String, enum: MATCH_RESULT_TYPES, required: true },
    winnerTeam: { type: String, default: null, trim: true },
    margin: integerField({ defaultValue: 0 }),
  },
  { _id: false },
)

const matchSchema = new mongoose.Schema(
  {
    // "demo" is reserved for the automatically managed public match.
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      maxlength: 64,
    },
    cycle: { ...integerField({ min: 1, defaultValue: 1 }) },
    teams: {
      type: [teamSchema],
      required: true,
      validate: [
        {
          validator: (teams) => Array.isArray(teams) && teams.length === 2,
          message: 'A match must contain exactly two teams.',
        },
        {
          validator: (teams) => {
            if (!Array.isArray(teams)) return false
            const teamIds = teams.map((team) => team.id)
            const playerIds = teams.flatMap((team) => team.players.map((player) => player.id))
            return new Set(teamIds).size === teamIds.length && new Set(playerIds).size === playerIds.length
          },
          message: 'Team and player identifiers must be unique within a match.',
        },
      ],
    },
    format: { type: String, enum: MATCH_FORMATS, required: true, default: 'T20' },
    status: { type: String, enum: MATCH_STATUSES, required: true, default: 'upcoming' },
    innings: { ...integerField({ min: 1, max: 4, defaultValue: 1 }) },
    battingTeam: { type: String, default: null, trim: true },
    bowlingTeam: { type: String, default: null, trim: true },
    runs: integerField({ defaultValue: 0 }),
    wickets: integerField({ defaultValue: 0, max: 10 }),
    legalBalls: integerField({ defaultValue: 0 }),
    // Delivery attempts in the current over; reset after each completed over.
    deliveryAttempts: integerField({ defaultValue: 0 }),
    // Incremented transactionally to serialize prediction submissions with deliveries.
    predictionWriteVersion: integerField({ defaultValue: 0 }),
    lastSeq: integerField({ defaultValue: 0 }),
    cycleStartSeq: { ...integerField({ min: 1 }), required: false },
    simulatorManuallyPaused: { type: Boolean, default: false },
    maxOvers: integerField({ min: 1, defaultValue: 5 }),
    striker: { type: playerRefSchema, default: null },
    nonStriker: { type: playerRefSchema, default: null },
    bowler: { type: playerRefSchema, default: null },
    freeHit: { type: Boolean, required: true, default: false },
    target: {
      ...integerField({ min: 1, required: false, defaultValue: null, allowNull: true }),
      default: null,
    },
    playerStats: {
      type: [playerStatsSchema],
      default: [],
      validate: {
        validator: (stats) => stats.length <= 44,
        message: 'Player statistics cannot contain more than 44 entries.',
      },
    },
    inningsHistory: {
      type: [inningsHistorySchema],
      default: [],
      validate: {
        validator: (history) => history.length <= 4,
        message: 'Match innings history cannot contain more than four entries.',
      },
    },
    result: { type: resultSchema, default: null },
  },
  { timestamps: true },
)

export const Match = mongoose.model('Match', matchSchema)
