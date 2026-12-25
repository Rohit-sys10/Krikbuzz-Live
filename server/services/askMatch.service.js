import { readBallsBefore } from './ballArchive.service.js'
import { getMatchById } from './match.service.js'
import { calculateRunRate, formatOvers } from '../utils/cricket.utils.js'
import { HttpError } from '../utils/HttpError.js'

const supported = [
  ['score', /^(?:(?:what is|what's|show me) (?:the )?)?(?:current )?score(?: (?:right )?now)?$/],
  ['scorer', /^(?:(?:(?:who is|who's|show me) (?:the )?)?(?:current )?(?:top|highest|leading) (?:run )?scorer|who (?:has )?scored the most runs)$/],
  ['wickets', /^(?:how many wickets(?: have fallen| are down| has the batting team lost)?|wickets(?: lost)?|(?:what is|what's) the wicket count)$/],
  ['rate', /^(?:(?:what is|what's|show me) (?:the )?)?(?:current )?run rate$/],
  ['last-over', /^(?:(?:last|previous) over(?: runs)?|(?:how many runs|what were the runs) (?:were scored )?in (?:the )?(?:last|previous) (?:completed )?over)$/],
  ['previous-cycle-over', /^(?:previous cycle(?:'s)? (?:last|final) over(?: runs)?|(?:last|final) over(?: runs)? (?:of|in) (?:the )?previous cycle)$/],
  ['target', /^(?:(?:what is|what's|show me) (?:the )?)?(?:chase )?target$/],
]
const unsupported = 'I can answer questions about the score, top scorer, wickets, run rate, last completed over, previous cycle’s final over, or chase target.'
const unavailable = 'The stored match data is insufficient to answer that question.'

async function overFacts(match, previousCycle) {
  const cycle = previousCycle ? match.cycle - 1 : match.cycle
  const ceiling = previousCycle ? match.cycleStartSeq : match.lastSeq + 1
  if (cycle < 1 || !Number.isSafeInteger(ceiling)) return
  const { balls } = await readBallsBefore(match.matchId, ceiling, 100)
  const relevant = balls.filter((ball) => ball.cycle === cycle &&
    (previousCycle || ball.innings === match.innings))
  const last = previousCycle || match.status === 'completed'
    ? relevant.at(-1)
    : relevant.findLast((ball) => ball.isLegal && ball.scoreAfter.legalBalls % 6 === 0)
  if (!last) return
  const deliveries = relevant.filter((ball) =>
    ball.innings === last.innings && ball.over === last.over && ball.seq <= last.seq)
  if (deliveries[0]?.deliveryInOver !== 1 || deliveries.length !== last.deliveryInOver ||
      deliveries.some((ball, index) => ball.seq !== deliveries[0].seq + index)) return
  const runs = deliveries.reduce((total, ball) => total + ball.totalRuns, 0)
  if (!Number.isSafeInteger(runs)) return
  return { cycle, innings: last.innings, over: last.over, runs, seq: last.seq }
}

async function answerChoices(match, intent) {
  const team = match.teams.find(({ id }) => id === match.battingTeam)
  if (intent === 'score' && team) {
    return [`${team.name} are ${match.runs}/${match.wickets} after ${formatOvers(match.legalBalls)} overs.`,
      `The score is ${match.runs} runs for ${match.wickets} wickets in ${formatOvers(match.legalBalls)} overs for ${team.name}.`]
  }
  if (intent === 'wickets') {
    return [`Wickets lost in this innings: ${match.wickets}.`, `This innings has ${match.wickets} wickets down.`]
  }
  if (intent === 'rate' && match.legalBalls) {
    const rate = calculateRunRate(match.runs, match.legalBalls).toFixed(2)
    return [`The run rate is ${rate} runs per over.`, `This innings is scoring at ${rate} runs per over.`]
  }
  if (intent === 'target' && match.target) {
    return [`The chase target is ${match.target} runs.`, `The batting side needs ${match.target} runs in total to win.`]
  }
  if (intent === 'scorer' && team) {
    const names = new Map(team.players.map(({ id, name }) => [id, name]))
    const batters = match.playerStats.filter(({ playerId, batting }) =>
      names.has(playerId) && (batting.runs > 0 || batting.balls > 0))
    if (!batters.length) return
    const runs = Math.max(...batters.map(({ batting }) => batting.runs))
    const leaders = batters.filter(({ batting }) => batting.runs === runs)
      .map(({ playerId }) => names.get(playerId)).sort()
    return [`Top scorer${leaders.length > 1 ? 's' : ''}: ${leaders.join(', ')}, ${runs} runs.`,
      `The innings-leading score is ${runs} runs, recorded by ${leaders.join(', ')}.`]
  }
  if (intent === 'last-over' || intent === 'previous-cycle-over') {
    const over = await overFacts(match, intent === 'previous-cycle-over')
    if (!over) return
    const reference = `Cycle ${over.cycle}, innings ${over.innings}, over ${over.over}`
    const runs = `${over.runs} run${over.runs === 1 ? '' : 's'}`
    return [`${reference}: ${runs} through delivery ${over.seq}.`,
      `${runs} came from ${reference.toLowerCase()}, ending at delivery ${over.seq}.`]
  }
}

function atSnapshot(match, answer, fallback) {
  const label = fallback ? 'Match data' : 'Verified match data'
  return { answer: `${label} (cycle ${match.cycle}, innings ${match.innings}, delivery ${match.lastSeq}): ${answer}` }
}

export function createAskMatch({ ai } = {}) {
  return async function ask(matchId, input) {
    const question = input.toLowerCase().trim().replace(/\?$/, '').trim().replace(/\s+/g, ' ')
    const intent = supported.find(([, pattern]) => pattern.test(question))?.[0]
    const match = await getMatchById(matchId)
    if (!match) throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
    if (!intent) return { answer: unsupported }

    const choices = await answerChoices(match, intent)
    if (!choices) return { answer: unavailable }
    const signal = AbortSignal.timeout(9_000)
    // The anchored grammar only admits preset statistical questions. A moderation outage
    // can safely return the local facts, but a confirmed rejection is final.
    let approved
    try { approved = await ai?.moderateChat(question, { signal }) } catch { /* Local output remains available. */ }
    if (approved === false) throw new HttpError(422, 'ASK_QUESTION_REJECTED', 'The question did not pass moderation.')

    let generated
    if (approved === true && !signal.aborted) {
      try {
        generated = await ai?.generate({
          purpose: 'qa', facts: JSON.stringify(choices), question: intent,
          answerChoices: choices, signal,
        })
      } catch { /* Verified facts are available without generation. */ }
    }

    const latest = await getMatchById(matchId)
    if (!latest) return { answer: unavailable }
    if (latest.lastSeq !== match.lastSeq || latest.cycle !== match.cycle || latest.innings !== match.innings) {
      const fresh = await answerChoices(latest, intent)
      return fresh ? atSnapshot(latest, fresh[0], true) : { answer: unavailable }
    }
    const verified = generated?.source === 'ai' && choices.includes(generated.text)
    return atSnapshot(match, verified ? generated.text : choices[0], !verified)
  }
}
