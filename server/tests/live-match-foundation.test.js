import { describe, expect, it } from 'vitest'
import { env, envSchema } from '../config/env.js'
import { BOWLING_STYLES, PLAYER_ROLES } from '../models/Match.js'
import { DEMO_TEAMS } from '../data/demoTeams.js'
import { matchIdParamsSchema, sinceQuerySchema } from '../validators/match.validator.js'

describe('live match configuration', () => {
  it('uses the documented simulator defaults and disables it in tests', () => {
    const config = envSchema.parse({ NODE_ENV: 'development' })

    expect(config.SIMULATOR_ENABLED).toBe(true)
    expect(config.SIMULATOR_INTERVAL_MS).toBe(2500)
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
