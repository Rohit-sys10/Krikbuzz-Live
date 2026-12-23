import { z } from 'zod'

export const matchIdSchema = z
  .string({ error: 'Match id is required.' })
  .trim()
  .toLowerCase()
  .min(1, 'Match id is required.')
  .max(64, 'Match id must be at most 64 characters.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Match id may contain lowercase letters, numbers and hyphens.')

export const matchIdParamsSchema = z.object({
  id: matchIdSchema,
})

const nonNegativeIntegerQuerySchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, 'Since must be a non-negative integer.')
  .transform(Number)
  .pipe(
    z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER, 'Since must be a safe integer.'),
  )

export const sinceQuerySchema = z.object({
  since: nonNegativeIntegerQuerySchema.optional().transform((value) => value ?? 0),
})

export const historyQuerySchema = z.object({
  before: nonNegativeIntegerQuerySchema.pipe(z.number().min(1)),
  limit: z
    .string()
    .regex(/^(0|[1-9]\d*)$/, 'Limit must be a positive integer.')
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .optional()
    .transform((value) => value ?? 60),
})

export const viewerBodySchema = z.object({
  viewerId: z.string().trim().min(8).max(80).regex(/^[a-zA-Z0-9-]+$/),
})
