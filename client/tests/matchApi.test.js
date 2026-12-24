import { describe, expect, it, vi } from 'vitest'
import { buildMatchWebSocketUrl } from '../src/services/matchApi.js'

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
