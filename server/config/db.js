import mongoose from 'mongoose'
import { env } from './env.js'

function validatePersistentTarget(uri) {
  const expected = env.isProduction ? 'test' : 'krikbuzz-local'
  let databaseName
  try {
    // The native driver parses the URI here without opening a connection.
    databaseName = new mongoose.mongo.MongoClient(uri).options.dbName
  } catch {
    console.error('[database] Invalid MONGODB_URI. Check the connection string syntax.')
    throw new Error('Invalid MONGODB_URI.')
  }
  if (databaseName !== expected) {
    console.error(`[database] MONGODB_URI must select database "${expected}" in ${env.nodeEnv}.`)
    throw new Error('Unexpected MongoDB database target.')
  }
  return expected
}

function logConnection() {
  console.log(`[database] Connected | environment=${env.nodeEnv} | database=${mongoose.connection.name}`)
}

/**
 * Connects Mongoose. When MONGODB_URI is set (MongoDB Atlas in production)
 * it is used directly. In development/test an unset MONGODB_URI falls back to
 * a temporary in-memory replica set so transactional services remain runnable.
 */
export async function connectDatabase(uri = env.mongodbUri) {
  if (uri && !env.isTest) {
    const expected = validatePersistentTarget(uri)
    await mongoose.connect(uri)
    if (mongoose.connection.name !== expected) {
      await mongoose.disconnect()
      console.error('[database] The connected database differs from the validated target.')
      throw new Error('Unexpected connected MongoDB database.')
    }
    logConnection()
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
  logConnection()
  console.log('[db] Using a temporary in-memory MongoDB replica set (data is lost on restart).')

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
