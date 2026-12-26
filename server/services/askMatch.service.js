import { randomUUID } from 'node:crypto'
import { containsSensitiveAiInput } from './ai.service.js'
import { askPlan, localPlan, refusedQuestion, safeLocalFallback } from './askIntents.js'
import { createAskStatistics } from './askStatistics.js'
import { getMatchById } from './match.service.js'
import { HttpError } from '../utils/HttpError.js'

const unsupported = 'I can answer questions about the recorded score, players, overs, innings, chase, and other match statistics.'
const unavailable = 'The stored match data is insufficient to answer that question.'
const sessionExpired = 'Start a new question to continue this match conversation.'
const MAX_CONTEXT = 5
const CONVERSATION_LIMIT = 512
const CONVERSATION_TTL_MS = 20 * 60_000
const MAX_ACTIVE = 16
const MAX_FACT_CACHE = 256
const DECLINED = 'ASK_QUESTION_REJECTED'

const invalidQuestion = () => new HttpError(422, DECLINED, 'The question did not pass moderation.')
const busy = () => new HttpError(503, 'ASK_BUSY', 'Ask the Match is temporarily busy. Try again shortly.')
const response = (answer, status, extra) => ({ answer, status, ...extra })

function sameSnapshot(a, b) {
  return a.cycle === b.cycle && a.innings === b.innings && a.lastSeq === b.lastSeq
}

function present(match, text, verified) {
  const label = verified ? 'Verified match data' : 'Match data'
  return `${label} (cycle ${match.cycle}, innings ${match.innings}, delivery ${match.lastSeq}): ${text}`
}

export function createAskMatch({ ai, now = Date.now, deadlineMs = 9000 } = {}) {
  const conversations = new Map()
  const active = new Set()
  const cache = new Map()

  async function collectFacts(match, operations, roster, signal) {
    const stats = createAskStatistics(match, roster, signal)
    const facts = []
    for (const operation of operations) {
      const key = JSON.stringify([match.matchId, match.cycle, match.innings, match.lastSeq, operation])
      let fact = cache.get(key)
      if (!fact) {
        fact = await stats.read(operation)
        if (fact) {
          cache.set(key, fact)
          if (cache.size > MAX_FACT_CACHE) cache.delete(cache.keys().next().value)
        }
      }
      facts.push(fact)
    }
    return facts
  }

  function saveContext(id, scope, history, facts, operations) {
    const playerIds = [...new Set(facts.flatMap((fact) => fact?.playerIds ?? []))]
    const overs = facts.flatMap((fact) => fact?.over ? [fact.over] : [])
    const playerScopes = [...new Set(operations.flatMap((operation, i) =>
      facts[i]?.playerIds?.length && (facts[i].playerInnings || operation.innings)
        ? [facts[i].playerInnings ?? operation.innings] : []))]
    const playerMetrics = [...new Set(facts.flatMap((fact) => fact?.playerMetric ? [fact.playerMetric] : []))]
    const entry = {
      playerIds: playerIds.slice(0, 3),
      ...(playerMetrics.length === 1 && { playerMetric: playerMetrics[0] }),
      ...(playerScopes.length === 1 && { playerInnings: playerScopes[0] }),
      ...(overs.length && { overs }),
    }
    conversations.delete(id)
    conversations.set(id, { ...scope, history: [...history, entry].slice(-MAX_CONTEXT), expires: now() + CONVERSATION_TTL_MS })
    if (conversations.size > CONVERSATION_LIMIT) conversations.delete(conversations.keys().next().value)
  }

  async function answer(matchId, input, { userId, conversationId }, signal) {
    const match = await getMatchById(matchId)
    if (!match) throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
    const snapshot = { cycle: match.cycle, innings: match.innings, seq: match.lastSeq }
    const scopedResponse = (message, status) => response(message, status, { snapshot })
    const session = conversationId && conversations.get(conversationId)
    if (conversationId && (!session || session.userId !== userId || session.matchId !== matchId ||
        session.cycle !== match.cycle || session.expires <= now())) {
      return scopedResponse(sessionExpired, 'reset')
    }

    const roster = match.teams.flatMap((team) => team.players.map(({ id, name }) => ({ id, name })))
    const history = session?.history ?? []
    const parsed = localPlan(input, match, roster, history)
    if (parsed.clarify) return scopedResponse(parsed.clarify, 'clarify')
    let operations = parsed.operations

    let approved
    // During moderation outages, only local plans can return verified facts.
    if (operations.length || ai?.planMatchQuestion) {
      try { approved = await ai?.moderateChat(input, { signal }) }
      catch (error) { if (error?.code === 'invalid_input') throw invalidQuestion() }
    }
    if (approved === false) throw invalidQuestion()
    if (operations.length && approved !== true && !safeLocalFallback(input, [
      ...roster.map(({ name }) => name), ...match.teams.map(({ name }) => name),
    ])) return scopedResponse('Try a short question about recorded match statistics.', 'unavailable')
    if (!operations.length && approved === true && !signal.aborted) {
      try {
        operations = await ai?.planMatchQuestion?.({
          question: input, roster, context: history, innings: match.innings, maxOvers: match.maxOvers,
        }, { signal }) ?? []
      } catch { /* No local operation can resolve the question. */ }
    }

    const plan = askPlan.safeParse(operations)
    if (!plan.success) return scopedResponse(unsupported, 'unsupported')
    const people = new Set(roster.map(({ id }) => id))
    if (plan.data.some((operation) => operation.playerIds?.some((id) => !people.has(id)) ||
      (operation.kind === 'compare' && new Set(operation.playerIds).size !== 2) ||
      (Number.isInteger(operation.over) && operation.over > match.maxOvers))) {
      return scopedResponse(unsupported, 'unsupported')
    }

    // All operations read the same Match projection and a sequence-fenced hot/cold snapshot.
    const requests = [...new Map(plan.data.map((operation) => [JSON.stringify(operation), operation])).values()]
    const facts = await collectFacts(match, requests, roster, signal)
    const allMissing = (results) => results.every((fact) => !fact)
    function compose(results, alternate = false) {
      const lines = results.map((fact, i) => (alternate ? fact?.lines.at(-1) : fact?.lines[0])
        ?? `No verified ${requests[i].kind.replaceAll('-', ' ')} data for the requested scope.`)
      const overs = results.filter((fact) => fact?.over)
      if (overs.length === 2) {
        const [a, b] = overs
        const difference = a.totalRuns - b.totalRuns
        const leader = difference > 0 ? a : b
        lines.push(difference
          ? `Innings ${leader.over.innings}, over ${leader.over.over} yielded ${Math.abs(difference)} more ${Math.abs(difference) === 1 ? 'run' : 'runs'}.`
          : 'The two overs yielded the same runs.')
      }
      return lines.join(' ')
    }
    let alternatives = []
    let generated
    if (!allMissing(facts) && approved === true && !signal.aborted) {
      alternatives = [...new Set([compose(facts), compose(facts, true)])]
      try {
        generated = await ai?.generate({
          purpose: 'qa', facts: JSON.stringify(alternatives),
          question: requests.map(({ kind }) => kind).join(', '), answerChoices: alternatives, signal,
        })
      } catch { /* Deterministic facts remain available. */ }
    }

    const latest = await getMatchById(matchId)
    if (!latest || latest.cycle !== match.cycle) return scopedResponse(sessionExpired, 'reset')
    const fresh = sameSnapshot(match, latest)
    const results = fresh ? facts : await collectFacts(latest, requests, roster, signal)
    if (allMissing(results)) return scopedResponse(unavailable, 'unavailable')

    const id = conversationId ?? randomUUID()
    saveContext(id, { userId, matchId, cycle: latest.cycle, innings: latest.innings }, history, results, requests)
    const verified = fresh && generated?.source === 'ai' && alternatives.includes(generated.text)
    return response(present(latest, verified ? generated.text : compose(results), verified),
      verified ? 'verified' : 'fallback', {
        conversationId: id,
        snapshot: { cycle: latest.cycle, innings: latest.innings, seq: latest.lastSeq },
      })
  }

  return async function ask(matchId, input, options = {}) {
    if (refusedQuestion(input)) return response(unsupported, 'unsupported')
    if (containsSensitiveAiInput(input) || ai?.containsSensitiveInput?.(input)) throw invalidQuestion()
    const key = JSON.stringify([options.userId, matchId])
    if (active.size >= MAX_ACTIVE || active.has(key)) throw busy()
    active.add(key)
    try {
      return await answer(matchId, input, options, AbortSignal.timeout(deadlineMs))
    } finally {
      active.delete(key)
    }
  }
}
