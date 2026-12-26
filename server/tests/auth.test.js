import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import bcrypt from 'bcrypt'
import express from 'express'
import jwt from 'jsonwebtoken'
import { createApp } from '../app.js'
import { env } from '../config/env.js'
import { User } from '../models/User.js'
import { authenticate, authorize } from '../middleware/auth.js'
import { errorHandler } from '../middleware/error.js'
import { hashPassword } from '../utils/password.js'
import { clearDatabase, startTestDatabase } from './helpers/testDb.js'

const app = createApp()
let testDb

const FAN = {
  name: 'Cricket Fan',
  email: 'fan@example.com',
  password: 'FanPassword1',
}

const ADMIN = {
  name: 'Match Admin',
  email: 'admin@example.com',
  password: 'AdminPassword1',
}

async function createAdmin(overrides = {}) {
  const admin = { ...ADMIN, ...overrides }
  return User.create({
    name: admin.name,
    email: admin.email,
    passwordHash: await hashPassword(admin.password),
    role: 'admin',
  })
}

async function signupFan(overrides = {}) {
  return request(app)
    .post('/api/auth/signup')
    .send({ ...FAN, ...overrides })
}

beforeAll(async () => {
  testDb = await startTestDatabase()
})

afterEach(async () => {
  await clearDatabase()
})

afterAll(async () => {
  await testDb.stop()
})

describe('POST /api/auth/signup', () => {
  it('registers a fan and returns a token with a sanitized user', async () => {
    const res = await signupFan()

    expect(res.status).toBe(201)
    expect(typeof res.body.token).toBe('string')
    expect(res.body.token.split('.')).toHaveLength(3)
    expect(res.body.user).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{24}$/),
      name: FAN.name,
      email: FAN.email,
      role: 'fan',
    })
    expect(JSON.stringify(res.body)).not.toContain('passwordHash')
    expect(JSON.stringify(res.body)).not.toContain(FAN.password)

    const stored = await User.findById(res.body.user.id).select('+passwordHash')
    expect(stored.passwordHash).not.toBe(FAN.password)
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/)
    expect(await bcrypt.compare(FAN.password, stored.passwordHash)).toBe(true)
    expect(stored.role).toBe('fan')
  })

  it('always creates a fan even when the request asks for the admin role', async () => {
    const res = await signupFan({ role: 'admin' })

    expect(res.status).toBe(201)
    expect(res.body.user.role).toBe('fan')

    const stored = await User.findOne({ email: FAN.email })
    expect(stored.role).toBe('fan')
  })

  it('bounds passwords by UTF-8 bytes before calling bcrypt', async () => {
    const email = 'password-length@example.test'
    const password = 'A1' + 'é'.repeat(36)
    await request(app).post('/api/auth/signup').send({ name: 'Fan', email, password }).expect(400)
    await request(app).post('/api/auth/login').send({ email, password }).expect(400)
    expect(await User.exists({ email })).toBeNull()
    await request(app).post('/api/auth/signup').send({
      name: 'Fan', email, password: 'A1' + 'é'.repeat(35),
    }).expect(201)
  })

  it('normalizes the email address', async () => {
    const res = await signupFan({ email: '  Fan@Example.COM ' })

    expect(res.status).toBe(201)
    expect(res.body.user.email).toBe('fan@example.com')
  })

  it.each([
    ['missing name', { name: '' }, 'name'],
    ['invalid email', { email: 'not-an-email' }, 'email'],
    ['short password', { password: 'Ab1' }, 'password'],
    ['password without a number', { password: 'OnlyLetters' }, 'password'],
    ['password without a letter', { password: '1234567890' }, 'password'],
  ])('rejects invalid registration: %s', async (_label, overrides, field) => {
    const res = await signupFan(overrides)

    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
    expect(res.body.error.details.some((detail) => detail.field === field)).toBe(true)
    expect(await User.countDocuments()).toBe(0)
  })

  it('rejects a duplicate email regardless of casing', async () => {
    expect((await signupFan()).status).toBe(201)

    const duplicate = await signupFan({ email: 'FAN@example.com' })

    expect(duplicate.status).toBe(409)
    expect(duplicate.body.error.code).toBe('EMAIL_IN_USE')
    expect(await User.countDocuments()).toBe(1)
  })
})

describe('POST /api/auth/login', () => {
  it('logs in with valid credentials and returns a sanitized user', async () => {
    await signupFan()

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: ' FAN@Example.com ', password: FAN.password })

    expect(res.status).toBe(200)
    expect(typeof res.body.token).toBe('string')
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: FAN.name,
      email: FAN.email,
      role: 'fan',
    })
    expect(JSON.stringify(res.body)).not.toContain('passwordHash')
  })

  it('rejects a wrong password with 401', async () => {
    await signupFan()

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: FAN.email, password: 'WrongPassword1' })

    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS')
  })

  it('rejects an unknown email with the same generic message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: FAN.password })

    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS')
    expect(res.body.error.message).toBe('Invalid email or password.')
  })

  it('lets an administrator log in through the same endpoint with the verified role', async () => {
    await createAdmin()

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: ADMIN.email, password: ADMIN.password, expectedRole: 'admin' })

    expect(res.status).toBe(200)
    expect(res.body.user.role).toBe('admin')
    expect(typeof res.body.token).toBe('string')
  })

  it('blocks administrator login for a fan account with 403', async () => {
    await signupFan()

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: FAN.email, password: FAN.password, expectedRole: 'admin' })

    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('ROLE_NOT_ALLOWED')
    expect(res.body.token).toBeUndefined()
  })

  it('does not reveal the role mismatch when the password is wrong', async () => {
    await createAdmin()

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: ADMIN.email, password: 'WrongPassword1', expectedRole: 'fan' })

    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS')
  })
})

describe('Bearer authentication and GET /api/auth/me', () => {
  it('rejects a missing Authorization header', async () => {
    const res = await request(app).get('/api/auth/me')

    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('UNAUTHENTICATED')
  })

  it('rejects a malformed or invalid token', async () => {
    const malformed = await request(app).get('/api/auth/me').set('Authorization', 'Token abc')
    const invalid = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not.a.jwt')

    expect(malformed.status).toBe(401)
    expect(invalid.status).toBe(401)
    expect(invalid.body.error.code).toBe('INVALID_TOKEN')
  })

  it('rejects an expired token', async () => {
    const signup = await signupFan()
    const expired = jwt.sign({ sub: signup.body.user.id, role: 'fan' }, env.jwtSecret, {
      expiresIn: -10,
    })

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`)

    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('INVALID_TOKEN')
  })

  it('returns the current sanitized user for a valid token', async () => {
    const signup = await signupFan()

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signup.body.token}`)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ user: signup.body.user })
    expect(JSON.stringify(res.body)).not.toContain('passwordHash')
  })

  it('rejects a valid token whose account no longer exists', async () => {
    const signup = await signupFan()
    await User.deleteMany({})

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signup.body.token}`)

    expect(res.status).toBe(401)
  })
})

describe('role authorization middleware', () => {
  const protectedApp = express()
  protectedApp.get('/admin-only', authenticate, authorize('admin'), (_req, res) => {
    res.json({ ok: true })
  })
  protectedApp.use(errorHandler)

  it('allows admins and blocks fans', async () => {
    await createAdmin()
    const fanLogin = await signupFan()
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: ADMIN.email, password: ADMIN.password })

    const anonymous = await request(protectedApp).get('/admin-only')
    const fan = await request(protectedApp)
      .get('/admin-only')
      .set('Authorization', `Bearer ${fanLogin.body.token}`)
    const admin = await request(protectedApp)
      .get('/admin-only')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)

    expect(anonymous.status).toBe(401)
    expect(fan.status).toBe(403)
    expect(fan.body.error.code).toBe('FORBIDDEN')
    expect(admin.status).toBe(200)
    expect(admin.body).toEqual({ ok: true })
  })
})

describe('password hash exclusion', () => {
  it('never selects or serializes the password hash by default', async () => {
    const signup = await signupFan()

    const fetched = await User.findById(signup.body.user.id)
    expect(fetched.passwordHash).toBeUndefined()
    expect(fetched.toJSON()).not.toHaveProperty('passwordHash')
    expect(fetched.toPublicProfile()).toEqual(signup.body.user)

    const withHash = await User.findById(signup.body.user.id).select('+passwordHash')
    expect(withHash.passwordHash).toBeTruthy()
  })
})
