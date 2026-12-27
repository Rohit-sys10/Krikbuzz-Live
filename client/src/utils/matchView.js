function playerStatsFor(match, playerId) {
  return match.playerStats?.find((stats) => stats.playerId === playerId)
}

function formatBowlingOvers(legalBalls = 0) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

export function getBallOutcome(ball) {
  if (ball.isWicket) return 'W'
  if (ball.extraType === 'wide') return `Wd${ball.extras > 1 ? `+${ball.extras - 1}` : ''}`
  if (ball.extraType === 'no-ball') return `Nb+${ball.extras}`
  if (ball.totalRuns === 0) return '0'
  return String(ball.totalRuns)
}

export function formatBallNotation(ball) {
  if (
    !Number.isSafeInteger(ball?.over) ||
    ball.over < 1 ||
    !Number.isSafeInteger(ball?.deliveryInOver) ||
    ball.deliveryInOver < 1
  ) {
    return '—'
  }
  return `${ball.over}.${ball.deliveryInOver}`
}

export function getCurrentAndPreviousOverBalls(match, balls) {
  const currentOver = match.status === 'completed'
    ? Math.max(1, Math.ceil(match.legalBalls / 6))
    : Math.floor(match.legalBalls / 6) + 1
  return balls.filter(
    (ball) =>
      ball.cycle === match.cycle &&
      ball.innings === match.innings &&
      (ball.over === currentOver || ball.over === currentOver - 1),
  )
}

export function groupCommentaryBalls(balls) {
  const groups = new Map()
  for (const ball of balls) {
    const key = `${ball.cycle}:${ball.innings}:${ball.over}`
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        cycle: ball.cycle,
        innings: ball.innings,
        over: ball.over,
        deliveries: [],
      })
    }
    groups.get(key).deliveries.push(ball)
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      deliveries: group.deliveries.sort((left, right) => left.deliveryInOver - right.deliveryInOver),
    }))
    .sort((left, right) =>
      right.cycle - left.cycle ||
      right.innings - left.innings ||
      right.over - left.over,
    )
}

export function getBallDescription(ball) {
  if (ball.commentary) return ball.commentary
  if (ball.isWicket) return `Wicket, ${ball.dismissalType}.`
  if (ball.extraType) {
    const extraLabels = { wide: 'Wide', 'no-ball': 'No-ball', bye: 'Bye', 'leg-bye': 'Leg bye' }
    return `${extraLabels[ball.extraType] ?? ball.extraType}, ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} in total.`
  }
  if (ball.batRuns === 0) return 'Dot ball.'
  return `${ball.batRuns} run${ball.batRuns === 1 ? '' : 's'} off the bat.`
}

export function getSyncPresentation(match, syncStatus, isSyncing, paused) {
  if (syncStatus === 'error') return { tone: 'danger', label: 'Match unavailable' }
  if (syncStatus === 'offline') return { tone: 'neutral', label: 'Offline' }
  if (syncStatus === 'reconnecting') return { tone: 'warning', label: 'Reconnecting' }
  if (syncStatus === 'synchronizing') return { tone: 'warning', label: 'Catching up' }
  if (isSyncing) return { tone: 'neutral', label: match ? 'Updating' : 'Connecting' }
  return match ? getMatchPresentation(match, paused) : { tone: 'neutral', label: 'Connecting' }
}

export function getMatchPresentation(match, paused) {
  if (match.status === 'completed') return { tone: 'neutral', label: 'Completed' }
  if (paused) return { tone: 'warning', label: 'Paused' }
  if (match.status === 'live') {
    return paused === false
      ? { tone: 'primary', label: 'Live' }
      : { tone: 'neutral', label: 'Score available' }
  }
  return { tone: 'neutral', label: 'Upcoming' }
}

export function matchErrorCopy(error) {
  if (error.startsWith('A missing match sequence was detected') || error === 'The live sequence needs to be restored.') {
    return 'Some score updates were missed. Reconnecting…'
  }
  if (error === 'The live connection did not finish synchronizing.') {
    return 'Score updates are taking longer than expected.'
  }
  return error
}

export function getDeliveryTone(ball) {
  if (ball.isWicket) return 'border-danger/40 bg-danger/10 text-danger'
  if (ball.extraType) return 'border-warning/40 bg-warning/10 text-warning'
  if (ball.batRuns === 6) return 'border-six/40 bg-six/10 text-six'
  if (ball.batRuns === 4) return 'border-four/40 bg-four/10 text-four'
  if (ball.totalRuns === 1) return 'border-primary/30 bg-primary/10 text-primary'
  return ball.totalRuns === 0 ? 'border-line bg-surface text-muted' : 'border-line bg-surface text-foreground'
}

export function createMatchView(match, balls = []) {
  if (!match) return null

  const battingTeam = match.teams.find((team) => team.id === match.battingTeam)
  const bowlingTeam = match.teams.find((team) => team.id === match.bowlingTeam)
  const strikerStats = playerStatsFor(match, match.striker?.id)
  const nonStrikerStats = playerStatsFor(match, match.nonStriker?.id)
  const currentBatters = new Set([match.striker?.id, match.nonStriker?.id].filter(Boolean))

  const battingRows = (battingTeam?.players ?? [])
    .filter((player) => currentBatters.has(player.id) || playerStatsFor(match, player.id)?.batting)
    .map((player) => {
      const batting = playerStatsFor(match, player.id)?.batting ?? {
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
      }
      return {
        ...player,
        ...batting,
        strikeRate: batting.balls
          ? ((batting.runs * 100) / batting.balls).toFixed(1)
          : '—',
        onStrike: player.id === match.striker?.id,
        atCrease: currentBatters.has(player.id),
      }
    })
    .sort((left, right) => left.battingOrder - right.battingOrder)

  const bowlingRows = (bowlingTeam?.players ?? [])
    .filter((player) => player.id === match.bowler?.id || playerStatsFor(match, player.id)?.bowling)
    .map((player) => {
      const bowling = playerStatsFor(match, player.id)?.bowling ?? {
        legalBalls: 0,
        runs: 0,
        wickets: 0,
      }
      return {
        ...player,
        ...bowling,
        overs: formatBowlingOvers(bowling.legalBalls),
        economy: bowling.legalBalls
          ? ((bowling.runs * 6) / bowling.legalBalls).toFixed(2)
          : '—',
      }
    })
    .sort((left, right) => left.battingOrder - right.battingOrder)
  const currentBowler = bowlingRows.find((player) => player.id === match.bowler?.id) ?? null

  const overNumber = match.status === 'completed'
    ? Math.max(1, Math.ceil(match.legalBalls / 6))
    : Math.floor(match.legalBalls / 6) + 1
  const overDeliveries = balls
    .filter(
      (ball) =>
        ball.cycle === match.cycle &&
        ball.innings === match.innings &&
        ball.over === overNumber,
    )
    .sort((left, right) => left.deliveryInOver - right.deliveryInOver)
  const legalBallsInOver = match.status === 'completed' &&
    match.legalBalls > 0 &&
    match.legalBalls % 6 === 0
    ? 6
    : match.legalBalls % 6
  const target = match.target ?? null
  const ballsRemaining = target === null
    ? null
    : Math.max(0, match.maxOvers * 6 - match.legalBalls)
  const runsNeeded = target === null ? null : Math.max(0, target - match.runs)
  const requiredRunRate = ballsRemaining > 0
    ? (runsNeeded * 6) / ballsRemaining
    : null
  const previousInnings = match.inningsHistory?.find(
    (innings) => innings.innings === match.innings - 1,
  ) ?? null

  return {
    match,
    battingTeam,
    bowlingTeam,
    inningsLabel: `Innings ${match.innings} of 2`,
    formatLabel: `${match.maxOvers} overs per innings`,
    runRate: Number(match.runRate ?? 0).toFixed(2),
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate: requiredRunRate === null ? '—' : requiredRunRate.toFixed(2),
    chaseEquation: target === null
      ? ''
      : `Need ${runsNeeded} off ${ballsRemaining} balls`,
    batters: [
      { player: match.striker, stats: strikerStats?.batting, onStrike: true },
      { player: match.nonStriker, stats: nonStrikerStats?.batting, onStrike: false },
    ],
    currentBowler,
    battingRows,
    bowlingRows,
    currentOver: {
      number: overNumber,
      deliveries: overDeliveries,
      legalBallsRemaining: match.status === 'completed'
        ? 0
        : Math.max(0, 6 - legalBallsInOver),
    },
    previousInnings,
  }
}
