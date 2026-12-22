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
    publicId: 'demo',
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
    match: match._id,
    cycle: 1,
    sequence: 1,
    innings: 2,
    over: 1,
    delivery: 1,
    batter: { id: 'p1', name: 'A. Rathore' },
    bowler: { id: 'p9', name: 'L. Frost' },
    runs: 1,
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
    expect(match.publicId).toBe('demo')
    expect(match.cycle).toBe(1)
    expect(match.runs).toBe(0)
    expect(match.latestSequence).toBe(0)
    expect(match.teams[0].players[0].name).toBe('A. Rathore')

    await expect(
      Match.create({
        publicId: 'solo',
        teams: [{ id: 'x', name: 'Only Team', shortName: 'ONE' }],
        format: 'T20',
      }),
    ).rejects.toThrow(/exactly two teams/)
  })

  it('enforces a unique public match id', async () => {
    await makeMatch()
    await expect(makeMatch()).rejects.toMatchObject({ code: 11000 })
  })
})

describe('Ball model', () => {
  it('enforces unique (match, sequence) and supports deliveries-after queries', async () => {
    const match = await makeMatch()
    await makeBall(match, { sequence: 1, delivery: 1 })
    await makeBall(match, { sequence: 2, delivery: 2, totalRuns: 4, runs: 4 })
    await makeBall(match, { sequence: 3, delivery: 3, totalRuns: 0, runs: 0 })

    await expect(makeBall(match, { sequence: 2, delivery: 4 })).rejects.toMatchObject({
      code: 11000,
    })

    const after = await Ball.find({ match: match._id, sequence: { $gt: 1 } }).sort({
      sequence: 1,
    })
    expect(after.map((ball) => ball.sequence)).toEqual([2, 3])
  })

  it('has the required indexes', async () => {
    const indexes = await Ball.collection.indexes()

    const unique = indexes.find(
      (index) => index.key.match === 1 && index.key.sequence === 1 && index.unique,
    )
    const overLookup = indexes.find(
      (index) =>
        index.key.match === 1 &&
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
    expect(prediction.actualBucket).toBeNull()
    expect(prediction.scoredAt).toBeNull()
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
