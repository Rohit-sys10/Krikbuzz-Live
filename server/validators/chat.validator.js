import { z } from 'zod'
import { CHAT_MESSAGE_MAX_LENGTH } from '../models/ChatMessage.js'

export const chatBodySchema = z.object({
  text: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
})

export const chatHistoryQuerySchema = z.object({
  before: z.string().regex(/^\d{1,15}\.[a-f0-9]{24}$/).transform((cursor) => {
    const [milliseconds, id] = cursor.split('.')
    return { createdAt: new Date(Number(milliseconds)), id }
  }).optional(),
  limit: z.string().regex(/^[1-9]\d?$/).transform(Number)
    .pipe(z.number().max(50)).optional().transform((limit) => limit ?? 20),
})
