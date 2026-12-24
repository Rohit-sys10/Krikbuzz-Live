import { Router } from 'express'
import {
  getMatchBallHistory,
  getMatchBalls,
  getMatches,
  getSimulatorStatus,
  getStorageReport,
  pauseSimulator,
  registerMatchViewer,
  resumeSimulator,
  simulateMatch,
} from '../controllers/match.controller.js'
import {
  createPrediction,
  getLeaderboard,
  getUserPredictions,
} from '../controllers/prediction.controller.js'
import { authenticate, authorize } from '../middleware/auth.js'
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js'
import {
  historyQuerySchema,
  matchIdParamsSchema,
  sinceQuerySchema,
  viewerBodySchema,
} from '../validators/match.validator.js'
import { predictionBodySchema } from '../validators/prediction.validator.js'

export const matchRouter = Router()

matchRouter.get('/', getMatches)
matchRouter.get('/:id/leaderboard', validateParams(matchIdParamsSchema), getLeaderboard)
matchRouter.get(
  '/:id/predictions',
  authenticate,
  authorize('fan'),
  validateParams(matchIdParamsSchema),
  getUserPredictions,
)
matchRouter.post(
  '/:id/predictions',
  authenticate,
  authorize('fan'),
  validateParams(matchIdParamsSchema),
  validateBody(predictionBodySchema),
  createPrediction,
)
matchRouter.get(
  '/:id/storage',
  authenticate,
  authorize('admin'),
  validateParams(matchIdParamsSchema),
  getStorageReport,
)
matchRouter.post(
  '/:id/viewers',
  validateParams(matchIdParamsSchema),
  validateBody(viewerBodySchema),
  registerMatchViewer,
)
matchRouter.get(
  '/:id/simulator',
  authenticate,
  authorize('admin'),
  validateParams(matchIdParamsSchema),
  getSimulatorStatus,
)
matchRouter.post(
  '/:id/simulator/pause',
  authenticate,
  authorize('admin'),
  validateParams(matchIdParamsSchema),
  pauseSimulator,
)
matchRouter.post(
  '/:id/simulator/resume',
  authenticate,
  authorize('admin'),
  validateParams(matchIdParamsSchema),
  resumeSimulator,
)
matchRouter.get(
  '/:id/balls/history',
  validateParams(matchIdParamsSchema),
  validateQuery(historyQuerySchema),
  getMatchBallHistory,
)
matchRouter.get('/:id/balls', validateParams(matchIdParamsSchema), validateQuery(sinceQuerySchema), getMatchBalls)
matchRouter.post(
  '/:id/simulate',
  authenticate,
  authorize('admin'),
  validateParams(matchIdParamsSchema),
  simulateMatch,
)
