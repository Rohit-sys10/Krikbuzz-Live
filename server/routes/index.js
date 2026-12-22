import { Router } from 'express'
import { authRouter } from './auth.routes.js'

export const apiRouter = Router()

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})

apiRouter.use('/auth', authRouter)

// Future feature routers mount here without changing the foundation:
//   GET  /api/matches
//   GET  /api/matches/:id/balls?since=sequence
//   POST /api/matches/:id/predictions
//   GET  /api/matches/:id/leaderboard
//   POST /api/matches/:id/chat
//   POST /api/matches/:id/ask
//   POST /api/matches/:id/simulate
