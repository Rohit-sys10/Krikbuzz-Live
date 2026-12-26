import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { env } from './config/env.js'
import { apiRouter } from './routes/index.js'
import { createChatRouter } from './routes/chat.routes.js'
import { createAskMatchRouter } from './routes/askMatch.routes.js'
import { errorHandler, notFound } from './middleware/error.js'
import { authenticate, authorize } from './middleware/auth.js'

export function createApp({ moderateChat, commentaryStatus, ai, isReady = () => true } = {}) {
  const app = express()

  app.disable('x-powered-by')
  app.use(helmet())
  app.use(
    cors({
      origin: env.clientUrls,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      exposedHeaders: ['Retry-After'],
      maxAge: 600,
    }),
  )
  app.use('/api', (_req, res, next) => {
    if (isReady()) return next()
    return res.status(503).json({
      error: { code: 'BACKEND_UNAVAILABLE', message: 'The match service is temporarily unavailable.' },
    })
  })
  app.use(express.json({ limit: '10kb' }))

  if (commentaryStatus) {
    app.get('/api/commentary/status', authenticate, authorize('admin'),
      async (_req, res) => res.json(await commentaryStatus()))
  }
  app.use('/api/matches', createChatRouter({ moderateChat }))
  app.use('/api/matches', createAskMatchRouter(ai))
  app.use('/api', apiRouter)

  app.use(notFound)
  app.use(errorHandler)

  return app
}
