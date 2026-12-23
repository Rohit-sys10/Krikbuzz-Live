import { Router } from 'express'
import { getMatchBalls, getMatches, simulateMatch } from '../controllers/match.controller.js'
import { authenticate, authorize } from '../middleware/auth.js'
import { validateParams, validateQuery } from '../middleware/validate.js'
import { matchIdParamsSchema, sinceQuerySchema } from '../validators/match.validator.js'

export const matchRouter = Router()

matchRouter.get('/', getMatches)
matchRouter.get('/:id/balls', validateParams(matchIdParamsSchema), validateQuery(sinceQuerySchema), getMatchBalls)
matchRouter.post(
  '/:id/simulate',
  authenticate,
  authorize('admin'),
  validateParams(matchIdParamsSchema),
  simulateMatch,
)
