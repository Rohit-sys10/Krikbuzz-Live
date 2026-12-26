export function commentaryLabel(ball) {
  if (ball.commentaryStatus === 'completed' && ball.commentarySource === 'ai' && ball.commentary) {
    return 'AI-selected wording'
  }
  if (ball.commentaryStatus === 'pending' || ball.commentaryStatus === 'processing') {
    return 'Delivery summary · wording pending'
  }
  return 'Delivery summary'
}

export function validCommentaryUpdate(update) {
  return Number.isSafeInteger(update?.ballSeq) && update.ballSeq > 0 &&
    Number.isSafeInteger(update.cycle) && update.cycle > 0 &&
    typeof update.commentary === 'string' && update.commentary.trim() && update.commentary.length <= 160 &&
    ((update.commentaryStatus === 'completed' && update.commentarySource === 'ai') ||
      (update.commentaryStatus === 'fallback' && update.commentarySource === 'template'))
}

export function mergeCommentary(ball, update) {
  if (!update || ball.matchId !== update.matchId || ball.cycle !== update.cycle ||
      ball.seq !== update.ballSeq || ball.commentaryStatus === 'completed' ||
      ball.commentaryStatus === 'fallback') return ball
  const { commentary, commentarySource, commentaryStatus } = update
  return { ...ball, commentary, commentarySource, commentaryStatus }
}

export function mergeStoredBall(existing, incoming) {
  if (!existing) return incoming
  const update = { ...incoming, ballSeq: incoming.seq }
  return validCommentaryUpdate(update) ? mergeCommentary(existing, update) : existing
}

export function commentaryKey({ matchId, cycle, ballSeq }) {
  return JSON.stringify([matchId, cycle, ballSeq])
}
