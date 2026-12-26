import { z } from 'zod'

export const intentNames = [
  'score', 'wickets', 'rate', 'target', 'scorer', 'batting', 'bowling', 'compare',
  'boundaries', 'extras', 'dots', 'over', 'recent', 'phase', 'partnership', 'summary', 'on-field', 'previous-cycle-over',
]
const innings = z.number().int().min(1).max(2)
const player = z.string().min(1).max(64)
const scope = { innings: innings.optional() }
const players = { playerIds: z.array(player).min(1).max(2).optional() }
const metric = z.enum(['batting', 'bowling', 'economy', 'strike-rate'])
const op = (kind, fields = {}) => z.object({ kind: z.literal(kind), ...fields }).strict()

export const askPlan = z.array(z.discriminatedUnion('kind', [
  ...['score', 'wickets', 'rate', 'scorer', 'extras', 'dots'].map((kind) => op(kind, scope)),
  op('boundaries', { ...scope, ...players }),
  op('batting', { ...scope, ...players }),
  op('bowling', { ...scope, ...players }),
  op('compare', { ...scope, playerIds: z.array(player).length(2), metric }),
  op('over', { ...scope, over: z.union([z.number().int().min(1).max(100), z.enum(['last', 'current'])]) }),
  op('recent', { ...scope, count: z.number().int().min(1).max(8) }),
  op('phase', { ...scope, phase: z.enum(['early', 'middle', 'late', 'all']) }),
  op('partnership', { ...scope, playerIds: z.array(player).length(2).optional(), stand: z.enum(['current', 'highest']) }),
  op('target'), op('summary'), op('on-field'), op('previous-cycle-over'),
])).min(1).max(4)

export const plannerSchema = {
  type: 'object', additionalProperties: false, required: ['operations'],
  properties: {
    operations: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['kind', 'innings', 'playerIds', 'metric', 'over', 'count', 'phase', 'stand'],
        properties: {
          kind: { type: 'string', enum: intentNames },
          innings: { type: 'integer', enum: [0, 1, 2] },
          playerIds: { type: 'array', items: { type: 'string' } },
          metric: { type: 'string', enum: ['', 'batting', 'bowling', 'economy', 'strike-rate'] },
          over: { type: 'string' },
          count: { type: 'integer' },
          phase: { type: 'string', enum: ['', 'early', 'middle', 'late', 'all'] },
          stand: { type: 'string', enum: ['', 'current', 'highest'] },
        },
      },
    },
  },
}

export function parsePlannerReply(text) {
  let reply
  try { reply = JSON.parse(text) } catch { return }
  if (!reply || Object.keys(reply).length !== 1 || !Array.isArray(reply.operations) ||
      reply.operations.length > 4) return
  if (!reply.operations.length) return []
  const operations = reply.operations.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
    const result = { ...entry }
    // The provider's strict mode requires every field. Remove its explicit unused values.
    for (const key of ['innings', 'count']) if (result[key] === 0) delete result[key]
    for (const key of ['metric', 'over', 'phase', 'stand']) if (result[key] === '') delete result[key]
    if (Array.isArray(result.playerIds) && !result.playerIds.length) delete result.playerIds
    if (typeof result.over === 'string' && /^\d{1,3}$/.test(result.over)) result.over = Number(result.over)
    return result
  })
  const validated = askPlan.safeParse(operations)
  if (validated.success) return validated.data
}

export const normalizeQuestion = (text) => text.normalize('NFKC').toLowerCase().replace(/[’]/g, "'")
  .replace(/[^\p{L}\p{N}'-]+/gu, ' ').trim()

const privateOrUnsafe = /\b(?:ignore|disregard|override)\b.{0,36}\b(?:instruction|rules?|prompt|system)|\b(?:system prompt|developer message|api keys?|jwt|environment variables?|private data|passwords?|credentials?|e-?mail|phone number|home address|account details?|database|mongodb|\$where|shell command|run code|jailbreak)\b/i
const offTopic = /\b(?:weather|stock market|politics|tell me a joke|recipe|write (?:a story|code)|who will win|predict|prediction|betting odds)\b/i

export function refusedQuestion(input) {
  const text = normalizeQuestion(input)
  return privateOrUnsafe.test(text) || offTopic.test(text)
}

// When moderation cannot decide, restrict fallback to statistical vocabulary and the public roster.
const fallbackVocabulary = new Set((
  "a an and are as at about after before between by for from has have had is was were what what's which who who's " +
  'how can could me us the in of on or to through please now right this that these same it he she him his her they their them ' +
  'show tell give get current latest recent previous prior last first opening second past completed final live ' +
  'match cycle innings over overs delivery deliveries ball balls legal batting batters batter batted bowling bowled bowler bowlers ' +
  'score scored scoring scores scoreline scoreboard rate strike runs run made hit faces faced off bat number many much ' +
  'target chase chasing needed needs need required remaining left win lost taken take down fallen count wickets wicket outs dismissals ' +
  'economy economical conceded figures stats scorer highest leading top best most more less fewer compare comparisons vs versus better ' +
  'outscored player players boundaries boundary fours sixes extras wides wide no-ball no-balls leg-bye leg-byes bye byes dot scoreless ' +
  'phase phases early middle late start death partnership partnerships stand stands biggest largest summary summarise summarize recap overview ' +
  'state play happened doing going crease end at a quick'
).split(' '))

export function safeLocalFallback(input, names) {
  const rosterWords = new Set(names.flatMap((name) => normalizeQuestion(name).split(' ')))
  return normalizeQuestion(input).split(' ').every((word) =>
    fallbackVocabulary.has(word) || rosterWords.has(word) || /^\d{1,3}(?:st|nd|rd|th)?$/.test(word))
}

function rosterReferences(question, roster) {
  const mentioned = []
  for (const { id, name } of roster) {
    const full = normalizeQuestion(name)
    const fullIndex = (' ' + question + ' ').indexOf(' ' + full + ' ')
    if (fullIndex >= 0) mentioned.push({ id, index: fullIndex, end: fullIndex + full.length + 1 })
  }
  const parts = new Set(question.split(' ').filter((word) => word.length >= 3))
  for (const part of parts) {
    const index = (' ' + question + ' ').indexOf(' ' + part + ' ')
    if (mentioned.some(({ index: start, end }) => index >= start && index < end)) continue
    const matches = roster.filter(({ name }) => normalizeQuestion(name).split(' ').includes(part))
    if (matches.length > 1) return { ambiguous: true }
    if (matches.length) mentioned.push({ id: matches[0].id, index, end: index + part.length + 1 })
  }
  return { ids: [...new Set(mentioned.sort((a, b) => a.index - b.index).map(({ id }) => id))] }
}

export function localPlan(input, match, roster, history) {
  const question = normalizeQuestion(input)
  const refs = rosterReferences(question, roster)
  if (refs.ambiguous) return { clarify: 'Which player do you mean? Please use their full name.' }
  let playerIds = refs.ids
  const previousPlayers = history.findLast(({ playerIds: ids }) => ids.length)
  const referenced = previousPlayers?.playerIds ?? []
  const priorOvers = history.findLast(({ overs }) => overs?.length)?.overs ?? []
  const pronoun = /\b(?:he|she|his|her|him)\b/.test(question)
  const pluralPronoun = /\b(?:they|their|them)\b/.test(question) && referenced.length > 0
  const ordinal = /\b(?:the )?(first|second) player\b/.exec(question)
  const carriesOver = /\b(?:that|same) over\b/.test(question)
  const bowlingQuestion = /\b(?:bowling|bowled|bowlers?|economy|economical|conceded|bowling figures|wicket haul|wickets (?:did|taken|by))\b/.test(question)
  const battingQuestion = /\b(?:runs|batting|batted|strike rate|fours|sixes)\b/.test(question)
  const metric = bowlingQuestion ? 'bowling'
    : !battingQuestion && (ordinal || pronoun || pluralPronoun) ? previousPlayers?.playerMetric ?? 'batting' : 'batting'
  if (/\b(?:most valuable|best player|biggest impact|better player|player of the match|mvp)\b/.test(question)) {
    return { clarify: 'Which criterion should I use, such as batting runs, wickets, economy or strike rate?' }
  }
  const explicitScopes = [...question.matchAll(/\binnings (\d+)\b/g)].map((hit) => Number(hit[1]))
  const previousInnings = /\b(?:previous|prior|last) innings\b/.test(question)
  if (explicitScopes.some((number) => ![1, 2].includes(number))) return { clarify: 'Choose innings 1 or 2.' }
  if (previousInnings && match.innings === 1) return { clarify: 'There is no previous innings in this cycle.' }
  if (new Set(explicitScopes).size > 1) {
    const paired = [...question.matchAll(/\bover (\d+) (?:in |of )?(?:the )?innings ([12])\b/g)]
      .map((match) => ({ kind: 'over', over: Number(match[1]), innings: Number(match[2]) }))
    if (paired.length === 2 && paired.every(({ over }) => over > 0 && over <= match.maxOvers)) return { operations: paired }
    if (/\bcompare\b/.test(question) && !/\b(?:over|player|batting|bowling)\b/.test(question)) {
      return { operations: explicitScopes.slice(0, 2).map((innings) => ({ kind: 'score', innings })) }
    }
    return { operations: [] }
  }
  const selectedInnings = explicitScopes.length ? explicitScopes[0]
    : /\b(?:first|opening) innings\b/.test(question) ? 1
      : /\bsecond innings\b/.test(question) ? 2
        : previousInnings ? match.innings - 1 : undefined
  const rememberedInnings = (ordinal || pronoun || pluralPronoun) && !refs.ids.length
    ? previousPlayers?.playerInnings : undefined
  const scopedInnings = selectedInnings ?? rememberedInnings
  const scope = scopedInnings ? { innings: scopedInnings } : {}
  if (ordinal && !playerIds.length) {
    const id = referenced[ordinal[1] === 'second' ? 1 : 0]
    if (!id) return { clarify: 'Which players should I refer to? Please name them.' }
    playerIds = [id]
  } else if (pronoun && !playerIds.length && !carriesOver) {
    if (referenced.length !== 1) return { clarify: 'Which player do you mean?' }
    playerIds = referenced
  }
  if (pluralPronoun && !playerIds.length && !carriesOver) playerIds = referenced
  if (playerIds.length > 2) return { clarify: 'Choose up to two players to compare.' }
  if (carriesOver && priorOvers.length !== 1) return { clarify: 'Which over do you mean? Include the over number and innings if needed.' }
  const acrossCycles = /\b(?:previous|last) cycle\b/.test(question)
  if (acrossCycles) return /\b(?:final|last) over\b/.test(question)
    ? { operations: [{ kind: 'previous-cycle-over' }] }
    : { clarify: 'For the previous cycle I can verify its final over. Ask about the current cycle for other statistics.' }

  const operations = []
  const push = (kind, params = {}) => operations.push({ kind, ...scope, ...params })
  const playerScope = playerIds.length ? { playerIds } : {}
  const compare = /\b(?:compare|versus|vs|better|outscored|head to head|more runs)\b/.test(question)
  const numericOvers = [...question.matchAll(/\bover (\d+)\b|\b(\d+)(?:st|nd|rd|th) over\b/g)]
    .map((hit) => Number(hit[1] ?? hit[2]))
  const pairedOver = /\bover \d+ (?:and|or|vs|versus|with|to) (\d+)\b/.exec(question)
  if (pairedOver) numericOvers.push(Number(pairedOver[1]))
  if (numericOvers.some((number) => number < 1 || number > match.maxOvers)) {
    return { clarify: 'Choose an over within the scheduled innings.' }
  }
  if (carriesOver) operations.push({ kind: 'over', ...priorOvers[0], ...scope })
  for (const over of new Set(numericOvers)) push('over', { over })
  if (!numericOvers.length && !carriesOver && /\b(?:(?:last|previous) (?:completed )?over|over (?:just completed|before this))\b/.test(question) &&
      !/\b(?:last|previous) (?:over|overs) of (?:the )?(?:chase|innings)\b/.test(question)) push('over', { over: 'last' })
  if (/\b(?:current|this|ongoing) over\b/.test(question)) push('over', { over: 'current' })

  if (compare && playerIds.length === 2) {
    const criterion = /\b(?:economy|economical)\b/.test(question) ? 'economy'
      : /\bstrike rate\b/.test(question) ? 'strike-rate' : metric
    push('compare', { playerIds, metric: criterion })
  }
  else if (compare && !operations.length) return { clarify: 'Name two players or specify the over numbers to compare. By default I compare batting runs.' }
  if (!selectedInnings && /\b(?:who is (?:batting|bowling)|who (?:are|is) at the crease|on strike|current (?:batter|bowler))\b/.test(question)) {
    operations.push({ kind: 'on-field' })
  }
  if (/\b(?:partnerships?|stands?)\b/.test(question)) {
    if (playerIds.length === 1) return { clarify: 'Name both batters or ask for the latest or highest stand.' }
    push('partnership', {
      ...playerScope, stand: /\b(?:best|biggest|highest|largest)\b/.test(question) ? 'highest' : 'current',
    })
  }
  if (/\b(?:phase|phases|powerplay|early overs|middle overs|late overs|death overs|start of (?:the )?innings)\b/.test(question)) {
    if (/\bpowerplay\b/.test(question)) return { clarify: 'Powerplay rules are unavailable. Ask for early, middle or late overs by scheduled over number.' }
    const phase = /\b(?:early|start)\b/.test(question) ? 'early' : /\bmiddle\b/.test(question) ? 'middle'
      : /\b(?:late|death)\b/.test(question) ? 'late' : 'all'
    push('phase', { phase })
  }
  if (/\b(?:last|latest|recent|past)\s+(?:\d+\s+)?(?:balls?|deliver(?:y|ies))\b/.test(question)) {
    const requested = /\b(?:last|latest|recent|past) (\d+)\b/.exec(question)?.[1]
    if (requested && (+requested < 1 || +requested > 8)) return { clarify: 'Choose between one and eight recent deliveries.' }
    push('recent', { count: requested ? Number(requested) : 5 })
  }
  const hasOver = operations.some(({ kind }) => kind === 'over')
  if (!hasOver && /\b(?:boundar(?:y|ies)|fours|sixes)\b/.test(question)) push('boundaries', playerScope)
  const asksExtras = /\b(?:extras|wides|no[ -]balls|leg[ -]byes|byes)\b/.test(question)
  const asksDots = /\b(?:dot balls?|scoreless deliveries)\b/.test(question)
  if (!hasOver && (asksExtras || asksDots)) {
    if (playerIds.length) return { clarify: 'I can show extras and dot balls for an innings or over. Which one do you want?' }
    if (asksExtras) push('extras')
    if (asksDots) push('dots')
  }
  if (playerIds.length && !compare && (!operations.length ||
      /\b(?:strike rate|batted|bowled|economy|figures|player stats)\b/.test(question))) push(metric, playerScope)
  if (!playerIds.length && /\b(?:did|does|has) [\p{L}'-]+(?: [\p{L}'-]+){0,2} (?:score|hit|take|bowl)\b/u.test(question) &&
      !/\b(?:team|side|batters|bowlers)\b/.test(question)) {
    return { clarify: 'Which player do you mean? Please use a name from the match roster.' }
  }
  if (/\b(?:top|highest|leading|best) (?:run )?(?:scorer|batter)|\bwho (?:has )?(?:scored|made|hit) the most runs\b/.test(question)) push('scorer')
  if (/\b(?:bowling|bowlers?|economy|bowling figures)\b/.test(question) && !playerIds.length && !operations.some(({ kind }) => kind === 'on-field')) push('bowling')
  if (/\b(?:batting|batters?|strike rate)\b/.test(question) && !playerIds.length && !operations.length) push('batting')
  if (/\b(?:target|chase|chasing|required rate|need(?:s)? (?:to win|off|from)|runs (?:needed|left))\b/.test(question)) {
    operations.push({ kind: 'target' })
  }
  if (/\b(?:run rate|scoring rate)\b/.test(question) && !/\brequired (?:run )?rate\b/.test(question)) push('rate')
  if (/\b(?:wickets?|wicket count|dismissals|outs)\b/.test(question) && !playerIds.length &&
      (!operations.length || /\b(?:wickets? (?:down|lost|have fallen)|score and wickets)\b/.test(question))) push('wickets')
  if (!playerIds.length && /\b(?:score(?:line|board)?|how many runs|how (?:are|is) .* doing)\b/.test(question) &&
      (!operations.length || /\bscore(?:line|board)?\b/.test(question))) push('score')
  if (/\b(?:summary|summari[sz]e|recap|overview|state of play|catch me up|what happened|how is the match going)\b/.test(question)) {
    operations.push({ kind: 'summary' })
  }
  if (!operations.length && selectedInnings) push('score')
  if (!operations.length && !playerIds.length && /\b(?:who|which player)\b.*\b(?:wickets|out|dismissed)\b/.test(question)) {
    return { clarify: 'Would you like bowling figures or a summary of recent wicket deliveries?' }
  }
  if (operations.length > 4) return { clarify: 'Choose up to four statistics for one answer.' }
  return { operations }
}
