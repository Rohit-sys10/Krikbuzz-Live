import { Radio } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

function playerBattingStats(match, player) {
  return match.playerStats?.find((stats) => stats.playerId === player?.id)?.batting
}

function formatBowlingOvers(legalBalls = 0) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

function statusPresentation(status) {
  if (status === 'live') return { tone: 'primary', label: 'Live' }
  if (status === 'completed') return { tone: 'neutral', label: 'Completed' }
  return { tone: 'warning', label: 'Upcoming' }
}

export function LiveScoreboard({ match }) {
  const battingTeam = match.teams.find((team) => team.id === match.battingTeam)
  const bowlingTeam = match.teams.find((team) => team.id === match.bowlingTeam)
  const status = statusPresentation(match.status)
  const firstInnings = match.inningsHistory?.find((innings) => innings.innings === 1)

  return (
    <SectionCard
      id="live-scoreboard"
      title="Live scoreboard"
      icon={Radio}
      action={
        <StatusBadge tone={status.tone} dot>
          {status.label}
        </StatusBadge>
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0">
          <p className="eyebrow">
            {match.format} · Innings {match.innings}/2 · Cycle {match.cycle}
          </p>
          <h2 className="mt-1 font-display text-xl font-bold sm:text-2xl">
            {battingTeam?.name ?? match.battingTeam}
          </h2>
          <p className="mt-1 text-sm text-muted">
            Batting · {battingTeam?.shortName ?? match.battingTeam}
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-display text-5xl font-extrabold leading-none tabular-nums">
            {match.runs}/{match.wickets}
          </p>
          <p className="mt-2 text-sm text-muted">
            <span className="font-semibold text-foreground">{match.overs}</span> / {match.maxOvers} overs
            <span className="mx-2 text-line" aria-hidden="true">·</span>
            CRR <span className="font-semibold text-foreground">{Number(match.runRate).toFixed(2)}</span>
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface-2 p-3 sm:grid-cols-4">
        <div>
          <dt className="eyebrow">Target</dt>
          <dd className="mt-1 font-semibold tabular-nums">{match.target ?? '—'}</dd>
        </div>
        <div>
          <dt className="eyebrow">Batting</dt>
          <dd className="mt-1 truncate font-semibold">{battingTeam?.shortName ?? '—'}</dd>
        </div>
        <div>
          <dt className="eyebrow">Bowling</dt>
          <dd className="mt-1 truncate font-semibold">{bowlingTeam?.shortName ?? '—'}</dd>
        </div>
        <div>
          <dt className="eyebrow">Last delivery</dt>
          <dd className="mt-1 font-semibold tabular-nums">#{match.lastSeq}</dd>
        </div>
      </dl>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[match.striker, match.nonStriker].map((player, index) => {
          const stats = playerBattingStats(match, player)
          return (
            <div key={player?.id ?? index} className="surface-tile min-w-0 p-3">
              <p className="eyebrow">{index === 0 ? 'Striker' : 'Non-striker'}</p>
              <p className="mt-1 truncate font-semibold">{player?.name ?? '—'}</p>
              <p className="mt-1 text-sm tabular-nums text-muted">
                {stats ? `${stats.runs} runs · ${stats.balls} balls · ${stats.fours} fours · ${stats.sixes} sixes` : '0 runs · 0 balls'}
              </p>
            </div>
          )
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm">
        <span className="text-muted">
          Bowler: <span className="font-semibold text-foreground">{match.bowler?.name ?? '—'}</span>
        </span>
        {(() => {
          const bowling = match.playerStats?.find((stats) => stats.playerId === match.bowler?.id)?.bowling
          return (
            <span className="tabular-nums text-muted">
              {bowling
                ? `${formatBowlingOvers(bowling.legalBalls)} overs · ${bowling.runs} runs · ${bowling.wickets} wickets`
                : 'No figures yet'}
            </span>
          )
        })()}
      </div>

      {match.freeHit && (
        <p className="mt-3 text-sm font-semibold text-warning" role="status">
          Free hit
        </p>
      )}

      {firstInnings && (
        <p className="mt-4 border-t border-line pt-3 text-sm text-muted">
          First innings: {match.teams.find((team) => team.id === firstInnings.battingTeam)?.name ?? firstInnings.battingTeam}{' '}
          <span className="font-semibold text-foreground">{firstInnings.runs}/{firstInnings.wickets}</span>
          {' '}({firstInnings.overs} overs)
        </p>
      )}

      {match.result && (
        <p className="mt-4 rounded-lg border border-line bg-surface-2 p-3 text-sm font-semibold" role="status">
          Match result: {match.result.type === 'tie'
            ? 'Tie'
            : `${match.teams.find((team) => team.id === match.result.winnerTeam)?.name ?? match.result.winnerTeam} won`}
        </p>
      )}
    </SectionCard>
  )
}
