import mongoose from 'mongoose'
import { env } from './env.js'

/**
 * Connects Mongoose. When MONGODB_URI is set (MongoDB Atlas in production)
 * it is used directly. In development/test an unset MONGODB_URI falls back to
 * a temporary in-memory replica set so transactional services remain runnable.
 */
export async function connectDatabase(uri = env.mongodbUri) {
  if (uri) {
    await mongoose.connect(uri)
    return {
      uri,
      close: () => mongoose.disconnect(),
    }
  }

  if (env.isProduction) {
    throw new Error('MONGODB_URI is required in production.')
  }

  const { MongoMemoryReplSet } = await import('mongodb-memory-server')
  const memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  const memoryUri = memoryServer.getUri()
  await mongoose.connect(memoryUri)
  console.log('[db] MONGODB_URI is not set. Using a temporary in-memory MongoDB replica set for local development (data is lost on restart).')

  if (env.nodeEnv === 'development') {
    const { seedDemoUsers } = await import('../services/demoSeed.service.js')
    await seedDemoUsers()
    console.log('[db] Seeded local demo accounts. See the README for local sign-in details.')
  }

  return {
    uri: memoryUri,
    close: async () => {
      await mongoose.disconnect()
      await memoryServer.stop()
    },
  }
}
