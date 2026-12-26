import { api } from './api.js'

export async function askMatch(matchId, question, { signal, conversationId, withMetadata = false } = {}) {
  const body = { question, ...(conversationId && { conversationId }) }
  const { data } = await api.post(`/matches/${encodeURIComponent(matchId)}/ask`, body, { signal })
  return withMetadata ? data : data.answer
}

export function buildMatchWebSocketUrl(
  matchId,
  since,
  baseUrl = import.meta.env.VITE_API_BASE_URL || '/api',
) {
  const normalizedMatchId = typeof matchId === 'string'
    ? matchId.trim().toLowerCase()
    : ''
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedMatchId) || normalizedMatchId.length > 64) {
    throw new TypeError('matchId must be a valid public match identifier.')
  }
  if (!Number.isSafeInteger(since) || since < 0) {
    throw new TypeError('since must be a non-negative safe integer.')
  }

  if (/^https?:\/\//i.test(baseUrl)) {
    const apiUrl = new URL(baseUrl)
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'
    apiUrl.pathname = apiUrl.pathname.replace(/\/api\/?$/, '').replace(/\/+$/, '') + '/ws'
    apiUrl.search = ''
    apiUrl.hash = ''
    apiUrl.searchParams.set('matchId', normalizedMatchId)
    apiUrl.searchParams.set('since', String(since))
    return apiUrl.toString()
  }

  const protocol = globalThis.location?.protocol === 'https:' ? 'wss:' : 'ws:'
  const host = globalThis.location?.host
  if (!host) throw new Error('A browser location is required to build the WebSocket URL.')
  const url = new URL(`${protocol}//${host}/ws`)
  url.searchParams.set('matchId', normalizedMatchId)
  url.searchParams.set('since', String(since))
  return url.toString()
}

export async function fetchMatches({ signal } = {}) {
  const { data } = await api.get('/matches', { signal })
  return data.matches
}

export async function fetchUserPredictions(matchId, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/predictions`, { signal })
  return data.predictions
}

export async function submitPrediction(matchId, prediction, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.post(
    `/matches/${encodedMatchId}/predictions`,
    prediction,
    { signal },
  )
  return data.prediction
}

export async function fetchMatchLeaderboard(matchId, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/leaderboard`, { signal })
  return data.leaderboard
}

export async function fetchBallsAfter(matchId, since = 0, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/balls`, {
    params: { since },
    signal,
  })
  return data.balls
}

export async function fetchBallsBefore(matchId, before, limit = 60, { signal } = {}) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.get(`/matches/${encodedMatchId}/balls/history`, {
    params: { before, limit },
    ...(signal ? { signal } : {}),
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
