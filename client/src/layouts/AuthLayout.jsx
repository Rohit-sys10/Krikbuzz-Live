import { Logo } from '../components/Logo.jsx'
import { StatusBadge } from '../components/StatusBadge.jsx'
import { TeamBadge } from '../components/TeamBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'

function MatchPreviewCard() {
  const { battingTeam, bowlingTeam, score, chase, firstInnings } = demoMatch

  return (
    <div className="max-w-lg rounded-2xl border border-line bg-surface/85 p-4 shadow-2xl shadow-background/60 backdrop-blur-md sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Demo match preview</p>
        <StatusBadge tone="warning" dot>
          Static data
        </StatusBadge>
      </div>

      <div className="mt-4 flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <TeamBadge shortName={battingTeam.shortName} />
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold leading-tight">{battingTeam.name}</p>
            <p className="text-xs text-muted">{demoMatch.innings.label} · {score.overs} overs</p>
          </div>
        </div>
        <p className="shrink-0 font-display text-3xl font-extrabold leading-none tabular-nums">
          {score.runs}
          <span className="text-muted">/</span>
          {score.wickets}
        </p>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-xs">
        <span className="flex items-center gap-2 text-muted">
          <TeamBadge shortName={bowlingTeam.shortName} size="sm" tone="warning" />
          {bowlingTeam.name}
        </span>
        <span className="shrink-0 font-semibold tabular-nums">
          {firstInnings.runs}/{firstInnings.wickets}
          <span className="font-normal text-muted"> ({firstInnings.overs})</span>
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-warning">{chase.equation}</span>
        <span className="text-muted">
          RRR <span className="font-semibold tabular-nums text-foreground">{chase.requiredRunRate}</span>
        </span>
      </div>
    </div>
  )
}

export function AuthLayout({ children }) {
  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[1.05fr_1fr] xl:grid-cols-[1.15fr_1fr]">
      <aside className="relative hidden overflow-hidden lg:block" aria-label="Krikbuzz Live match day preview">
        <img
          src="/images/stadium-night.jpg"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-linear-to-b from-background/90 via-background/60 to-background"
          aria-hidden="true"
        />
        <div className="relative flex h-full min-h-svh flex-col justify-between gap-10 p-10 xl:p-14">
          <Logo size="lg" />
          <div className="max-w-xl">
            <p className="eyebrow text-primary">Match day, decoded</p>
            <p className="mt-3 text-balance font-display text-4xl font-extrabold leading-[1.05] xl:text-5xl">
              Every ball. Every over. <span className="text-primary">All live.</span>
            </p>
            <p className="mt-4 max-w-md text-pretty text-base leading-relaxed text-muted">
              Follow the demo match with ball-by-ball updates, AI commentary, over predictions and a
              leaderboard that moves with the game.
            </p>
          </div>
          <MatchPreviewCard />
        </div>
      </aside>

      <main className="flex min-h-svh flex-col px-5 py-8 sm:px-8 lg:justify-center lg:px-12 xl:px-20">
        <div className="mb-9 flex justify-center lg:hidden">
          <Logo size="lg" />
        </div>
        <div className="mx-auto w-full max-w-sm">{children}</div>
        <p className="mx-auto mt-9 w-full max-w-sm text-center text-xs leading-relaxed text-muted">
          Match previews on this screen use static demonstration data. Live updates arrive with the
          simulator module.
        </p>
      </main>
    </div>
  )
}
