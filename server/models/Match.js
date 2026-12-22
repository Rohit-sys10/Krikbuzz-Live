import mongoose from 'mongoose'

export const MATCH_STATUSES = ['upcoming', 'live', 'completed']
export const PLAYER_ROLES = ['batter', 'bowler', 'all-rounder', 'wicketkeeper']

const playerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: PLAYER_ROLES, default: 'batter' },
  },
  { _id: false },
)

const teamSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, maxlength: 4 },
    players: { type: [playerSchema], default: [] },
  },
  { _id: false },
)

const matchSchema = new mongoose.Schema(
  {
    // Public identifier used by the API and future WebSocket (/ws?matchId=demo).
    publicId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    // Increments every time the simulator loops into a fresh match.
    cycle: { type: Number, required: true, default: 1, min: 1 },
    teams: {
      type: [teamSchema],
      required: true,
      validate: {
        validator: (teams) => teams.length === 2,
        message: 'A match must contain exactly two teams.',
      },
    },
    format: { type: String, required: true, trim: true, default: 'T20' },
    status: { type: String, enum: MATCH_STATUSES, required: true, default: 'upcoming' },
    currentInnings: { type: Number, required: true, default: 1, min: 1, max: 4 },
    battingTeamId: { type: String, default: null },
    bowlingTeamId: { type: String, default: null },
    runs: { type: Number, required: true, default: 0, min: 0 },
    wickets: { type: Number, required: true, default: 0, min: 0, max: 10 },
    // Legal deliveries bowled in the current innings (wides/no-balls excluded).
    legalBalls: { type: Number, required: true, default: 0, min: 0 },
    // Highest Ball.sequence issued for this public match, kept across cycles.
    latestSequence: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true },
)

matchSchema.index({ status: 1 })

export const Match = mongoose.model('Match', matchSchema)
