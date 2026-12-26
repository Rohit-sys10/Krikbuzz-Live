import { describe, expect, it } from 'vitest'
import { createRuntimeConfig, env, envSchema } from '../config/env.js'
import { assertManualSimulatorControlsAllowed } from '../controllers/match.controller.js'
import { BOWLING_STYLES, PLAYER_ROLES } from '../models/Match.js'
import { DEMO_TEAMS } from '../data/demoTeams.js'
import { matchIdParamsSchema, sinceQuerySchema } from '../validators/match.validator.js'

describe('live match configuration', () => {
  it('uses the documented simulator defaults and disables it in tests', () => {
    const config = envSchema.parse({ NODE_ENV: 'development' })

    expect(config.SIMULATOR_ENABLED).toBe(true)
    expect(config.SIMULATOR_INTERVAL_MS).toBe(2500)
    expect(config.SIMULATOR_MANUAL_CONTROLS).toBe(true)
    expect(config.SIMULATOR_START_PAUSED).toBe(false)
    expect(config.SIMULATOR_IDLE_PAUSE).toBe(true)
    expect(config.BALL_ARCHIVE_ENABLED).toBe(false)
    expect(config.DEMO_MAX_OVERS).toBe(5)
    expect(env.isTest).toBe(true)
    expect(env.simulatorEnabled).toBe(false)
  })

  it('rejects invalid simulator settings and supports explicit disabling', () => {
    expect(
      envSchema.safeParse({
        NODE_ENV: 'development',
        SIMULATOR_ENABLED: 'false',
        SIMULATOR_INTERVAL_MS: '0',
      }).success,
    ).toBe(false)
    expect(
      envSchema.safeParse({ NODE_ENV: 'development', SIMULATOR_INTERVAL_MS: '3001' }).success,
    ).toBe(false)
    expect(
      envSchema.safeParse({ NODE_ENV: 'development', DEMO_MAX_OVERS: '2.5' }).success,
    ).toBe(false)
    expect(
      envSchema.parse({ NODE_ENV: 'development', SIMULATOR_ENABLED: 'false' }).SIMULATOR_ENABLED,
    ).toBe(false)
  })

  it('normalizes browser origins and rejects paths, credentials and empty allowlists', () => {
    const config = envSchema.parse({ CLIENT_URL: 'https://Example.com/, http://localhost:5173' })
    expect(createRuntimeConfig(config, 'test-secret').clientUrls).toEqual([
      'https://example.com', 'http://localhost:5173',
    ])
    for (const CLIENT_URL of ['*,', ',', 'https://example.com/app', 'https://test@example.com']) {
      expect(envSchema.safeParse({ CLIENT_URL }).success).toBe(false)
    }
  })

  it('forces always-on, non-interactive competition mode and keeps archive opt-in', () => {
    const controlEnabledDevelopment = createRuntimeConfig(
      envSchema.parse({ NODE_ENV: 'development' }),
      'test-secret',
    )
    const development = createRuntimeConfig(
      envSchema.parse({
        NODE_ENV: 'development',
        SIMULATOR_START_PAUSED: 'true',
        SIMULATOR_IDLE_PAUSE: 'true',
        SIMULATOR_MANUAL_CONTROLS: 'false',
      }),
      'test-secret',
    )
    const competition = createRuntimeConfig(
      envSchema.parse({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost:27017/krikbuzz',
        JWT_SECRET: 'production-secret-with-at-least-32-characters',
        SIMULATOR_ENABLED: 'false',
      }),
      'production-secret',
    )

    expect(development).toMatchObject({
      simulatorStartPaused: true,
      simulatorIdlePauseEnabled: false,
      simulatorManualControlsEnabled: false,
    })
    expect(competition).toMatchObject({
      competitionMode: true,
      clientUrls: [],
      simulatorEnabled: true,
      simulatorStartPaused: false,
      simulatorIdlePauseEnabled: false,
      simulatorManualControlsEnabled: false,
      ballArchiveEnabled: false,
    })
    expect(() => assertManualSimulatorControlsAllowed(controlEnabledDevelopment)).not.toThrow()
    expect(() => assertManualSimulatorControlsAllowed(development)).toThrow(
      'Manual simulator controls are disabled by server configuration.',
    )
    let controlError
    try {
      assertManualSimulatorControlsAllowed(competition)
    } catch (error) {
      controlError = error
    }
    expect(controlError).toMatchObject({ status: 403, code: 'SIMULATOR_CONTROLS_DISABLED' })
  })

  it('only includes configured HTTPS browser origins in production', () => {
    const config = envSchema.parse({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb://localhost:27017/krikbuzz',
      JWT_SECRET: 'production-secret-with-at-least-32-characters',
      CLIENT_URL: 'https://krikbuzz.example/, http://localhost:5173',
    })
    expect(createRuntimeConfig(config, 'test-secret').clientUrls).toEqual(['https://krikbuzz.example'])
    expect(createRuntimeConfig(envSchema.parse({}), 'test-secret').clientUrls)
      .toEqual(['http://localhost:5173'])
  })

  it.each(['true', 'false'])('requires explicit production controls opt-in (%s)', (value) => {
    const config = createRuntimeConfig(envSchema.parse({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb://localhost:27017/test',
      JWT_SECRET: 'production-secret-with-at-least-32-characters',
      SIMULATOR_MANUAL_CONTROLS: value,
    }), 'test-secret')
    expect(config.simulatorManualControlsEnabled).toBe(value === 'true')
    expect(config.simulatorControlRequestsEnabled).toBe(value === 'true')
  })
})

describe('demo team data', () => {
  it('contains two fictional teams with complete, unique 11-player squads', () => {
    expect(DEMO_TEAMS).toHaveLength(2)
    const allPlayerIds = DEMO_TEAMS.flatMap((team) => team.players.map((player) => player.id))

    expect(new Set(allPlayerIds).size).toBe(22)
    for (const team of DEMO_TEAMS) {
      expect(team.players).toHaveLength(11)
      expect(team.players.map((player) => player.battingOrder).sort((a, b) => a - b)).toEqual(
        Array.from({ length: 11 }, (_, index) => index + 1),
      )
      for (const player of team.players) {
        const teamCode = team.id === 'aurora-falcons' ? 'af' : 'cw'
        expect(player.id).toMatch(new RegExp(`^${teamCode}-[a-z]+-[a-z]+$`))
        expect(PLAYER_ROLES).toContain(player.role)
        expect(BOWLING_STYLES).toContain(player.bowlingStyle)
      }
    }
  })
})

describe('match request validators', () => {
  it('normalizes valid match ids and rejects malformed ids', () => {
    expect(matchIdParamsSchema.parse({ id: ' Demo-1 ' })).toEqual({ id: 'demo-1' })
    expect(matchIdParamsSchema.safeParse({ id: 'bad/id' }).success).toBe(false)
  })

  it('defaults since to zero and accepts only non-negative safe integers', () => {
    expect(sinceQuerySchema.parse({})).toEqual({ since: 0 })
    expect(sinceQuerySchema.parse({ since: '12' })).toEqual({ since: 12 })
    for (const since of ['-1', '1.5', '01', '9007199254740992']) {
      expect(sinceQuerySchema.safeParse({ since }).success).toBe(false)
    }
  })
})
