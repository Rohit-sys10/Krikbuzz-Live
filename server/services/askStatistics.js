import { readBallsBefore } from './ballArchive.service.js'
import { calculateRunRate, formatOvers, SUPPORTED_EXTRAS } from '../utils/cricket.utils.js'

const MAX_CYCLE_DELIVERIES = 1500
const sum = (items, field) => items.reduce((total, item) => total + item[field], 0)
const pluralRuns = (runs) => `${runs} run${runs === 1 ? '' : 's'}`
const rate = (runs, balls) => calculateRunRate(runs, balls).toFixed(2)

export function createAskStatistics(match, roster, signal) {
  const people = new Map(roster.map(({ id, name }) => [id, name]))
  const teams = new Map(match.teams.map(({ id, name }) => [id, name]))
  const innings = new Map((match.inningsHistory ?? []).map((entry) => [entry.innings, entry]))
  innings.set(match.innings, match)
  let cycleRead

  async function readPage(before, count) {
    try {
      return (await readBallsBefore(match.matchId, before, count, { signal })).balls
    } catch (error) {
      if (!signal.aborted && error?.code !== 50 && error?.code !== 'ARCHIVE_BUSY') throw error
    }
  }

  function readCycle() {
    const firstSeq = match.cycleStartSeq ?? (match.cycle === 1 ? 1 : undefined)
    const count = match.lastSeq - firstSeq + 1
    if (!Number.isSafeInteger(count) || count < 0 || count > MAX_CYCLE_DELIVERIES || signal.aborted) return
    if (count === 0) return []
    cycleRead ??= readPage(match.lastSeq + 1, count).then((balls) => {
      if (balls?.length === count && balls.every((ball, i) =>
        ball.seq === firstSeq + i && ball.cycle === match.cycle)) return balls
    })
    return cycleRead
  }

  function score(entry) {
    const name = teams.get(entry.battingTeam)
    if (!name) return
    return [
      `${name} are ${entry.runs}/${entry.wickets} after ${formatOvers(entry.legalBalls)} overs.`,
      `The score is ${entry.runs} runs for ${entry.wickets} wickets in ${formatOvers(entry.legalBalls)} overs for ${name}.`,
    ]
  }

  function playerFigures(entry, kind, ids) {
    const teamId = kind === 'batting' ? entry.battingTeam : entry.bowlingTeam
    const squad = match.teams.find(({ id }) => id === teamId)?.players ?? []
    const squadIds = new Set(squad.map(({ id }) => id))
    const eligible = (entry.playerStats ?? []).filter(({ playerId, [kind]: figures }) =>
      squadIds.has(playerId) && (kind === 'batting'
        ? figures?.balls > 0 || figures?.runs > 0
        : figures?.legalBalls > 0 || figures?.runs > 0 || figures?.wickets > 0))
    if (ids) {
      const rows = ids.map((id) => eligible.find(({ playerId }) => playerId === id))
      return rows.every(Boolean) ? rows : []
    }
    return eligible.sort((a, b) => kind === 'batting'
      ? b.batting.runs - a.batting.runs
      : b.bowling.wickets - a.bowling.wickets || a.bowling.runs - b.bowling.runs)
  }

  function playerLine({ playerId, batting, bowling }, kind) {
    const name = people.get(playerId)
    if (kind === 'batting') {
      const strikeRate = batting.balls ? `, strike rate ${(100 * batting.runs / batting.balls).toFixed(2)}` : ''
      return `${name}: ${pluralRuns(batting.runs)} off ${batting.balls} balls, ${batting.fours} fours and ${batting.sixes} sixes${strikeRate}`
    }
    const economy = bowling.legalBalls ? `, economy ${rate(bowling.runs, bowling.legalBalls)}` : ''
    return `${name}: ${bowling.wickets} wickets for ${bowling.runs} from ${formatOvers(bowling.legalBalls)} overs${economy}`
  }

  function describePlayers(entry, operation) {
    const metric = operation.metric ?? operation.kind
    const kind = metric === 'economy' ? 'bowling' : metric === 'strike-rate' ? 'batting' : metric
    const candidates = operation.innings ? [entry] : [entry, ...[...innings.values()].filter((scope) => scope !== entry)]
    const recorded = operation.playerIds?.map((id) => {
      for (const scope of candidates) {
        const [row] = playerFigures(scope, kind, [id])
        if (row) return { row, innings: scope.innings }
      }
    }) ?? playerFigures(entry, kind).slice(0, 3).map((row) => ({ row, innings: entry.innings }))
    if (!recorded.length || recorded.some((record) => !record)) return
    const mixed = recorded.some((record) => record.innings !== recorded[0].innings)
    const rows = recorded.map(({ row }) => row)
    const text = recorded.map(({ row, innings: number }) =>
      `${playerLine(row, kind)}${mixed ? ` (innings ${number})` : ''}`).join('; ')
    const heading = mixed ? `Across innings, ${kind}` : `Innings ${recorded[0].innings} ${kind}`
    if (operation.kind !== 'compare') {
      const ranking = !operation.playerIds
        ? (kind === 'batting' ? ' leaders by runs' : ' leaders by wickets, then fewer runs conceded')
        : ''
      return {
        lines: [`${heading}${ranking}: ${text}.`],
        playerIds: rows.map(({ playerId }) => playerId),
        playerMetric: kind,
        playerInnings: recorded[0].innings,
      }
    }
    const [a, b] = rows
    let judgement
    if (metric === 'economy' || metric === 'strike-rate') {
      const economy = metric === 'economy'
      const getBalls = (row) => economy ? row.bowling.legalBalls : row.batting.balls
      if (!getBalls(a) || !getBalls(b)) return
      const values = rows.map((row) => Number((row[kind].runs * (economy ? 6 : 100) / getBalls(row)).toFixed(2)))
      const difference = values[0] - values[1]
      const leader = people.get((economy ? difference < 0 : difference > 0) ? a.playerId : b.playerId)
      const criterion = economy ? 'economy' : 'strike rate'
      judgement = difference ? `${leader} has the ${economy ? 'lower' : 'higher'} ${criterion}`
        : `They have the same ${criterion} to two decimal places`
    } else {
      const field = kind === 'batting' ? 'runs' : 'wickets'
      const difference = a[kind][field] - b[kind][field]
      const leader = people.get(difference > 0 ? a.playerId : b.playerId)
      const count = Math.abs(difference)
      const margin = kind === 'batting' ? pluralRuns(count) : `${count} wicket${count === 1 ? '' : 's'}`
      judgement = difference ? `${leader} leads by ${margin}` : `They are tied on ${field}`
    }
    return {
      lines: [`${heading}: ${text}. ${judgement}.`, `${judgement} ${mixed ? 'across innings' : `in innings ${recorded[0].innings}`}. ${text}.`],
      playerIds: operation.playerIds,
      playerMetric: kind,
      ...(!mixed && { playerInnings: recorded[0].innings }),
    }
  }

  function overFact(balls, entry, number, previousCycle = false) {
    const last = number === 'last' && !(previousCycle || entry.innings < match.innings || match.status === 'completed')
      ? balls.findLast((ball) => ball.isLegal && ball.scoreAfter.legalBalls % 6 === 0)
      : number === 'current' && entry === match && match.status !== 'completed'
        ? balls.findLast((ball) => ball.over === Math.floor(match.legalBalls / 6) + 1)
        : Number.isInteger(number) ? balls.findLast((ball) => ball.over === number) : balls.at(-1)
    if (!last) return
    const over = balls.filter((ball) => ball.cycle === last.cycle && ball.innings === last.innings && ball.over === last.over)
    if (over.length !== last.deliveryInOver || over.some((ball, index) =>
      ball.deliveryInOver !== index + 1 || ball.seq !== over[0].seq + index)) return
    const totalRuns = sum(over, 'totalRuns')
    const runs = pluralRuns(totalRuns)
    const wickets = over.filter((ball) => ball.isWicket).length
    const extras = sum(over, 'extras')
    const dots = over.filter((ball) => ball.isLegal && !ball.totalRuns).length
    const fours = over.filter((ball) => ball.batRuns === 4).length
    const sixes = over.filter((ball) => ball.batRuns === 6).length
    const details = `Wickets: ${wickets}. Extras: ${extras}. Dot balls: ${dots}. Fours: ${fours}. Sixes: ${sixes}.`
    const ref = `Cycle ${last.cycle}, innings ${last.innings}, over ${last.over}`
    return {
      lines: [
        `${ref}: ${runs} through delivery ${last.seq}. ${details}`,
        `${runs} came from ${ref.toLowerCase()}, ending at delivery ${last.seq}. ${details}`,
      ],
      ...(previousCycle ? {} : { over: { innings: last.innings, over: last.over }, totalRuns }),
    }
  }

  function chase() {
    if (!match.target) return
    if (match.status === 'completed') {
      return [`The chase target was ${match.target} runs. The innings has ended at ${match.runs}/${match.wickets}.`]
    }
    const remaining = Math.max(0, match.maxOvers * 6 - match.legalBalls)
    const needed = Math.max(0, match.target - match.runs)
    const required = remaining ? ` Required run rate: ${rate(needed, remaining)} per over.` : ''
    return [
      `The chase target is ${match.target} runs. ${pluralRuns(needed)} needed from ${remaining} legal balls with ${10 - match.wickets} wickets in hand.${required}`,
      `The batting side needs ${pluralRuns(needed)} from ${remaining} legal balls to reach ${match.target}, with ${10 - match.wickets} wickets in hand.${required}`,
    ]
  }

  function matchSummary() {
    const cards = [...innings.values()].map((entry) => `Innings ${entry.innings}: ${score(entry)?.[0] ?? 'Score unavailable.'}`)
    const result = match.result
    if (result?.type === 'tie' || result?.type === 'draw') {
      cards.push(result.type === 'tie' ? 'The match was tied.' : 'The match ended in a draw.')
    } else if (teams.has(result?.winnerTeam)) {
      const unit = result.type === 'runs' ? pluralRuns(result.margin)
        : `${result.margin} wicket${result.margin === 1 ? '' : 's'}`
      cards.push(`${teams.get(result.winnerTeam)} won by ${unit}.`)
    } else if (match.target && match.status !== 'completed') {
      cards.push(chase()[0])
    }
    return [cards.join(' '), [...cards].reverse().join(' ')]
  }

  async function read(operation) {
    const entry = innings.get(operation.innings ?? match.innings)
    if (!entry) return
    const { kind } = operation
    const heading = `Innings ${entry.innings}`
    let lines
    switch (kind) {
      case 'score': lines = score(entry); break
      case 'rate':
        if (entry.legalBalls) {
          const value = rate(entry.runs, entry.legalBalls)
          lines = [`The run rate is ${value} runs per over.`, `This innings is scoring at ${value} runs per over.`]
        }
        break
      case 'wickets':
        lines = [`Wickets lost in this innings: ${entry.wickets}.`, `This innings has ${entry.wickets} wickets down.`]
        break
      case 'target': lines = chase(); break
      case 'summary': lines = matchSummary(); break
      case 'on-field': {
        if (match.status !== 'live' || !match.striker || !match.nonStriker || !match.bowler) return
        const names = [match.striker.id, match.nonStriker.id, match.bowler.id].map((id) => people.get(id))
        if (names.some((name) => !name)) return
        lines = [`At the crease in innings ${match.innings}: ${names[0]} is on strike, ${names[1]} is at the non-striker's end, and ${names[2]} is bowling.`]
        break
      }
      case 'scorer': {
        const batters = playerFigures(entry, 'batting')
        if (!batters.length) break
        const runs = batters[0].batting.runs
        const leaders = batters.filter((row) => row.batting.runs === runs)
        const names = leaders.map(({ playerId }) => people.get(playerId)).join(', ')
        return {
          lines: [`${entry === match ? '' : heading + ' — '}Top scorer${leaders.length > 1 ? 's' : ''}: ${names}, ${pluralRuns(runs)}.`,
            `${heading}: ${names} led with ${pluralRuns(runs)}.`],
          playerIds: leaders.map(({ playerId }) => playerId),
        }
      }
      case 'batting': case 'bowling': case 'compare': return describePlayers(entry, operation)
      case 'boundaries': {
        const batters = playerFigures(entry, 'batting', operation.playerIds)
        if (operation.playerIds && !batters.length) return
        if (entry.runs && !batters.length) return
        const fours = sum(batters.map(({ batting }) => batting), 'fours')
        const sixes = sum(batters.map(({ batting }) => batting), 'sixes')
        const who = operation.playerIds?.map((id) => people.get(id)).join(' and ') ?? teams.get(entry.battingTeam)
        return {
          lines: [`${heading}: ${who} recorded ${fours} fours and ${sixes} sixes (${fours + sixes} boundaries off the bat).`],
          playerIds: operation.playerIds,
        }
      }
      case 'previous-cycle-over': {
        if (match.cycle < 2 || !Number.isSafeInteger(match.cycleStartSeq) || signal.aborted) return
        const balls = await readPage(match.cycleStartSeq, 100)
        if (balls?.at(-1)?.seq !== match.cycleStartSeq - 1 || balls.at(-1)?.cycle !== match.cycle - 1) return
        return overFact(balls, entry, 'last', true)
      }
      default: {
        const cycle = await readCycle()
        if (!cycle) return
        const balls = cycle.filter((ball) => ball.innings === entry.innings)
        if (!balls.length || balls.at(-1).scoreAfter.runs !== entry.runs ||
            balls.at(-1).scoreAfter.wickets !== entry.wickets ||
            balls.at(-1).scoreAfter.legalBalls !== entry.legalBalls) return
        if (kind === 'over') return overFact(balls, entry, operation.over)
        lines = deliveryFacts(balls, heading, match.maxOvers, operation, people)
      }
    }
    if (!lines) return
    const scoped = entry !== match && ['score', 'wickets', 'rate'].includes(kind)
    return { lines: scoped ? lines.map((line) => `${heading}: ${line}`) : lines }
  }
  return { read }
}

function deliveryFacts(balls, heading, maxOvers, operation, people) {
  switch (operation.kind) {
    case 'extras': {
      const totals = SUPPORTED_EXTRAS.map((type) => `${type}: ${sum(balls.filter(({ extraType }) => extraType === type), 'extras')}`)
      return [`${heading}: ${sum(balls, 'extras')} extra runs (${totals.join(', ')}).`]
    }
    case 'dots': {
      const legal = balls.filter((ball) => ball.isLegal)
      const dots = legal.filter((ball) => ball.totalRuns === 0).length
      return [`${heading}: ${dots} dot balls from ${legal.length} legal deliveries. A dot is a legal delivery with no runs, including a scoreless wicket ball.`]
    }
    case 'recent': {
      const recent = balls.slice(-operation.count).map((ball) => {
        const extra = ball.extraType ? `, ${ball.extraType}` : ''
        return `${ball.over}.${ball.deliveryInOver}: ${pluralRuns(ball.totalRuns)}${extra}${ball.isWicket ? ', wicket' : ''}`
      })
      return [`${heading}, last ${recent.length} recorded deliveries (over.delivery attempt): ${recent.join('; ')}.`]
    }
    case 'phase': {
      const first = Math.ceil(maxOvers / 3)
      const second = Math.ceil(maxOvers * 2 / 3)
      const phases = ['early', 'middle', 'late']
      const ranges = [[1, first], [first + 1, second], [second + 1, maxOvers]]
      const lines = ranges.flatMap(([start, end], index) => {
        if (start > end || !['all', phases[index]].includes(operation.phase)) return []
        const records = balls.filter((ball) => ball.over >= start && ball.over <= end)
        if (!records.length) return []
        const wicketCount = records.filter((ball) => ball.isWicket).length
        const label = start === end ? 'over ' + start : 'overs ' + start + '–' + end
        return [`${phases[index]} ${label}: ${pluralRuns(sum(records, 'totalRuns'))} for ${wicketCount} wicket${wicketCount === 1 ? '' : 's'} from ${records.filter((ball) => ball.isLegal).length} legal balls`]
      })
      if (lines.length) return [`${heading} by scheduled thirds, deliveries recorded so far: ${lines.join('; ')}.`]
      return
    }
    case 'partnership': {
      const stands = [{ runs: 0, balls: 0, batters: new Set() }]
      for (const ball of balls) {
        const stand = stands.at(-1)
        stand.runs += ball.totalRuns
        stand.balls += Number(ball.isLegal)
        stand.batters.add(ball.batter?.id)
        if (ball.isWicket) stands.push({ runs: 0, balls: 0, batters: new Set() })
      }
      if (operation.playerIds) {
        const index = stands.findIndex((stand) => operation.playerIds.every((id) => stand.batters.has(id)))
        if (index < 0) return
        const stand = stands[index]
        const names = operation.playerIds.map((id) => people.get(id)).join(' and ')
        return [heading + ', ' + names + ': ' + pluralRuns(stand.runs) + ' for wicket ' + (index + 1) +
          ' from ' + stand.balls + ' legal balls, including extras in the run total.']
      }
      const last = stands.length - 1
      if (operation.stand === 'highest') {
        const high = Math.max(...stands.map(({ runs }) => runs))
        const leaders = stands.flatMap(({ runs, balls: legal }, index) =>
          runs === high && (index !== last || legal || runs) ? [`wicket ${index + 1} (${legal} legal balls)`] : [])
        if (leaders.length) return [`${heading}, highest stand: ${pluralRuns(high)} for ${leaders.join(', ')}. Stand totals include extras.`]
        return
      }
      const index = balls.at(-1).isWicket ? last - 1 : last
      const stand = stands[index]
      return [`${heading}, ${index === last ? 'latest' : 'last completed'} stand (wicket ${index + 1}): ${pluralRuns(stand.runs)} from ${stand.balls} legal balls, including extras in the run total.`]
    }
  }
}
