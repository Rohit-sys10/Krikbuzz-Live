import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../middleware/auth.js'
import { createUserRateLimiter } from '../middleware/userRateLimit.js'
import { validateBody, validateParams } from '../middleware/validate.js'
import { createAskMatch } from '../services/askMatch.service.js'
import { matchIdParamsSchema } from '../validators/match.validator.js'

const askBody = z.object({
  question: z.string().trim().min(1).max(160),
  conversationId: z.string().uuid().optional(),
}).strict()

export function createAskMatchRouter(ai) {
  const router = Router()
  const ask = createAskMatch({ ai })
  router.post('/:id/ask', authenticate, validateParams(matchIdParamsSchema), validateBody(askBody),
    createUserRateLimiter({
      windowMs: 60_000, max: 5, code: 'ASK_RATE_LIMITED', message: 'Too many match questions. Try again shortly.',
    }),
    async (req, res) => {
      const { question, conversationId } = req.body
      res.set('Cache-Control', 'no-store')
      res.json(await ask(req.params.id, question, { userId: req.user.id, conversationId }))
    },
  )
  return router
}
