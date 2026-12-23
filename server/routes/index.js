import { Router } from 'express'
import { authRouter } from './auth.routes.js'
import { matchRouter } from './match.routes.js'

export const apiRouter = Router()

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})

apiRouter.use('/auth', authRouter)
apiRouter.use('/matches', matchRouter)
