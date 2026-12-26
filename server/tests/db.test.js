import mongoose from 'mongoose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectDatabase } from '../config/db.js'
import { env } from '../config/env.js'

vi.mock('../config/env.js', () => ({
  env: { nodeEnv: 'development', isProduction: false, isTest: false },
}))

const authority = 'mongodb+srv://example-user:placeholder@cluster.example.invalid'
const originalName = mongoose.connection.name

afterEach(() => {
  env.nodeEnv = 'development'
  env.isProduction = false
  mongoose.connection.name = originalName
  vi.restoreAllMocks()
})

describe('persistent database isolation', () => {
  it.each([authority, `${authority}/test`, 'invalid'])(
    'rejects an unsafe development URI before connecting (%s)',
    async (uri) => {
      const connect = vi.spyOn(mongoose, 'connect').mockResolvedValue(mongoose)
      const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})

      await expect(connectDatabase(uri)).rejects.toThrow(/MONGODB_URI|database target/)
      expect(connect).not.toHaveBeenCalled()
      expect(diagnostic.mock.calls.flat().join(' ')).not.toContain('placeholder')
    },
  )

  it.each([
    ['development', `${authority}/krikbuzz-local?authSource=admin`, 'krikbuzz-local'],
    ['production', `${authority}/test`, 'test'],
    ['production', authority, 'test'],
  ])('connects in %s and logs the resolved database name', async (nodeEnv, uri, name) => {
    env.nodeEnv = nodeEnv
    env.isProduction = nodeEnv === 'production'
    const connect = vi.spyOn(mongoose, 'connect').mockResolvedValue(mongoose)
    mongoose.connection.name = name
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await connectDatabase(uri)

    expect(connect).toHaveBeenCalledExactlyOnceWith(uri)
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `[database] Connected | environment=${nodeEnv} | database=${name}`,
    )
  })
})
