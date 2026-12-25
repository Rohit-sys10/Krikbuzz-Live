import { env } from '../config/env.js'
import { getBallStorageReport } from '../services/ballArchive.service.js'
import { getMatchById, listBallsAfter, listBallsBefore, listMatches } from '../services/match.service.js'
import { simulator } from '../services/simulator.service.js'
import { calculateRunRate, formatOvers } from '../utils/cricket.utils.js'
import { HttpError } from '../utils/HttpError.js'
import { broadcastMatchEvent } from '../services/websocket.service.js'
import { publicCommentary } from '../services/commentaryFacts.js'

function publicPlayerStats(stats = []) {
  return stats.map(({ playerId, batting, bowling }) => ({
    playerId,
    batting: {
      runs: batting.runs,
      balls: batting.balls,
      fours: batting.fours,
      sixes: batting.sixes,
    },
    bowling: {
      legalBalls: bowling.legalBalls,
      runs: bowling.runs,
      wickets: bowling.wickets,
    },
  }))
}

function publicMatch(match) {
  return {
    matchId: match.matchId,
    cycle: match.cycle,
    teams: match.teams.map(({ id, name, shortName, players }) => ({
      id,
      name,
      shortName,
      players: players.map(({ id: playerId, name: playerName, battingOrder }) => ({
        id: playerId,
        name: playerName,
        battingOrder,
      })),
    })),
    format: match.format,
    status: match.status,
    innings: match.innings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: match.runs,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    overs: formatOvers(match.legalBalls),
    runRate: calculateRunRate(match.runs, match.legalBalls),
    lastSeq: match.lastSeq,
    maxOvers: match.maxOvers,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    freeHit: match.freeHit,
    target: match.target,
    playerStats: publicPlayerStats(match.playerStats),
    inningsHistory: match.inningsHistory.map(
      ({ innings, battingTeam, bowlingTeam, runs, wickets, legalBalls, target }) => ({
        innings,
        battingTeam,
        bowlingTeam,
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        target,
      }),
    ),
    result: match.result,
  }
}

function publicBall(ball) {
  return {
    matchId: ball.matchId,
    seq: ball.seq,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.over,
    deliveryInOver: ball.deliveryInOver,
    batRuns: ball.batRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    dismissalType: ball.dismissalType,
    isLegal: ball.isLegal,
    batter: ball.batter,
    bowler: ball.bowler,
    scoreAfter: ball.scoreAfter,
    ...publicCommentary(ball),
  }
}

export function assertManualSimulatorControlsAllowed(configuration = env) {
  if (!configuration.simulatorControlRequestsEnabled) {
    throw new HttpError(
      403,
      'SIMULATOR_CONTROLS_DISABLED',
      'Manual simulator controls are disabled by server configuration.',
    )
  }
}

export async function getMatches(_req, res) {
  const matches = await listMatches()
  res.json({ matches: matches.map(publicMatch) })
}

export async function getMatchBalls(req, res) {
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }

  const balls = await listBallsAfter(match.matchId, req.validatedQuery.since)
  res.json({ balls: balls.map(publicBall) })
}

export async function getMatchBallHistory(req, res) {
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }
  const result = await listBallsBefore(
    match.matchId,
    req.validatedQuery.before,
    req.validatedQuery.limit,
  )
  res.json({ balls: result.balls.map(publicBall), hasMore: result.hasMore })
}

export async function registerMatchViewer(req, res) {
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }
  try {
    res.json({ simulator: simulator.registerViewer(req.body.viewerId) })
  } catch (error) {
    if (error?.code === 'VIEWER_LIMIT_REACHED') {
      throw new HttpError(503, 'VIEWER_LIMIT_REACHED', 'The match viewer limit has been reached.')
    }
    throw error
  }
}

export async function getSimulatorStatus(req, res) {
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }
  res.json({ simulator: simulator.status() })
}

export async function pauseSimulator(req, res) {
  assertManualSimulatorControlsAllowed()
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }
  const status = await simulator.pause('manual')
  broadcastMatchEvent(match.matchId, {
    type: 'simulator',
    matchId: match.matchId,
    simulator: status,
  })
  res.json({ simulator: status })
}

export async function resumeSimulator(req, res) {
  assertManualSimulatorControlsAllowed()
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }
  const status = simulator.resume()
  broadcastMatchEvent(match.matchId, {
    type: 'simulator',
    matchId: match.matchId,
    simulator: status,
  })
  res.json({ simulator: status })
}

export async function getStorageReport(req, res) {
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }
  res.json({ storage: await getBallStorageReport() })
}

export async function simulateMatch(req, res) {
  assertManualSimulatorControlsAllowed()
  const match = await getMatchById(req.params.id)
  if (!match) {
    throw new HttpError(404, 'MATCH_NOT_FOUND', 'The requested match was not found.')
  }

  const result = await simulator.simulateOnce(match.matchId)
  res.json({
    event: publicBall(result.event),
    scoreboard: publicMatch(result.state),
    transition: result.transition,
  })
}
