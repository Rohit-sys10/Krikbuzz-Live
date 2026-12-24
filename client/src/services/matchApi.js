import { api } from './api.js'

export function buildMatchWebSocketUrl(matchId, since) {
  const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api'

  if (/^https?:\/\//i.test(baseUrl)) {
    const apiUrl = new URL(baseUrl)
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'
    apiUrl.pathname = apiUrl.pathname.replace(/\/api\/?$/, '').replace(/\/+$/, '') + '/ws'
    apiUrl.search = ''
    apiUrl.hash = ''
    apiUrl.searchParams.set('matchId', matchId)
    apiUrl.searchParams.set('since', String(since))
    return apiUrl.toString()
  }

  const protocol = globalThis.location?.protocol === 'https:' ? 'wss:' : 'ws:'
  const host = globalThis.location?.host
  if (!host) throw new Error('A browser location is required to build the WebSocket URL.')
  return `${protocol}//${host}/ws?matchId=${normalizedMatchId}&since=${encodedSince}`
}

export async function fetchMatches({ signal } = {}) {
  const { data } = await api.get('/matches', { signal })
  return data.matches
}

export async function fetchBallsAfter(matchId, since = 0, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/balls`, {
    params: { since },
    signal,
  })
  return data.balls
}

export async function fetchBallsBefore(matchId, before, limit = 60) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/balls/history`, {
    params: { before, limit },
  })
  return data
}

export async function registerMatchViewer(matchId, viewerId, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.post(
    `/matches/${encodedMatchId}/viewers`,
    { viewerId },
    { signal },
  )
  return data.simulator
}

export async function simulateDelivery(matchId) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.post(`/matches/${encodedMatchId}/simulate`)
  return data
}

export async function fetchSimulatorStatus(matchId) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/simulator`)
  return data.simulator
}

export async function pauseSimulator(matchId) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.post(`/matches/${encodedMatchId}/simulator/pause`)
  return data.simulator
}

export async function resumeSimulator(matchId) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.post(`/matches/${encodedMatchId}/simulator/resume`)
  return data.simulator
}
