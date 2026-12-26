import { z } from 'zod'

export const predictionBodySchema = z.object({
  cycle: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  bucket: z.enum(['0-5', '6-10', '11+']),
})
