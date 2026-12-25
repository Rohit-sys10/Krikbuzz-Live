import { MAX_COMMENTARY_LENGTH } from '../models/Ball.js'

export { MAX_COMMENTARY_LENGTH }
export const MAX_COMMENTARY_BATCH = 8

const dismissals = {
  bowled: 'bowled', caught: 'caught', lbw: 'LBW', 'run-out': 'run out',
  stumped: 'stumped', 'hit-wicket': 'hit wicket',
}
const extras = { wide: 'Wide', 'no-ball': 'No-ball', bye: 'Bye', 'leg-bye': 'Leg bye' }

// Closed vocabulary. Neither player names nor instruction-like stored text reach the provider.
export function commentaryChoices(ball) {
  const runs = ball.totalRuns === 1 ? '1 run' : `${ball.totalRuns} runs`
  if (ball.isWicket) {
    const dismissal = dismissals[ball.dismissalType]
    const additional = ball.totalRuns ? ` ${runs} added.` : ''
    return [`Wicket, ${dismissal}.${additional}`, `The batter is out, ${dismissal}.${additional}`]
  }
  if (ball.extraType) {
    const extra = extras[ball.extraType]
    return [`${extra}, ${runs} in total.`, `${extra} called. ${runs} added.`]
  }
  if (ball.batRuns === 0) return ['Dot ball.', 'No run off that delivery.']
  if (ball.batRuns === 4) return ['Four runs off the bat.', 'The batter adds four.']
  if (ball.batRuns === 6) return ['Six runs off the bat.', 'The batter adds six.']
  return [`${runs} off the bat.`, `${runs} to the batter.`]
}

export function publicCommentary(ball) {
  return {
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    commentaryStatus: ball.commentaryStatus === 'processing' ? 'pending' : ball.commentaryStatus,
  }
}

export function validatedCommentary(text, requested) {
  if (!text) return new Map()
  let result
  try { result = JSON.parse(text) } catch { return new Map() }
  if (!Array.isArray(result?.lines) || result.lines.length > MAX_COMMENTARY_BATCH) return new Map()
  const choices = new Map(requested.map(({ seq, lines }) => [seq, lines]))
  const confirmed = new Map()
  const seen = new Set()
  for (const item of result.lines) {
    if (!choices.has(item?.seq)) return new Map()
    if (seen.has(item.seq)) {
      confirmed.delete(item.seq)
      continue
    }
    seen.add(item.seq)
    if (typeof item.text === 'string' && item.text.length <= MAX_COMMENTARY_LENGTH &&
        Object.keys(item).length === 2 && choices.get(item.seq).includes(item.text)) {
      confirmed.set(item.seq, item.text)
    }
  }
  return confirmed
}
