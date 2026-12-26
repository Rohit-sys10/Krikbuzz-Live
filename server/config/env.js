import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'

export const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const repoRoot = path.resolve(serverRoot, '..')

// Platform-injected values take precedence; local development uses the repo root.
dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true })
dotenv.config({ path: path.join(repoRoot, '.env.development.local'), quiet: true })

function parseClientOrigins(value) {
  return value.split(',').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const origin = new URL(entry)
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
        origin.search || origin.hash || !/^\/+$/u.test(origin.pathname)) {
      throw new Error('Invalid client origin')
    }
    return origin.origin
  })
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().min(1).optional(),
    ),
    JWT_SECRET: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(32, 'JWT_SECRET must be at least 32 characters long.').optional(),
    ),
    JWT_EXPIRES_IN: z.string().trim().min(1).default('7d'),
    CLIENT_URL: z.string().refine((value) => {
      try { return parseClientOrigins(value).length > 0 } catch { return false }
    }, 'CLIENT_URL must contain comma-separated HTTP(S) origins without paths or credentials.').optional(),
    SIMULATOR_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
    SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(1).max(3000).default(2500),
    SIMULATOR_MANUAL_CONTROLS: z.enum(['true', 'false']).optional(),
    SIMULATOR_START_PAUSED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
    SIMULATOR_IDLE_PAUSE: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
    BALL_ARCHIVE_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
    AI_BALL_COMMENTARY_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
    BALL_RETENTION_HOURS: z.coerce.number().int().min(1).max(720).default(24),
    BALL_ARCHIVE_INTERVAL_MS: z.coerce.number().int().min(60000).max(86400000).default(900000),
    DEMO_MAX_OVERS: z.coerce.number().int().min(1).max(100).default(5),
  })
  .transform((value) => ({
    ...value,
    SIMULATOR_MANUAL_CONTROLS: value.SIMULATOR_MANUAL_CONTROLS === undefined
      ? value.NODE_ENV === 'development'
      : value.SIMULATOR_MANUAL_CONTROLS === 'true',
  }))
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== 'production') return
    if (!value.MONGODB_URI) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required in production.',
      })
    }
    if (!value.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET is required in production.',
      })
    }
  })

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n')
  throw new Error(`Invalid environment configuration:\n${problems}\nCopy .env.example to .env in the repository root and fill it in.`)
}

const data = parsed.data

let jwtSecret = data.JWT_SECRET
if (!jwtSecret) {
  // Development/test convenience only: production is rejected above.
  // An ephemeral random secret keeps local servers working without a .env,
  // but invalidates issued tokens whenever the process restarts.
  jwtSecret = crypto.randomBytes(48).toString('hex')
  if (data.NODE_ENV === 'development') {
    console.warn('[env] JWT_SECRET is not set. Using an ephemeral development secret; set JWT_SECRET in the repository-root .env to keep sessions across restarts.')
  }
}

export function createRuntimeConfig(data, jwtSecret) {
  const clientUrls = data.CLIENT_URL ? parseClientOrigins(data.CLIENT_URL) : []
  if (data.NODE_ENV !== 'production' && !data.CLIENT_URL) clientUrls.push('http://localhost:5173')
  return Object.freeze({
    nodeEnv: data.NODE_ENV,
    isProduction: data.NODE_ENV === 'production',
    competitionMode: data.NODE_ENV === 'production',
    isTest: data.NODE_ENV === 'test',
    port: data.PORT,
    mongodbUri: data.NODE_ENV === 'test' ? undefined : data.MONGODB_URI,
    jwtSecret,
    jwtExpiresIn: data.JWT_EXPIRES_IN,
    clientUrls: data.NODE_ENV === 'production'
      ? clientUrls.filter((origin) => origin.startsWith('https://'))
      : clientUrls,
    simulatorEnabled:
      data.NODE_ENV !== 'test' && (data.NODE_ENV === 'production' || data.SIMULATOR_ENABLED),
    simulatorIntervalMs: data.SIMULATOR_INTERVAL_MS,
    simulatorStartPaused: data.NODE_ENV === 'development' && data.SIMULATOR_START_PAUSED,
    simulatorIdlePauseEnabled: false,
    simulatorManualControlsEnabled: data.SIMULATOR_MANUAL_CONTROLS,
    simulatorControlRequestsEnabled:
      data.NODE_ENV === 'test' ||
      data.SIMULATOR_MANUAL_CONTROLS,
    ballArchiveEnabled: data.NODE_ENV !== 'test' && data.BALL_ARCHIVE_ENABLED,
    ballCommentaryEnabled: data.AI_BALL_COMMENTARY_ENABLED,
    ballRetentionHours: data.BALL_RETENTION_HOURS,
    ballArchiveIntervalMs: data.BALL_ARCHIVE_INTERVAL_MS,
    demoMaxOvers: data.DEMO_MAX_OVERS,
  })
}

export const env = createRuntimeConfig(data, jwtSecret)
