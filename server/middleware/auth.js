import { User } from '../models/User.js'
import { verifyToken } from '../utils/token.js'
import { HttpError } from '../utils/HttpError.js'

/**
 * Requires a valid Bearer JWT and loads the current account from the database,
 * so deleted accounts and role changes take effect immediately.
 */
export async function authenticate(req, _res, next) {
  const header = req.headers.authorization ?? ''
  const [scheme, token] = header.split(' ')

  if (scheme !== 'Bearer' || !token) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required.')
  }

  let payload
  try {
    payload = verifyToken(token)
  } catch {
    throw new HttpError(401, 'INVALID_TOKEN', 'Your session is invalid or has expired.')
  }

  const user = await User.findById(payload.sub)
  if (!user) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Your session is no longer valid.')
  }

  req.user = user
  next()
}

/**
 * Server-side role check. Must run after authenticate.
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required.')
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not have permission to perform this action.')
    }
    next()
  }
}
