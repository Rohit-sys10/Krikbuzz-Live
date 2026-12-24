import { api } from './api.js'

export async function fetchChatHistory(matchId, { before, signal } = {}) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/chat`, {
    params: { before, limit: 50 },
    signal,
  })
  return data
}

export async function postChatMessage(matchId, text) {
  const { data } = await api.post(`/matches/${encodeURIComponent(matchId)}/chat`, { text })
  return data.message
}
