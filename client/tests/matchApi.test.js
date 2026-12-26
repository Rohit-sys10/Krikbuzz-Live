import { describe, expect, it, vi } from 'vitest'
import { api } from '../src/services/api.js'
import { resolveApiBaseUrl } from '../src/services/backendUrl.js'
import {
  buildMatchWebSocketUrl,
  fetchMatchLeaderboard,
  fetchUserPredictions,
  submitPrediction,
} from '../src/services/matchApi.js'

describe('resolveApiBaseUrl', () => {
  it.each(['https://api.example.test', 'https://api.example.test/api///'])(
    'uses one API prefix and a root WebSocket endpoint for %s',
    (value) => {
      const baseURL = resolveApiBaseUrl(value, { requireHttps: true })
      expect(api.getUri({ baseURL, url: '/matches' })).toBe('https://api.example.test/api/matches')
      expect(buildMatchWebSocketUrl('demo', 9, baseURL))
        .toBe('wss://api.example.test/ws?matchId=demo&since=9')
    },
  )

  it.each([undefined, '/api', 'http://api.example.test', 'https://api.example.test/ws',
    'https://api.example.test/api/api', 'https://api.example.test/api?token=value'])(
    'rejects unusable Vercel configuration %s',
    (value) => {
      expect(() => resolveApiBaseUrl(value, { requireHttps: true })).toThrow(/VITE_API_BASE_URL/)
    },
  )
})

describe('buildMatchWebSocketUrl', () => {
  it('builds a local ws URL with encoded match and cursor parameters', () => {
    vi.stubGlobal('location', { protocol: 'http:', host: 'localhost:5173' })
    const url = new URL(buildMatchWebSocketUrl(' Demo-1 ', 12))
    expect(url.protocol).toBe('ws:')
    expect(url.pathname).toBe('/ws')
    expect(url.searchParams.get('matchId')).toBe('demo-1')
    expect(url.searchParams.get('since')).toBe('12')
  })

  it('uses wss and removes an API suffix from an absolute backend URL', () => {
    const url = new URL(buildMatchWebSocketUrl('demo', 7, 'https://api.example.test/api'))
    expect(url.protocol).toBe('wss:')
    expect(url.host).toBe('api.example.test')
    expect(url.pathname).toBe('/ws')
    expect(url.searchParams.get('matchId')).toBe('demo')
    expect(url.searchParams.get('since')).toBe('7')
  })

  it('uses ws for an absolute http backend URL', () => {
    const url = new URL(buildMatchWebSocketUrl('demo', 3, 'http://api.example.test/api'))
    expect(url.protocol).toBe('ws:')
    expect(url.host).toBe('api.example.test')
    expect(url.pathname).toBe('/ws')
  })

  it('rejects malformed match ids and unsafe cursors', () => {
    vi.stubGlobal('location', { protocol: 'http:', host: 'localhost:5173' })
    expect(() => buildMatchWebSocketUrl('bad/id', 0)).toThrow(/matchId/)
    expect(() => buildMatchWebSocketUrl('demo', -1)).toThrow(/since/)
    expect(() => buildMatchWebSocketUrl('demo', 1.5)).toThrow(/since/)
  })
})

describe('prediction and leaderboard API calls', () => {
  it('loads authenticated user predictions with cancellation support', async () => {
    const controller = new AbortController()
    const predictions = [{ id: 'prediction-1', cycle: 2, bucket: '6-10' }]
    const get = vi.spyOn(api, 'get').mockResolvedValueOnce({ data: { predictions } })

    await expect(fetchUserPredictions('Demo-1', { signal: controller.signal }))
      .resolves.toEqual(predictions)
    expect(get).toHaveBeenCalledWith('/matches/Demo-1/predictions', { signal: controller.signal })
    get.mockRestore()
  })

  it('submits the server-defined innings, over and bucket', async () => {
    const prediction = { id: 'prediction-1', bucket: '11+', status: 'pending' }
    const post = vi.spyOn(api, 'post').mockResolvedValueOnce({ data: { prediction } })

    await expect(
      submitPrediction('demo', { cycle: 4, innings: 2, over: 3, bucket: '11+' }),
    ).resolves.toEqual(prediction)
    expect(post).toHaveBeenCalledWith(
      '/matches/demo/predictions',
      { cycle: 4, innings: 2, over: 3, bucket: '11+' },
      { signal: undefined },
    )
    post.mockRestore()
  })

  it('loads public leaderboard data', async () => {
    const leaderboard = [{ rank: 1, user: { id: 'fan-1', name: 'Fan' }, totalPoints: 10 }]
    const get = vi.spyOn(api, 'get').mockResolvedValueOnce({ data: { leaderboard } })

    await expect(fetchMatchLeaderboard('demo')).resolves.toEqual(leaderboard)
    expect(get).toHaveBeenCalledWith('/matches/demo/leaderboard', { signal: undefined })
    get.mockRestore()
  })
})
