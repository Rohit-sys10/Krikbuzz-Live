import mongoose from 'mongoose'

const ballArchiveSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    matchId: { type: String, required: true, trim: true, lowercase: true, maxlength: 64 },
    cycle: { type: Number, min: 1, validate: Number.isSafeInteger },
    firstSeq: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    lastSeq: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    eventCount: { type: Number, required: true, min: 1, max: 200, validate: Number.isSafeInteger },
    compressedData: { type: Buffer, required: true },
    checksum: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    schemaVersion: { type: Number, required: true, enum: [1, 2] },
    rawBytes: { type: Number, min: 1, validate: Number.isSafeInteger },
    sourceBsonBytes: { type: Number, min: 1, validate: Number.isSafeInteger },
  },
  { timestamps: true },
)

ballArchiveSchema.index({ matchId: 1, firstSeq: 1, _id: 1 })
ballArchiveSchema.index({ matchId: 1, lastSeq: 1, _id: 1 })

export const BallArchive = mongoose.model('BallArchive', ballArchiveSchema)
