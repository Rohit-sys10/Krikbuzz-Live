import { demoMatch } from '../data/demoMatch.js'

/**
 * Compact sticky scoreboard for mobile, pinned under the global header.
 * Rendered directly inside <main> so it stays stuck while the page scrolls.
 */
export function MobileScoreBar() {
  const { battingTeam, innings, score, chase } = demoMatch

  return (
    <div className="sticky top-16 z-30 -mx-4 mb-4 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-[10px] font-bold text-primary">
            {battingTeam.shortName}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="font-display text-lg font-extrabold leading-none tabular-nums">
              {score.runs}
              <span className="text-muted">/</span>
              {score.wickets}{' '}
              <span className="text-xs font-semibold text-muted">({score.overs} ov)</span>
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted">
              {battingTeam.name} · {innings.label}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right leading-tight">
          <p className="text-[11px] font-semibold text-warning">
            Need {chase.runsNeeded} off {chase.ballsRemaining}
          </p>
          <p className="text-[10px] text-muted">Static preview</p>
        </div>
      </div>
    </div>
  )
}
