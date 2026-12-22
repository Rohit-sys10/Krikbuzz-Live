import { User } from '../models/User.js'
import { hashPassword, verifyPassword } from '../utils/password.js'
import { signToken } from '../utils/token.js'
import { HttpError } from '../utils/HttpError.js'

const DUPLICATE_KEY_ERROR = 11000
const EMAIL_IN_USE_MESSAGE = 'An account with this email already exists.'

export function normalizeEmail(email) {
  return String(email).trim().toLowerCase()
}

export async function registerFan({ name, email, password }) {
  const normalizedEmail = normalizeEmail(email)

  // Friendly fast path; the unique index still guards against concurrent signups.
  if (await User.exists({ email: normalizedEmail })) {
    throw new HttpError(409, 'EMAIL_IN_USE', EMAIL_IN_USE_MESSAGE)
  }

  const passwordHash = await hashPassword(password)

  try {
    // Public signup always creates a fan, regardless of any role sent by the client.
    const user = await User.create({
      name,
      email: normalizedEmail,
      passwordHash,
      role: 'fan',
    })
    return buildAuthResponse(user)
  } catch (error) {
    if (error?.code === DUPLICATE_KEY_ERROR) {
      throw new HttpError(409, 'EMAIL_IN_USE', EMAIL_IN_USE_MESSAGE)
    }
    throw error
  }
}

export async function loginUser({ email, password, expectedRole }) {
  const user = await User.findOne({ email: normalizeEmail(email) }).select('+passwordHash')

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.')
  }

  if (expectedRole && user.role !== expectedRole) {
    throw new HttpError(
      403,
      'ROLE_NOT_ALLOWED',
      expectedRole === 'admin'
        ? 'This account does not have administrator access.'
        : 'This account does not have fan access.',
    )
  }

  return buildAuthResponse(user)
}

export async function getCurrentUser(userId) {
  const user = await User.findById(userId)
  if (!user) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Your session is no longer valid.')
  }
  return user.toPublicProfile()
}

function buildAuthResponse(user) {
  return {
    token: signToken(user),
    user: user.toPublicProfile(),
  }
}
