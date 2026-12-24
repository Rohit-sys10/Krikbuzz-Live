import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js'
import { listChatMessages, publishChatMessage, requireChatMatch } from '../services/chat.service.js'
import { HttpError } from '../utils/HttpError.js'
import { chatBodySchema, chatHistoryQuerySchema } from '../validators/chat.validator.js'
import { matchIdParamsSchema } from '../validators/match.validator.js'

const RATE_WINDOW_MS = 10_000
const RATE_MAX = 5
const MAX_TRACKED_SENDERS = 10_000

function createChatRateLimiter() {
  const attempts = new Map()
  return (req, res, next) => {
    const userId = req.user._id.toString()
    const now = Date.now()
    let entry = attempts.get(userId)
    if (!entry) {
      if (attempts.size >= MAX_TRACKED_SENDERS) {
        res.set('Retry-After', String(RATE_WINDOW_MS / 1000))
        throw new HttpError(429, 'CHAT_RATE_LIMITED', 'Chat is busy. Try again shortly.')
      }
      const expiry = setTimeout(() => attempts.delete(userId), RATE_WINDOW_MS)
      expiry.unref()
      entry = { timestamps: [], expiry }
      attempts.set(userId, entry)
    }
    entry.timestamps = entry.timestamps.filter((time) => time > now - RATE_WINDOW_MS)
    if (entry.timestamps.length >= RATE_MAX) {
      res.set('Retry-After', String(Math.ceil((entry.timestamps[0] + RATE_WINDOW_MS - now) / 1000)))
      throw new HttpError(429, 'CHAT_RATE_LIMITED', 'Too many chat messages. Try again shortly.')
    }
    entry.timestamps.push(now)
    entry.expiry.refresh()
    next()
  }
}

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
    createChatRateLimiter(),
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
