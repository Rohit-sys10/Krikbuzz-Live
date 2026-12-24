import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose from 'mongoose'
import { clearDatabase, startTestDatabase } from './helpers/testDb.js'
import { User } from '../models/User.js'
import { Match } from '../models/Match.js'
import { Ball } from '../models/Ball.js'
import { Prediction } from '../models/Prediction.js'
import { ChatMessage } from '../models/ChatMessage.js'

let testDb

beforeAll(async () => {
  testDb = await startTestDatabase()
})

afterEach(async () => {
  await clearDatabase()
})

afterAll(async () => {
  await testDb.stop()
})

async function makeUser(email = 'fan@example.com') {
  return User.create({ name: 'Fan', email, passwordHash: 'hash-placeholder', role: 'fan' })
}

async function makeMatch() {
  return Match.create({
    matchId: 'demo',
    teams: [
      {
        id: 'cts',
        name: 'Coastal Titans',
        shortName: 'CTS',
        players: [{ id: 'p1', name: 'A. Rathore', role: 'batter' }],
      },
      { id: 'hls', name: 'Highland Strikers', shortName: 'HLS', players: [] },
    ],
    format: 'T20',
    status: 'live',
  })
}

function makeBall(match, overrides = {}) {
  return Ball.create({
    matchId: match.matchId,
    cycle: 1,
    seq: 1,
    innings: 2,
    over: 1,
    deliveryInOver: 1,
    batter: { id: 'p1', name: 'A. Rathore' },
    bowler: { id: 'p9', name: 'L. Frost' },
    batRuns: 1,
    extras: 0,
    totalRuns: 1,
    isLegal: true,
    scoreAfter: { runs: 1, wickets: 0, legalBalls: 1 },
    ...overrides,
  })
}

describe('User model', () => {
  it('enforces unique normalized emails at the database level', async () => {
    await makeUser('fan@example.com')

    await expect(makeUser('FAN@example.com')).rejects.toMatchObject({ code: 11000 })
    expect(await User.countDocuments()).toBe(1)
  })

  it('only allows the fan and admin roles', async () => {
    await expect(
      User.create({ name: 'Bad', email: 'bad@example.com', passwordHash: 'x', role: 'owner' }),
    ).rejects.toThrow(/role/)
  })
})

describe('Match model', () => {
  it('requires two teams and applies sensible defaults', async () => {
    const match = await makeMatch()
    expect(match.matchId).toBe('demo')
    expect(match.cycle).toBe(1)
    expect(match.runs).toBe(0)
    expect(match.lastSeq).toBe(0)
    expect(match.deliveryAttempts).toBe(0)
    expect(match.maxOvers).toBe(5)
    expect(match.freeHit).toBe(false)
    expect(match.teams[0].players[0].name).toBe('A. Rathore')

    await expect(
      Match.create({
        matchId: 'solo',
        teams: [{ id: 'x', name: 'Only Team', shortName: 'ONE' }],
        format: 'T20',
      }),
    ).rejects.toThrow(/exactly two teams/)
  })

  it('enforces a unique public match id', async () => {
    await makeMatch()
    await expect(makeMatch()).rejects.toMatchObject({ code: 11000 })
  })

  it('rejects invalid score integers and unsupported formats', async () => {
    await expect(makeMatch().then((match) => {
      match.runs = 1.5
      return match.save()
    })).rejects.toThrow(/safe integer/)

    await expect(
      Match.create({
        matchId: 'invalid-format',
        teams: [
          { id: 'x', name: 'Team X', shortName: 'X' },
          { id: 'y', name: 'Team Y', shortName: 'Y' },
        ],
        format: 'T100',
      }),
    ).rejects.toThrow(/format/)
  })

  it('stores per-innings player scorecards', async () => {
    const match = await makeMatch()
    match.inningsHistory.push({
      innings: 1,
      battingTeam: 'cts',
      bowlingTeam: 'hls',
      runs: 2,
      wickets: 0,
      legalBalls: 1,
      playerStats: [{ playerId: 'p1', batting: { runs: 2, balls: 1 } }],
    })
    await match.save()

    expect(match.inningsHistory[0].playerStats[0].batting.runs).toBe(2)
    expect(match.inningsHistory[0].playerStats[0].bowling.legalBalls).toBe(0)
  })

  it('bounds embedded innings history', async () => {
    const match = await makeMatch()
    match.inningsHistory = Array.from({ length: 5 }, (_, index) => ({
      innings: (index % 4) + 1,
      battingTeam: 'cts',
      bowlingTeam: 'hls',
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      playerStats: [],
    }))

    await expect(match.save()).rejects.toThrow(/four entries/)
  })

  it('bounds player-stat arrays embedded in match history', async () => {
    const match = await makeMatch()
    match.inningsHistory.push({
      innings: 1,
      battingTeam: 'cts',
      bowlingTeam: 'hls',
      playerStats: Array.from({ length: 45 }, () => ({ playerId: 'p1' })),
    })

    await expect(match.save()).rejects.toThrow(/44 entries/)
  })
})

describe('Ball model', () => {
  it('enforces unique (matchId, seq) and supports deliveries-after queries', async () => {
    const match = await makeMatch()
    await makeBall(match, { seq: 1, deliveryInOver: 1 })
    await makeBall(match, { seq: 2, deliveryInOver: 2, totalRuns: 4, batRuns: 4 })
    await makeBall(match, { seq: 3, deliveryInOver: 3, totalRuns: 0, batRuns: 0 })

    await expect(makeBall(match, { seq: 2, deliveryInOver: 4 })).rejects.toMatchObject({
      code: 11000,
    })

    const after = await Ball.find({ matchId: match.matchId, seq: { $gt: 1 } }).sort({
      seq: 1,
    })
    expect(after.map((ball) => ball.seq)).toEqual([2, 3])
  })

  it('has the required indexes', async () => {
    const indexes = await Ball.collection.indexes()

    const unique = indexes.find(
      (index) => index.key.matchId === 1 && index.key.seq === 1 && index.unique,
    )
    const overLookup = indexes.find(
      (index) =>
        index.key.matchId === 1 &&
        index.key.cycle === 1 &&
        index.key.innings === 1 &&
        index.key.over === 1,
    )

    expect(unique).toBeTruthy()
    expect(overLookup).toBeTruthy()
  })

  it('rejects an invalid extra type', async () => {
    const match = await makeMatch()
    await expect(makeBall(match, { extraType: 'penalty' })).rejects.toThrow(/extraType/)
  })

  it('defaults commentary status to not-requested and validates pending work', async () => {
    const match = await makeMatch()
    const ball = await makeBall(match)
    expect(ball.commentaryStatus).toBe('not-requested')
    ball.commentaryStatus = 'pending'
    await expect(ball.save()).resolves.toBeTruthy()
  })

  it('rejects unsupported delivery combinations and fractional values', async () => {
    const match = await makeMatch()
    await expect(
      makeBall(match, { extraType: 'wide', extras: 1, totalRuns: 3, isLegal: false }),
    ).rejects.toThrow(/totalRuns/)
    await expect(
      makeBall(match, { isWicket: true }),
    ).rejects.toThrow(/dismissalType/)
    await expect(
      makeBall(match, { seq: 1.5 }),
    ).rejects.toThrow(/safe integer/)
  })
})

describe('Prediction model', () => {
  const basePrediction = () => ({
    user: user._id,
    match: match._id,
    cycle: 1,
    innings: 2,
    over: 18,
    predictedBucket: '6-10',
  })
  let user
  let match

  beforeEach(async () => {
    user = await makeUser()
    match = await makeMatch()
  })

  it('prevents duplicate predictions for the same user, match cycle, innings and over', async () => {
    await Prediction.create(basePrediction())

    await expect(Prediction.create(basePrediction())).rejects.toMatchObject({ code: 11000 })
    await expect(
      Prediction.create({ ...basePrediction(), over: 19, predictedBucket: '0-5' }),
    ).resolves.toBeTruthy()
    await expect(
      Prediction.create({ ...basePrediction(), cycle: 2, predictedBucket: '11+' }),
    ).resolves.toBeTruthy()
  })

  it('only allows the three prediction buckets', async () => {
    await expect(
      Prediction.create({ ...basePrediction(), predictedBucket: '12+' }),
    ).rejects.toThrow(/predictedBucket/)
  })

  it('defaults to pending with zero points', async () => {
    const prediction = await Prediction.create(basePrediction())
    expect(prediction.status).toBe('pending')
    expect(prediction.points).toBe(0)
    expect(prediction.actualRuns).toBeNull()
    expect(prediction.actualBucket).toBeNull()
    expect(prediction.scoredAt).toBeNull()
  })

  it.each(['settled', 'void'])('supports the %s prediction state', async (status) => {
    const prediction = await Prediction.create({ ...basePrediction(), status })
    expect(prediction.status).toBe(status)
  })

  it('has the unique prediction index and leaderboard index', async () => {
    const indexes = await Prediction.collection.indexes()

    const unique = indexes.find(
      (index) =>
        index.key.user === 1 &&
        index.key.match === 1 &&
        index.key.cycle === 1 &&
        index.key.innings === 1 &&
        index.key.over === 1 &&
        index.unique,
    )
    const leaderboard = indexes.find(
      (index) =>
        index.key.match === 1 && index.key.cycle === 1 && index.key.points === -1,
    )

    expect(unique).toBeTruthy()
    expect(leaderboard).toBeTruthy()
  })
})

describe('ChatMessage model', () => {
  it('validates message length and trims text', async () => {
    const user = await makeUser()
    const match = await makeMatch()

    const message = await ChatMessage.create({
      match: match._id,
      user: user._id,
      text: '  What a finish!  ',
    })
    expect(message.text).toBe('What a finish!')
    expect(message.moderationStatus).toBe('pending')

    await expect(
      ChatMessage.create({ match: match._id, user: user._id, text: 'x'.repeat(281) }),
    ).rejects.toThrow(/280/)
    await expect(
      ChatMessage.create({ match: match._id, user: user._id, text: '   ' }),
    ).rejects.toThrow(/required|minimum/i)
  })

  it('supports chronological retrieval for a match', async () => {
    const user = await makeUser()
    const match = await makeMatch()

    const first = await ChatMessage.create({ match: match._id, user: user._id, text: 'First' })
    const second = await ChatMessage.create({ match: match._id, user: user._id, text: 'Second' })

    const timeline = await ChatMessage.find({ match: match._id }).sort({
      createdAt: 1,
      _id: 1,
    })

    expect(timeline.map((entry) => entry.text)).toEqual([first.text, second.text])
  })

  it('has the chronological index', async () => {
    const indexes = await ChatMessage.collection.indexes()
    const chronological = indexes.find(
      (index) => index.key.match === 1 && index.key.createdAt === 1 && index.key._id === 1,
    )
    expect(chronological).toBeTruthy()
    expect(mongoose.isValidObjectId(new mongoose.Types.ObjectId())).toBe(true)
  })
})
