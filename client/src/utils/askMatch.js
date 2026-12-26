export function describeAskAnswer(answer, cycle) {
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Missing match answer')
  const snapshot = /^(Verified match data|Match data) \(cycle (\d+), innings \d+, delivery \d+\):/.exec(answer)
  if (snapshot) {
    if (Number(snapshot[2]) !== cycle) {
      return { label: 'Match cycle changed', text: 'Ask again for the current cycle.' }
    }
    return {
      label: snapshot[1] === 'Match data' ? 'Recorded-data fallback' : 'Verified answer',
      text: answer,
    }
  }
  if (answer.startsWith('I can answer questions about ')) return { label: 'Unsupported question', text: answer }
  if (answer === 'The stored match data is insufficient to answer that question.') {
    return { label: 'Match data unavailable', text: answer }
  }
  return { label: 'Match answer', text: answer }
}

export function askRetryDeadline(headers, now = Date.now()) {
  const value = headers?.get?.('Retry-After') ?? headers?.['retry-after']
  const deadline = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value)
  return Number.isFinite(deadline) ? Math.max(now, deadline) : now + 60_000
}
