import { CurrentOver } from './CurrentOver.jsx'
import { SectionCard } from './SectionCard.jsx'
import { TeamBadge } from './TeamBadge.jsx'
import { useMatchView } from '../hooks/useMatchView.js'
import { cn } from '../utils/format.js'

function ChaseStat({ label, value, unit }) {
  return (
    <div className="min-w-0 px-2 py-2 sm:px-3">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1 font-display text-xl font-extrabold leading-none tabular-nums">
        {value}
        {unit && <span className="ml-1 text-xs font-semibold text-muted">{unit}</span>}
      </dd>
    </div>
  )
}

function resultLabel(match) {
  if (!match.result) return ''
  if (match.result.type === 'tie') return 'Match tied'
  if (match.result.type === 'draw') return 'Match drawn'
  if (match.result.type === 'no-result') return 'Match ended without a result'

  const winner = match.teams.find((team) => team.id === match.result.winnerTeam)
  const marginType = match.result.type === 'runs' ? 'runs' : 'wickets'
  return winner
    ? `${winner.name} won by ${match.result.margin} ${marginType}`
    : 'Match completed'
}

export function Scoreboard({ className }) {
  const view = useMatchView()
  if (!view) return null

  const { match, battingTeam, bowlingTeam, batters, previousInnings } = view
  const previousTeam = previousInnings && match.teams.find((team) => team.id === previousInnings.battingTeam)

  return (
    <SectionCard
      id="live-match"
      title="Match overview"
      className={cn("[&>.card]:border-primary/25", className)}
      bodyClassName="lg:flex lg:flex-col"
      action={<span className="text-xs text-muted">{view.inningsLabel}</span>}
    >
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border-l-2 border-primary bg-primary/5 px-3 py-3 sm:gap-5 sm:px-4 lg:grow lg:py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
          <TeamBadge team={battingTeam} showCode />
          <div className="min-w-0">
            <p className="eyebrow">Batting</p>
            <h3 className="font-display text-lg font-bold leading-tight sm:text-2xl">{battingTeam?.name ?? 'Match data unavailable'}</h3>
          </div>
        </div>

        <div className="text-right">
          <p className="font-display text-[2.5rem] font-extrabold leading-none tracking-tight tabular-nums sm:text-6xl">
            {match.runs}
            <span className="text-muted">/</span>
            {match.wickets}
          </p>
          <p className="mt-2 text-sm text-muted">
            <span className="font-semibold tabular-nums text-foreground">{match.overs}</span> overs
            <br className="sm:hidden" />
            <span className="mx-1.5 hidden sm:inline" aria-hidden="true">·</span>
            Run rate <span className="font-semibold tabular-nums text-foreground">{view.runRate}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 divide-x divide-line border-y border-line">
        {batters.map(({ player, stats, onStrike }) => player && (
          <div key={player.id} className="min-w-0 px-2 py-2.5 sm:px-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <p className={cn('text-sm font-semibold', onStrike && 'text-primary')}>{player.name}</p>
              <p className="whitespace-nowrap text-xs font-semibold tabular-nums text-foreground">
                {stats?.runs ?? 0}* <span className="text-muted">({stats?.balls ?? 0})</span>
              </p>
            </div>
            {onStrike && <p className="text-xs text-primary">On strike</p>}
          </div>
        ))}
      </div>

      {view.target !== null && (
        <>
          <dl className="mt-2 grid grid-cols-2 gap-y-1 border-b border-line sm:grid-cols-4 sm:divide-x sm:divide-line">
            <ChaseStat label="Target" value={view.target} />
            <ChaseStat label="Runs needed" value={view.runsNeeded} />
            <ChaseStat label="Balls left" value={view.ballsRemaining} />
            <ChaseStat label="Required rate" value={view.requiredRunRate} />
          </dl>
          <p className="mt-1.5 px-2 text-xs font-medium text-warning">{view.chaseEquation}</p>
        </>
      )}

      {bowlingTeam && (
        <div className="flex items-center justify-between gap-3 px-2 pt-2.5 text-sm sm:px-3">
          <span className="flex min-w-0 items-center gap-2 text-muted">
            <TeamBadge team={bowlingTeam} compact showCode />
            <span className="truncate">{bowlingTeam.name}</span>
          </span>
          <span className="shrink-0 text-xs text-muted">Bowling</span>
        </div>
      )}

      {previousInnings && (
        <div className="mt-2 flex items-center justify-between gap-3 border-t border-line px-2 pt-2 text-sm sm:px-3">
          <span className="flex min-w-0 items-center gap-2 text-muted">
            <TeamBadge team={previousTeam} compact showCode />
            <span className="truncate">Previous innings · {previousTeam?.name ?? previousInnings.battingTeam}</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums">
            {previousInnings.runs}/{previousInnings.wickets}{' '}
            <span className="font-normal text-muted">({previousInnings.overs} ov)</span>
          </span>
        </div>
      )}

      {match.result && (
        <p className="mt-2 border-t border-line px-2 pt-2 text-sm font-semibold sm:px-3" role="status">
          {resultLabel(match)}
        </p>
      )}

      <CurrentOver className="mt-2.5 lg:flex lg:grow lg:flex-col lg:justify-center" />
    </SectionCard>
  )
}
