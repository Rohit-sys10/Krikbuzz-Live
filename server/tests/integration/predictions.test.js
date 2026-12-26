import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../../app.js'
import { Ball } from '../../models/Ball.js'
import { Match } from '../../models/Match.js'
import { Prediction } from '../../models/Prediction.js'
import { User } from '../../models/User.js'
import { advanceDemoCycle, initializeDemoMatch, processDelivery } from '../../services/match.service.js'
import {
  getMatchLeaderboard,
  recoverPendingPredictionSettlements,
  settlePendingPredictionsForOver,
} from '../../services/prediction.service.js'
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

  it.each(['0-5', '6-10', '11+'])('accepts the supported bucket %s', async (bucket) => {
    const response = await predictionRequest(fanToken, { innings: 1, over: 1, bucket })

    expect(response.status).toBe(201)
    expect(response.body.prediction).toMatchObject({ bucket, status: 'pending' })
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

  it('requires a valid Bearer session and the fan role for personal retrieval', async () => {
    const anonymous = await request(app).get('/api/matches/demo/predictions')
    const admin = await request(app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${adminToken}`)

    expect(anonymous.status).toBe(401)
    expect(admin.status).toBe(403)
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

  it.each(['wide', 'no-ball'])('locks the over on its first %s attempt', async (extraType) => {
    await processDelivery('demo', { batRuns: 0, extras: 1, extraType })

    const response = await predictionRequest()
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('PREDICTION_OVER_LOCKED')
    expect(match).toMatchObject({ legalBalls: 0, deliveryAttempts: 1 })
    expect(await Prediction.countDocuments()).toBe(0)
  })

  it('locks the over on its first legal delivery', async () => {
    await processDelivery('demo', { batRuns: 0 })

    const response = await predictionRequest()

    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('PREDICTION_OVER_LOCKED')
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
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    const incomplete = await Prediction.create({
      user: fan._id,
      match: match._id,
      cycle: 1,
      innings: 1,
      over: 2,
      predictedBucket: '0-5',
    })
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

    const stale = await predictionRequest(fanToken, { cycle: 1, innings: 1, over: 1, bucket: '0-5' })
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('PREDICTION_WINDOW_CLOSED')

    const response = await predictionRequest(fanToken, {
      innings: 1,
      over: 1,
      bucket: '11+',
    })

    expect(response.status).toBe(201)
    expect(response.body.prediction.cycle).toBe(2)
    expect(await Prediction.findById(incomplete._id).lean()).toMatchObject({
      status: 'void',
      actualRuns: null,
      points: 0,
    })
    expect((await Prediction.find({ user: fan._id }).sort({ cycle: 1, over: 1 }).lean())
      .map(({ cycle, over }) => [cycle, over]))
      .toEqual([[1, 1], [1, 2], [2, 1]])
    expect((await Match.findOne({ matchId: 'demo' }).lean()).lastSeq).toBe(12)
  })

  it('settles every prediction using all runs in an over, including wides and no-balls', async () => {
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    const thirdFan = await User.create({
      name: 'Third Fan',
      email: 'third@predictions.test',
      passwordHash: 'test-only-password-hash',
      role: 'fan',
    })
    await Prediction.create([
      { user: fan._id, match: match._id, cycle: 1, innings: 1, over: 1, predictedBucket: '0-5' },
      { user: (await User.findOne({ email: 'other@predictions.test' }))._id, match: match._id, cycle: 1, innings: 1, over: 1, predictedBucket: '6-10' },
      { user: thirdFan._id, match: match._id, cycle: 1, innings: 1, over: 1, predictedBucket: '11+' },
    ])

    let result
    for (const outcome of [
      { batRuns: 0, extras: 3, extraType: 'wide' },
      { batRuns: 0, extras: 1, extraType: 'no-ball' },
      { batRuns: 1 },
      { batRuns: 2 },
      { batRuns: 4 },
      { batRuns: 0 },
      { batRuns: 0 },
      { batRuns: 0 },
    ]) {
      result = await processDelivery('demo', outcome)
    }

    expect(result.settledPredictionCount).toBe(3)
    const predictions = await Prediction.find({ match: match._id }).sort({ predictedBucket: 1 }).lean()
    expect(predictions.map(({ predictedBucket, actualRuns, actualBucket, points, status }) => [
      predictedBucket,
      actualRuns,
      actualBucket,
      points,
      status,
    ])).toEqual([
      ['0-5', 11, '11+', 0, 'settled'],
      ['11+', 11, '11+', 10, 'settled'],
      ['6-10', 11, '11+', 3, 'settled'],
    ])
    expect(result.event.scoreAfter.legalBalls).toBe(6)
    expect(await Ball.countDocuments({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
    })).toBe(8)
    expect(await Ball.countDocuments({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      isLegal: true,
    })).toBe(6)
    const userPredictions = await request(app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
    expect(userPredictions.body.predictions[0]).toMatchObject({
      actualRuns: 11,
      actualBucket: '11+',
      status: 'settled',
    })
  })

  it('settles a shortened over when the innings ends with a valid final score', async () => {
    await Match.updateOne({ matchId: 'demo' }, { $set: { maxOvers: 2 } })
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 0, isWicket: true, dismissalType: 'bowled' })
    }
    const prediction = await predictionRequest(fanToken, {
      innings: 1,
      over: 2,
      bucket: '0-5',
    })
    expect(prediction.status).toBe(201)

    let result
    for (let delivery = 0; delivery < 4; delivery += 1) {
      result = await processDelivery('demo', { batRuns: 0, isWicket: true, dismissalType: 'bowled' })
    }

    expect(result.transition.inningsChanged).toBe(true)
    expect(result.event).toMatchObject({ innings: 1, over: 2, deliveryInOver: 4 })
    expect(result.settledPredictionCount).toBe(1)
    expect(await Prediction.findById(prediction.body.prediction.id).lean()).toMatchObject({
      actualRuns: 0,
      actualBucket: '0-5',
      points: 10,
      status: 'settled',
    })
  })

  it('settles pending completed-over records during restart recovery', async () => {
    for (let delivery = 0; delivery < 6; delivery += 1) {
      await processDelivery('demo', { batRuns: 1 })
    }
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    const pending = await Prediction.create({
      user: fan._id,
      match: match._id,
      cycle: 1,
      innings: 1,
      over: 1,
      predictedBucket: '6-10',
    })

    const recovered = await recoverPendingPredictionSettlements()
    const duplicateRecovery = await recoverPendingPredictionSettlements()

    expect(recovered).toEqual({ settledCount: 1, voidedCount: 0 })
    expect(duplicateRecovery).toEqual({ settledCount: 0, voidedCount: 0 })
    expect(await Prediction.findById(pending._id).lean()).toMatchObject({
      actualRuns: 6,
      actualBucket: '6-10',
      points: 10,
      status: 'settled',
    })
  })

  it('voids a closed prediction when no completed-over result can be recovered', async () => {
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    const pending = await Prediction.create({
      user: fan._id,
      match: match._id,
      cycle: 1,
      innings: 1,
      over: 1,
      predictedBucket: '0-5',
    })
    await Match.updateOne({ matchId: 'demo' }, { $set: { cycle: 2 } })

    const recovered = await recoverPendingPredictionSettlements()

    expect(recovered).toEqual({ settledCount: 0, voidedCount: 1 })
    expect(await Prediction.findById(pending._id).lean()).toMatchObject({
      actualRuns: null,
      actualBucket: null,
      points: 0,
      status: 'void',
    })
  })

  it('settles concurrent and repeated settlement attempts only once', async () => {
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    await Prediction.create({
      user: fan._id,
      match: match._id,
      cycle: 1,
      innings: 1,
      over: 1,
      predictedBucket: '6-10',
    })
    const settlement = {
      match: match._id,
      cycle: 1,
      innings: 1,
      over: 1,
      actualRuns: 6,
    }

    const concurrent = await Promise.all([
      settlePendingPredictionsForOver(settlement),
      settlePendingPredictionsForOver(settlement),
    ])
    const repeated = await settlePendingPredictionsForOver(settlement)

    expect(concurrent.reduce((total, count) => total + count, 0)).toBe(1)
    expect(repeated).toBe(0)
    expect(await Prediction.countDocuments({ status: 'settled', points: 10 })).toBe(1)
  })

  it('returns an empty public leaderboard when there are no settled predictions', async () => {
    const response = await request(app).get('/api/matches/demo/leaderboard')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ matchId: 'demo', leaderboard: [] })
  })

  it('aggregates all cycles and applies deterministic public ranking without private user fields', async () => {
    const match = await Match.findOne({ matchId: 'demo' }).lean()
    const beta = await User.create({
      name: 'Beta Fan',
      email: 'beta@predictions.test',
      passwordHash: 'test-only-password-hash',
      role: 'fan',
    })
    const zulu = await User.create({
      name: 'Zulu Fan',
      email: 'zulu@predictions.test',
      passwordHash: 'test-only-password-hash',
      role: 'fan',
    })
    const entries = [
      { user: fan._id, cycle: 1, predictedBucket: '6-10', actualBucket: '6-10', actualRuns: 6, points: 10, status: 'settled' },
      { user: fan._id, cycle: 2, predictedBucket: '11+', actualBucket: '0-5', actualRuns: 1, points: 0, status: 'settled' },
      { user: fan._id, cycle: 3, predictedBucket: '11+', actualBucket: null, actualRuns: null, points: 1000, status: 'pending' },
      { user: fan._id, cycle: 4, predictedBucket: '0-5', actualBucket: null, actualRuns: null, points: 0, status: 'void' },
      { user: beta._id, cycle: 1, predictedBucket: '0-5', actualBucket: '0-5', actualRuns: 5, points: 10, status: 'settled' },
      { user: zulu._id, cycle: 1, predictedBucket: '0-5', actualBucket: '0-5', actualRuns: 4, points: 10, status: 'scored' },
      { user: (await User.findOne({ email: 'admin@predictions.test' }))._id, cycle: 1, predictedBucket: '11+', actualBucket: '11+', actualRuns: 20, points: 100, status: 'settled' },
    ]
    await Prediction.create(entries.map((entry) => ({
      match: match._id,
      innings: 1,
      over: 1,
      ...entry,
    })))

    const response = await request(app).get('/api/matches/demo/leaderboard')

    expect(response.status).toBe(200)
    expect(response.body.leaderboard).toEqual([
      {
        rank: 1,
        user: { id: fan._id.toString(), name: 'Match Fan' },
        totalPoints: 10,
        predictionCount: 2,
        correctPredictionCount: 1,
      },
      {
        rank: 2,
        user: { id: beta._id.toString(), name: 'Beta Fan' },
        totalPoints: 10,
        predictionCount: 1,
        correctPredictionCount: 1,
      },
      {
        rank: 3,
        user: { id: zulu._id.toString(), name: 'Zulu Fan' },
        totalPoints: 10,
        predictionCount: 1,
        correctPredictionCount: 1,
      },
    ])
    expect(JSON.stringify(response.body)).not.toMatch(/email|password|token/i)
  })
})
