import { Radio } from 'lucide-react'
import { CurrentOver } from './CurrentOver.jsx'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { TeamBadge } from './TeamBadge.jsx'
import { useMatchView } from '../hooks/useMatchView.js'

function ChaseStat({ label, value, unit }) {
  return (
    <div className="bg-surface-2 px-3.5 py-3">
      <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">{label}</dt>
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

  const { match, battingTeam, bowlingTeam, batters } = view
  const statusTone = match.status === 'live' ? 'primary' : match.status === 'completed' ? 'neutral' : 'warning'
  const statusLabel = match.status === 'live' ? 'Live' : match.status === 'completed' ? 'Completed' : 'Upcoming'

  return (
    <SectionCard
      id="live-match"
      title="Live Match"
      icon={Radio}
      className={className}
      action={<StatusBadge tone={statusTone} dot>{statusLabel}</StatusBadge>}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          {battingTeam && <TeamBadge shortName={battingTeam.shortName} size="lg" />}
          <div>
            <p className="eyebrow">Batting · {view.inningsLabel} · Cycle {match.cycle}</p>
            <h3 className="font-display text-xl font-bold leading-tight sm:text-2xl">{battingTeam?.name ?? 'Match data unavailable'}</h3>
            <p className="mt-1 flex items-center gap-2 text-xs text-muted">
              {batters.map(({ player, stats, onStrike }, index) => player && (
                <span key={player.id}>
                  {index > 0 && <span className="mr-2 text-line">·</span>}
                  {player.name} <span className="font-semibold tabular-nums text-foreground">{stats?.runs ?? 0}*</span>
                  <span className="tabular-nums"> ({stats?.balls ?? 0})</span>
                  {onStrike && <span className="ml-0.5 text-primary" title="On strike">•</span>}
                </span>
              ))}
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right">
          <p className="font-display text-5xl font-extrabold leading-none tabular-nums sm:text-6xl">
            {match.runs}
            <span className="text-muted">/</span>
            {match.wickets}
          </p>
          <p className="mt-2 text-sm text-muted">
            <span className="font-semibold tabular-nums text-foreground">{match.overs}</span> overs
            <span className="mx-1.5 text-line">·</span>
            CRR <span className="font-semibold tabular-nums text-foreground">{view.runRate}</span>
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
        <ChaseStat label="Target" value={view.target ?? '—'} />
        <ChaseStat label="Runs needed" value={view.runsNeeded ?? '—'} />
        <ChaseStat label="Balls left" value={view.ballsRemaining ?? '—'} />
        <ChaseStat label="Required rate" value={view.requiredRunRate} />
      </dl>
      <p className="mt-2.5 text-xs font-medium text-warning">{view.chaseEquation}</p>

      {bowlingTeam && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm">
          <span className="flex min-w-0 items-center gap-2 text-muted">
            <TeamBadge shortName={bowlingTeam.shortName} size="sm" tone="warning" />
            <span className="truncate">{bowlingTeam.name}</span>
          </span>
          <span className="shrink-0 text-xs text-muted">Bowling</span>
        </div>
      )}

      {view.previousInnings && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm">
          <span className="truncate text-muted">
            Previous innings · {match.teams.find((team) => team.id === view.previousInnings.battingTeam)?.name ?? view.previousInnings.battingTeam}
          </span>
          <span className="shrink-0 font-semibold tabular-nums">
            {view.previousInnings.runs}/{view.previousInnings.wickets}{' '}
            <span className="font-normal text-muted">({view.previousInnings.overs} ov)</span>
          </span>
        </div>
      )}

      {match.result && (
        <p className="mt-3 rounded-lg border border-line bg-surface-2 p-3 text-sm font-semibold" role="status">
          {resultLabel(match)}
        </p>
      )}

      <CurrentOver className="mt-4" />
    </SectionCard>
  )
}
