export function describeAskAnswer(answer, cycle, status) {
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Missing match answer')
  if (status === 'clarify') return { label: 'Please clarify', text: answer }
  if (status === 'unavailable') return { label: 'Match answer unavailable', text: answer }
  if (status === 'reset') return { label: 'Start a new question', text: answer }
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

export function presentAskReply(data, cycle) {
  const description = describeAskAnswer(data?.answer, cycle, data?.status)
  const prefix = /^(Verified match data|Match data) \(cycle (\d+), innings (\d+), delivery (\d+)\):\s*/
  const legacy = prefix.exec(data.answer)
  const snapshot = data.snapshot ?? (legacy && {
    cycle: Number(legacy[2]), innings: Number(legacy[3]), seq: Number(legacy[4]),
  })
  if (data.status === 'reset' || (Number.isSafeInteger(snapshot?.cycle) && snapshot.cycle !== cycle)) {
    return {
      status: 'reset', label: 'Conversation expired',
      text: 'Retry your question to start a new conversation about the current match.',
    }
  }
  const answered = ['verified', 'fallback'].includes(data.status) || (!data.status && legacy)
  if (!answered) {
    const status = data.status === 'clarify' ? 'clarify' : data.status === 'unavailable' ? 'unavailable' : 'refusal'
    return { ...description, status }
  }
  const ai = data.status === 'verified' || (!data.status && legacy?.[1] === 'Verified match data')
  const metadata = [
    ['Innings', snapshot?.innings, 1],
    ['Over', snapshot?.over, 1],
    ['Delivery', snapshot?.seq, 0],
  ].filter(([, value, min]) => Number.isSafeInteger(value) && value >= min)
    .map(([label, value]) => `${label} ${value}`)
  return {
    status: ai ? 'verified' : 'fallback',
    label: ai ? 'AI-assisted answer' : 'Recorded-data fallback',
    text: data.answer.replace(prefix, ''),
    metadata,
  }
}

const SCORE = ['Score', 'What is the current score?']
const BATTING = ['Batting', 'Who is the top scorer?']
const BOWLING = ['Bowling', 'Show the bowling figures']
const LAST_OVER = ['Last over', 'How many runs were scored in the last completed over?']
const CHASE = ['Chase', 'How many runs are needed to win the chase?']
const SUMMARY = ['Match summary', 'Summarize the match']
const RECENT = ['Recent balls', 'What happened in the last 3 deliveries?']
const BOUNDARIES = ['Boundaries', 'How many fours and sixes?']

export function askSuggestions({ hasBalls, hasOver, chase, completed, followUp, expanded }) {
  const choices = completed ? [SUMMARY, BATTING, BOWLING, LAST_OVER, SCORE]
    : chase ? [CHASE, hasOver ? LAST_OVER : RECENT, BOWLING, SUMMARY, BATTING, SCORE]
      : followUp ? [RECENT, BOUNDARIES, BOWLING, SUMMARY, BATTING, SCORE]
        : [SCORE, BATTING, BOWLING, hasOver ? LAST_OVER : SUMMARY, RECENT, SUMMARY]
  return [...new Map(choices.filter((item) => item !== RECENT || hasBalls)
    .map((item) => [item[0], item])).values()].slice(0, expanded ? 6 : 4)
}
