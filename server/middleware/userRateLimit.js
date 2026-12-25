import { HttpError } from '../utils/HttpError.js'

const MAX_TRACKED_SENDERS = 10_000

export function createUserRateLimiter({ windowMs, max, code, message, capacityMessage = message }) {
  const attempts = new Map()
  return (req, res, next) => {
    const userId = req.user._id.toString()
    const now = Date.now()
    let entry = attempts.get(userId)
    if (!entry) {
      if (attempts.size >= MAX_TRACKED_SENDERS) {
        res.set('Retry-After', String(windowMs / 1000))
        throw new HttpError(429, code, capacityMessage)
      }
      const expiry = setTimeout(() => attempts.delete(userId), windowMs)
      expiry.unref()
      entry = { timestamps: [], expiry }
      attempts.set(userId, entry)
    }
    entry.timestamps = entry.timestamps.filter((time) => time > now - windowMs)
    if (entry.timestamps.length >= max) {
      res.set('Retry-After', String(Math.ceil((entry.timestamps[0] + windowMs - now) / 1000)))
      throw new HttpError(429, code, message)
    }
    entry.timestamps.push(now)
    entry.expiry.refresh()
    next()
  }
}
