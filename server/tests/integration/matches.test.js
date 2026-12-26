import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../../app.js'
import { Ball } from '../../models/Ball.js'
import { Match } from '../../models/Match.js'
import { createSimulator } from '../../services/simulator.service.js'
import { User } from '../../models/User.js'
import { initializeDemoMatch, processDelivery } from '../../services/match.service.js'
import { signToken } from '../../utils/token.js'
import { clearDatabase, startTestDatabase } from '../helpers/testDb.js'

const app = createApp()
let testDb
let fanToken
let adminToken

async function createAccount(role) {
  const user = await User.create({
    name: role === 'admin' ? 'Match Admin' : 'Match Fan',
    email: `${role}@matches.test`,
    passwordHash: 'test-only-password-hash',
    role,
  })
  return signToken(user)
}

beforeAll(async () => {
  testDb = await startTestDatabase({ transactionSupport: true })
})

beforeEach(async () => {
  await clearDatabase()
  await initializeDemoMatch({ maxOvers: 1 })
  fanToken = await createAccount('fan')
  adminToken = await createAccount('admin')
})

afterAll(async () => {
  await testDb.stop()
})

describe('GET /api/matches', () => {
  it('returns a public scoreboard snapshot with accurate score and no internal fields', async () => {
    await processDelivery('demo', { batRuns: 4 })
    await processDelivery('demo', { batRuns: 0, extras: 1, extraType: 'wide' })

    const response = await request(app).get('/api/matches')

    expect(response.status).toBe(200)
    expect(response.body.matches).toHaveLength(1)
    expect(response.body.matches[0]).toMatchObject({
      matchId: 'demo',
      cycle: 1,
      status: 'live',
      innings: 1,
      runs: 5,
      wickets: 0,
      legalBalls: 1,
      overs: '0.1',
      runRate: 30,
      lastSeq: 2,
      maxOvers: 1,
      teams: [
        { id: expect.any(String), name: expect.any(String), shortName: expect.any(String) },
        { id: expect.any(String), name: expect.any(String), shortName: expect.any(String) },
      ],
    })
    expect(response.body.matches[0]).toHaveProperty('striker')
    expect(response.body.matches[0]).toHaveProperty('nonStriker')
    expect(response.body.matches[0]).toHaveProperty('bowler')
    expect(response.body.matches[0]).not.toHaveProperty('_id')
    expect(response.body.matches[0].teams[0].players).toHaveLength(11)
    expect(response.body.matches[0].teams[0].players[0]).toEqual({
      id: expect.any(String),
      name: expect.any(String),
      battingOrder: expect.any(Number),
    })
    expect(JSON.stringify(response.body)).not.toContain('passwordHash')
  })
})

describe('GET /api/matches/:id/balls', () => {
  it('defaults since to zero and returns every ball after the cursor in ascending order', async () => {
    await processDelivery('demo', { batRuns: 1 })
    await processDelivery('demo', { batRuns: 0, extras: 1, extraType: 'wide' })
    await processDelivery('demo', { batRuns: 2 })

    const all = await request(app).get('/api/matches/demo/balls')
    const afterFirst = await request(app).get('/api/matches/demo/balls?since=1')

    expect(all.status).toBe(200)
    expect(Object.keys(all.body)).toEqual(['balls'])
    expect(all.body.balls.map((ball) => ball.seq)).toEqual([1, 2, 3])
    expect(all.body.balls[0]).not.toHaveProperty('_id')
    expect(afterFirst.body.balls.map((ball) => ball.seq)).toEqual([2, 3])
  })

  it('returns an empty array when there are no newer events', async () => {
    const response = await request(app).get('/api/matches/demo/balls?since=0')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ balls: [] })
  })

  it.each(['-1', '1.5', 'not-a-number', '9007199254740992'])(
    'rejects invalid since value %s',
    async (since) => {
      const response = await request(app).get(`/api/matches/demo/balls?since=${since}`)
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('VALIDATION_ERROR')
    },
  )

  it('returns 404 for an unknown match', async () => {
    const response = await request(app).get('/api/matches/missing/balls')

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('MATCH_NOT_FOUND')
  })
})

describe('GET /api/matches/:id/balls/history', () => {
  it('returns a bounded older page in sequence order', async () => {
    for (let delivery = 0; delivery < 5; delivery += 1) {
      await processDelivery('demo', { batRuns: delivery % 2 })
    }

    const response = await request(app).get('/api/matches/demo/balls/history?before=5&limit=2')

    expect(response.status).toBe(200)
    expect(response.body.balls.map((ball) => ball.seq)).toEqual([3, 4])
    expect(response.body.hasMore).toBe(true)
  })

  it('rejects invalid pagination values', async () => {
    const response = await request(app).get('/api/matches/demo/balls/history?before=0&limit=101')
    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('VALIDATION_ERROR')
  })
})

describe('simulator controls and viewer tracking', () => {
  it('protects simulator status and pause/resume controls with administrator authorization', async () => {
    const anonymousStatus = await request(app).get('/api/matches/demo/simulator')
    const fanStatus = await request(app)
      .get('/api/matches/demo/simulator')
      .set('Authorization', `Bearer ${fanToken}`)
    const fanPause = await request(app)
      .post('/api/matches/demo/simulator/pause')
      .set('Authorization', `Bearer ${fanToken}`)

    expect(anonymousStatus.status).toBe(401)
    expect(fanStatus.status).toBe(403)
    expect(fanPause.status).toBe(403)

    const paused = await request(app)
      .post('/api/matches/demo/simulator/pause')
      .set('Authorization', `Bearer ${adminToken}`)
    const resumed = await request(app)
      .post('/api/matches/demo/simulator/resume')
      .set('Authorization', `Bearer ${adminToken}`)

    expect(paused.status).toBe(200)
    expect(paused.body.simulator).toMatchObject({ paused: true, pauseReason: 'manual' })
    expect(resumed.status).toBe(200)
    expect(resumed.body.simulator.paused).toBe(false)
    expect((await Match.findOne({ matchId: 'demo' }).lean()).lastSeq).toBe(0)
  })

  it('restores a confirmed manual pause and resumes with one timer and the next sequence', async () => {
    const timers = new Set()
    const options = {
      enabled: true,
      startPaused: false,
      randomSource: () => 0,
      setTimeoutFn(callback) { timers.add(callback); return callback },
      clearTimeoutFn(callback) { timers.delete(callback) },
    }
    const first = createSimulator(options)
    const restarted = createSimulator(options)
    try {
      first.start()
      expect(() => first.runAdminControl('simulate')).toThrow(/Pause the simulator/)
      const update = vi.spyOn(Match, 'updateOne').mockRejectedValueOnce(new Error('Pause write failed'))
      try {
        await expect(first.runAdminControl('pause')).rejects.toThrow('Pause write failed')
        expect(first.status()).toMatchObject({ running: false, paused: false })
        expect(() => first.runAdminControl('simulate')).toThrow(/Pause the simulator/)
      } finally {
        update.mockRestore()
      }
      const pausing = first.runAdminControl('pause')
      expect(first.status()).toMatchObject({ controlPending: true, paused: false })
      expect(() => first.runAdminControl('resume')).toThrow(/still in progress/)
      await pausing
      await first.runAdminControl('pause')
      expect(timers.size).toBe(0)
      const manual = first.runAdminControl('simulate')
      expect(() => first.runAdminControl('simulate')).toThrow(/still in progress/)
      const result = await manual
      expect(result.event.seq).toBe(1)
      expect(first.status()).toMatchObject({ paused: true, controlPending: false })
      await first.stop()

      const stored = await Match.findOne({ matchId: 'demo' }).lean()
      expect(stored).toMatchObject({ simulatorManuallyPaused: true, lastSeq: 1 })
      restarted.start({ restoreManualPause: stored.simulatorManuallyPaused })
      expect(timers.size).toBe(0)
      expect(restarted.status()).toMatchObject({ paused: true, running: false })
      await restarted.runAdminControl('resume')
      await restarted.runAdminControl('resume')
      expect(timers.size).toBe(1)
      expect(await Match.findById(stored._id).lean()).toMatchObject({ simulatorManuallyPaused: false, lastSeq: 1 })
      const [tick] = timers
      timers.delete(tick)
      tick()
      await restarted.runAdminControl('pause')
      expect(await Match.findById(stored._id).lean()).toMatchObject({ simulatorManuallyPaused: true, lastSeq: 2 })
      expect(timers.size).toBe(0)
    } finally {
      await first.stop()
      await restarted.stop()
    }
  })

  it('accepts a public viewer heartbeat without changing match state', async () => {
    const response = await request(app)
      .post('/api/matches/demo/viewers')
      .send({ viewerId: 'browser-viewer-123' })

    expect(response.status).toBe(200)
    expect(response.body.simulator).toHaveProperty('activeViewers')
    expect((await Match.findOne({ matchId: 'demo' }).lean()).lastSeq).toBe(0)
  })

  it('limits storage reporting to administrators', async () => {
    const anonymous = await request(app).get('/api/matches/demo/storage')
    const fan = await request(app)
      .get('/api/matches/demo/storage')
      .set('Authorization', `Bearer ${fanToken}`)
    const admin = await request(app)
      .get('/api/matches/demo/storage')
      .set('Authorization', `Bearer ${adminToken}`)

    expect(anonymous.status).toBe(401)
    expect(fan.status).toBe(403)
    expect(admin.status).toBe(200)
    expect(admin.body.storage).toHaveProperty('gzipBenchmark')
    expect(admin.body.storage.database).toHaveProperty('atlasQuotaEstimateBytes')
  })
})

describe('POST /api/matches/:id/simulate', () => {
  it('requires authentication and administrator authorization', async () => {
    const anonymous = await request(app).post('/api/matches/demo/simulate')
    const fan = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)

    expect(anonymous.status).toBe(401)
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED')
    expect(fan.status).toBe(403)
    expect(fan.body.error.code).toBe('FORBIDDEN')
  })

  it('returns 404 for an unknown match after administrator authorization', async () => {
    const response = await request(app)
      .post('/api/matches/missing/simulate')
      .set('Authorization', `Bearer ${adminToken}`)

    expect(response.status).toBe(404)
    expect(response.body.error.code).toBe('MATCH_NOT_FOUND')
  })

  it('persists one controlled delivery with consistent score and legal-ball totals', async () => {
    const response = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)

    expect(response.status).toBe(200)
    expect(response.body.event.seq).toBe(1)
    expect(response.body.scoreboard.lastSeq).toBe(1)

    const [match, ball] = await Promise.all([
      Match.findOne({ matchId: 'demo' }).lean(),
      Ball.findOne({ matchId: 'demo', seq: 1 }).lean(),
    ])
    expect(ball.totalRuns).toBe(ball.batRuns + ball.extras)
    expect(match.lastSeq).toBe(ball.seq)
    expect(match.runs).toBe(ball.totalRuns)
    expect(match.legalBalls).toBe(ball.isLegal ? 1 : 0)
    expect(response.body.scoreboard.runs).toBe(match.runs)
    expect(response.body.scoreboard.legalBalls).toBe(match.legalBalls)
  })

  it('keeps sequence continuity when a completed match advances to its next cycle', async () => {
    for (let ball = 0; ball < 6; ball += 1) {
      await processDelivery('demo', { batRuns: 0 })
    }
    await processDelivery('demo', { batRuns: 1 })

    const response = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)

    expect(response.status).toBe(200)
    expect(response.body.event).toMatchObject({ seq: 8, cycle: 2 })
    expect(response.body.scoreboard).toMatchObject({ cycle: 2, lastSeq: 8, runs: response.body.event.totalRuns })
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(8)

    const replay = await request(app).get('/api/matches/demo/balls?since=6')
    expect(replay.body.balls.map(({ seq, cycle }) => [seq, cycle])).toEqual([
      [7, 1],
      [8, 2],
    ])
  })
})
