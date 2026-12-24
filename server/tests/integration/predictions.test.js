import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../../app.js'
import { Match } from '../../models/Match.js'
import { Prediction } from '../../models/Prediction.js'
import { User } from '../../models/User.js'
import { advanceDemoCycle, initializeDemoMatch, processDelivery } from '../../services/match.service.js'
import { signToken } from '../../utils/token.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

const app = createApp()
let testDb
let fan
let fanToken
let otherFanToken
let adminToken

async function createAccount(role, email) {
  const user = await User.create({
    name: role === 'admin' ? 'Match Admin' : 'Match Fan',
    email,
    passwordHash: 'test-only-password-hash',
    role,
  })
  return { user, token: signToken(user) }
}

function predictionRequest(token = fanToken, body = { innings: 1, over: 1, bucket: '6-10' }) {
  return request(app)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${token}`)
    .send(body)
}

beforeAll(async () => {
  testDb = await startTestDatabase({ transactionSupport: true })
})

beforeEach(async () => {
  await clearDatabase()
  await initializeDemoMatch({ maxOvers: 1 })
  const fanAccount = await createAccount('fan', 'fan@predictions.test')
  fan = fanAccount.user
  fanToken = fanAccount.token
  otherFanToken = (await createAccount('fan', 'other@predictions.test')).token
  adminToken = (await createAccount('admin', 'admin@predictions.test')).token
})

afterAll(async () => {
  await testDb.stop()
})

describe('match predictions', () => {
  it('persists an authenticated fan prediction and returns its authoritative status', async () => {
    const response = await predictionRequest(fanToken, {
      innings: 1,
      over: 1,
      bucket: '0-5',
      user: 'spoofed-user-id',
    })

    expect(response.status).toBe(201)
    expect(response.body.prediction).toMatchObject({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      bucket: '0-5',
      actualBucket: null,
      points: 0,
      status: 'pending',
    })
    const persisted = await Prediction.findById(response.body.prediction.id).lean()
    expect(persisted.user.toString()).toBe(fan._id.toString())

    const ownPredictions = await request(app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
    const otherPredictions = await request(app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${otherFanToken}`)
    expect(ownPredictions.body.predictions).toHaveLength(1)
    expect(otherPredictions.body.predictions).toEqual([])
  })

  it('rejects unsupported buckets and malformed innings or over values', async () => {
    for (const body of [
      { innings: 1, over: 1, bucket: '12+' },
      { innings: 3, over: 1, bucket: '0-5' },
      { innings: 1, over: 0, bucket: '0-5' },
    ]) {
      const response = await predictionRequest(fanToken, body)
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('VALIDATION_ERROR')
    }
    expect(await Prediction.countDocuments()).toBe(0)
  })

  it('requires a valid Bearer session and the fan role', async () => {
    const anonymous = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '0-5' })
    const admin = await predictionRequest(adminToken)

    expect(anonymous.status).toBe(401)
    expect(admin.status).toBe(403)
    expect(await Prediction.countDocuments()).toBe(0)
  })

  it('returns not found for a nonexistent match', async () => {
    const response = await request(app)
      .post('/api/matches/missing/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' })

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('MATCH_NOT_FOUND')
  })

  it('rejects duplicate predictions for the same cycle, innings and over', async () => {
    expect((await predictionRequest()).status).toBe(201)

    const duplicate = await predictionRequest()
    expect(duplicate.status).toBe(409)
    expect(duplicate.body.error.code).toBe('PREDICTION_ALREADY_SUBMITTED')
    expect(await Prediction.countDocuments()).toBe(1)
  })

  it('locks the over on its first attempt, including a wide', async () => {
    await processDelivery('demo', { batRuns: 0, extras: 1, extraType: 'wide' })

    const response = await predictionRequest()
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('PREDICTION_OVER_LOCKED')
    expect(match).toMatchObject({ legalBalls: 0, deliveryAttempts: 1 })
    expect(await Prediction.countDocuments()).toBe(0)
  })

  it('allows the first over of the next innings immediately after the innings transition', async () => {
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }

    const priorInnings = await predictionRequest(fanToken, {
      innings: 1,
      over: 1,
      bucket: '0-5',
    })
    const response = await predictionRequest(fanToken, {
      innings: 2,
      over: 1,
      bucket: '11+',
    })

    expect(priorInnings.status).toBe(409)
    expect(response.status).toBe(201)
    expect(response.body.prediction).toMatchObject({ innings: 2, over: 1 })
  })

  it('rejects a previous over and an unsupported future over', async () => {
    await Match.updateOne({ matchId: 'demo' }, { $set: { maxOvers: 2 } })
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }

    const previous = await predictionRequest(fanToken, {
      innings: 1,
      over: 1,
      bucket: '0-5',
    })
    const future = await predictionRequest(fanToken, {
      innings: 1,
      over: 3,
      bucket: '0-5',
    })

    expect(previous.status).toBe(409)
    expect(previous.body.error.code).toBe('PREDICTION_OVER_LOCKED')
    expect(future.status).toBe(409)
    expect(future.body.error.code).toBe('PREDICTION_OVER_UNAVAILABLE')
  })

  it('creates only one record under concurrent duplicate submissions', async () => {
    const responses = await Promise.all([
      predictionRequest(),
      predictionRequest(),
    ])

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409])
    expect(await Prediction.countDocuments()).toBe(1)
  })

  it('serializes a submission concurrent with the over starting', async () => {
    const [response] = await Promise.all([
      predictionRequest(),
      processDelivery('demo', { batRuns: 0, extras: 1, extraType: 'no-ball' }),
    ])

    expect([201, 409]).toContain(response.status)
    if (response.status === 409) {
      expect(response.body.error.code).toBe('PREDICTION_OVER_LOCKED')
      expect(await Prediction.countDocuments()).toBe(0)
    } else {
      expect(await Prediction.countDocuments()).toBe(1)
      expect((await Prediction.findById(response.body.prediction.id).lean()).status).toBe('pending')
    }
  })

  it('allows a new prediction in the next match cycle without replacing prior-cycle records', async () => {
    expect((await predictionRequest()).status).toBe(201)
    for (let delivery = 0; delivery < 12; delivery += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }
    const completedMatch = await predictionRequest(fanToken, {
      innings: 2,
      over: 1,
      bucket: '0-5',
    })
    expect(completedMatch.status).toBe(409)
    expect(completedMatch.body.error.code).toBe('MATCH_COMPLETED')
    await advanceDemoCycle()

    const response = await predictionRequest(fanToken, {
      innings: 1,
      over: 1,
      bucket: '11+',
    })

    expect(response.status).toBe(201)
    expect(response.body.prediction.cycle).toBe(2)
    expect((await Prediction.find({ user: fan._id }).sort({ cycle: 1 }).lean()).map(({ cycle }) => cycle))
      .toEqual([1, 2])
    expect((await Match.findOne({ matchId: 'demo' }).lean()).lastSeq).toBe(12)
  })
})
