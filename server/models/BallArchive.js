import mongoose from 'mongoose'

const ballArchiveSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    matchId: { type: String, required: true, trim: true, lowercase: true, maxlength: 64 },
    firstSeq: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    lastSeq: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    eventCount: { type: Number, required: true, min: 1, max: 200, validate: Number.isSafeInteger },
    compressedData: { type: Buffer, required: true },
    checksum: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    schemaVersion: { type: Number, required: true, enum: [1] },
  },
  { timestamps: true },
)

export const BallArchive = mongoose.model('BallArchive', ballArchiveSchema)
