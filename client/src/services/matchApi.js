import { api } from './api.js'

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

export async function simulateDelivery(matchId) {
  const encodedMatchId = encodeURIComponent(matchId)
  const { data } = await api.post(`/matches/${encodedMatchId}/simulate`)
  return data
}
