import mongoose from 'mongoose'

export const MODERATION_STATUSES = ['pending', 'approved', 'flagged', 'blocked']
export const CHAT_MESSAGE_MAX_LENGTH = 280

const chatMessageSchema = new mongoose.Schema(
  {
    match: { type: mongoose.Schema.Types.ObjectId, ref: 'Match', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: CHAT_MESSAGE_MAX_LENGTH,
    },
    moderationStatus: {
      type: String,
      enum: MODERATION_STATUSES,
      default: 'pending',
      required: true,
    },
  },
  { timestamps: true },
)

// Chronological retrieval of a match's messages.
chatMessageSchema.index({ match: 1, createdAt: 1, _id: 1 })
chatMessageSchema.index({ match: 1, moderationStatus: 1, createdAt: -1, _id: -1 })

export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema)
