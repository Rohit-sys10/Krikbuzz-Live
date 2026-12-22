import { Radio } from 'lucide-react'
import { CurrentOver } from './CurrentOver.jsx'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { TeamBadge } from './TeamBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'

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

export function Scoreboard({ className }) {
  const {
    battingTeam,
    bowlingTeam,
    innings,
    score,
    target,
    chase,
    firstInnings,
    batters,
  } = demoMatch

  return (
    <SectionCard
      id="live-match"
      title="Live Match"
      icon={Radio}
      className={className}
      action={<StatusBadge tone="primary" dot>Live preview</StatusBadge>}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <TeamBadge shortName={battingTeam.shortName} size="lg" />
          <div>
            <p className="eyebrow">Batting · {innings.label}</p>
            <h3 className="font-display text-xl font-bold leading-tight sm:text-2xl">{battingTeam.name}</h3>
            <p className="mt-1 flex items-center gap-2 text-xs text-muted">
              {batters.map((batter, index) => (
                <span key={batter.id}>
                  {index > 0 && <span className="mr-2 text-line">·</span>}
                  {batter.name} <span className="font-semibold tabular-nums text-foreground">{batter.runs}*</span>
                  <span className="tabular-nums"> ({batter.balls})</span>
                  {batter.onStrike && <span className="ml-0.5 text-primary" title="On strike">•</span>}
                </span>
              ))}
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right">
          <p className="font-display text-5xl font-extrabold leading-none tabular-nums sm:text-6xl">
            {score.runs}
            <span className="text-muted">/</span>
            {score.wickets}
          </p>
          <p className="mt-2 text-sm text-muted">
            <span className="font-semibold tabular-nums text-foreground">{score.overs}</span> overs
            <span className="mx-1.5 text-line">·</span>
            CRR <span className="font-semibold tabular-nums text-foreground">{score.runRate}</span>
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
        <ChaseStat label="Target" value={target} />
        <ChaseStat label="Runs needed" value={chase.runsNeeded} />
        <ChaseStat label="Balls left" value={chase.ballsRemaining} />
        <ChaseStat label="Required rate" value={chase.requiredRunRate} />
      </dl>
      <p className="mt-2.5 text-xs font-medium text-warning">{chase.equation}</p>

      <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm">
        <span className="flex min-w-0 items-center gap-2 text-muted">
          <TeamBadge shortName={bowlingTeam.shortName} size="sm" tone="warning" />
          <span className="truncate">{bowlingTeam.name}</span>
        </span>
        <span className="shrink-0 font-semibold tabular-nums">
          {firstInnings.runs}/{firstInnings.wickets}{' '}
          <span className="font-normal text-muted">({firstInnings.overs} ov)</span>
        </span>
      </div>

      <CurrentOver className="mt-4" />
    </SectionCard>
  )
}
