import { ChatMessage } from '../models/ChatMessage.js'
import { HttpError } from '../utils/HttpError.js'
import { getMatchById } from './match.service.js'
import { broadcastMatchEvent } from './websocket.service.js'

export async function requireChatMatch(matchId) {
  const match = await getMatchById(matchId)
  if (!match) throw new HttpError(404, 'MATCH_NOT_FOUND', 'Match not found.')
  return match
}

function publicMessage(message, matchId, user) {
  return {
    id: message._id.toString(),
    matchId,
    text: message.text,
    createdAt: message.createdAt.toISOString(),
    sender: user ? { id: user._id.toString(), name: user.name } : null,
  }
}

export async function publishChatMessage({ match, user, text }) {
  const saved = await ChatMessage.create({
    match: match._id,
    user: user._id,
    text,
    moderationStatus: 'approved',
  })
  const message = publicMessage(saved, match.matchId, user)
  broadcastMatchEvent(match.matchId, { type: 'chat', matchId: match.matchId, message })
  return message
}

export async function listChatMessages(matchId, { before, limit }) {
  const match = await requireChatMatch(matchId)
  const filter = { match: match._id, moderationStatus: 'approved' }
  if (before) {
    filter.$or = [
      { createdAt: { $lt: before.createdAt } },
      { createdAt: before.createdAt, _id: { $lt: before.id } },
    ]
  }
  const records = await ChatMessage.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('user', 'name')
    .lean()
  const page = records.slice(0, limit)
  const oldest = page.at(-1)
  return {
    messages: page.map((message) => publicMessage(message, match.matchId, message.user)),
    nextCursor: records.length > limit ? `${oldest.createdAt.getTime()}.${oldest._id}` : null,
  }
}
