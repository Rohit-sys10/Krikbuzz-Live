import { Router } from 'express'
import { createUserRateLimiter } from '../middleware/userRateLimit.js'
import { authenticate } from '../middleware/auth.js'
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js'
import { listChatMessages, publishChatMessage, requireChatMatch } from '../services/chat.service.js'
import { HttpError } from '../utils/HttpError.js'
import { chatBodySchema, chatHistoryQuerySchema } from '../validators/chat.validator.js'
import { matchIdParamsSchema } from '../validators/match.validator.js'

export function createChatRouter({ moderateChat } = {}) {
  const router = Router()
  router.get(
    '/:id/chat',
    validateParams(matchIdParamsSchema),
    validateQuery(chatHistoryQuerySchema),
    async (req, res) => res.json(await listChatMessages(req.params.id, req.validatedQuery)),
  )
  router.post(
    '/:id/chat',
    authenticate,
    validateParams(matchIdParamsSchema),
    validateBody(chatBodySchema),
    async (req, _res, next) => {
      req.chatMatch = await requireChatMatch(req.params.id)
      next()
    },
    createUserRateLimiter({
      windowMs: 10_000, max: 5, code: 'CHAT_RATE_LIMITED', message: 'Too many chat messages. Try again shortly.',
      capacityMessage: 'Chat is busy. Try again shortly.',
    }),
    async (req, _res, next) => {
      let approved
      try {
        approved = await moderateChat?.(req.body.text)
      } catch (error) {
        if (error?.code === 'invalid_input') {
          throw new HttpError(422, 'CHAT_MESSAGE_REJECTED', 'This message did not pass moderation.')
        }
        throw new HttpError(503, 'CHAT_MODERATION_UNAVAILABLE', 'Chat moderation is unavailable.')
      }
      if (approved === false) {
        throw new HttpError(422, 'CHAT_MESSAGE_REJECTED', 'This message did not pass moderation.')
      }
      if (approved !== true) {
        throw new HttpError(503, 'CHAT_MODERATION_UNAVAILABLE', 'Chat moderation is unavailable.')
      }
      next()
    },
    async (req, res) => {
      const message = await publishChatMessage({
        match: req.chatMatch,
        user: req.user,
        text: req.body.text,
      })
      res.status(201).json({ message })
    },
  )
  return router
}
