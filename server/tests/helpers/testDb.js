import mongoose from 'mongoose'
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server'
import { User } from '../../models/User.js'
import { Match } from '../../models/Match.js'
import { Ball } from '../../models/Ball.js'
import { BallArchive } from '../../models/BallArchive.js'
import { Prediction } from '../../models/Prediction.js'
import { ChatMessage } from '../../models/ChatMessage.js'

const models = [User, Match, Ball, BallArchive, Prediction, ChatMessage]

/**
 * Starts an isolated in-memory MongoDB and builds every model index.
 * Tests never read MONGODB_URI, so they cannot touch a real database.
 */
export async function startTestDatabase({ transactionSupport = false } = {}) {
  const mongo = transactionSupport
    ? await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    : await MongoMemoryServer.create()
  await mongoose.connect(mongo.getUri())
  await Promise.all(models.map((model) => model.init()))

  return {
    async stop() {
      await mongoose.disconnect()
      await mongo.stop()
    },
  }
}

export async function clearDatabase() {
  await Promise.all(models.map((model) => model.deleteMany({})))
}
