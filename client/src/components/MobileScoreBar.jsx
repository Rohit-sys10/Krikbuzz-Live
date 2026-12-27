import { useMatchView } from '../hooks/useMatchView.js'
import { TeamBadge } from './TeamBadge.jsx'

/**
 * Compact sticky scoreboard for mobile, pinned under the global header.
 * Rendered directly inside <main> so it stays stuck while the page scrolls.
 */
export function MobileScoreBar() {
  const view = useMatchView()
  if (!view) return null

  return (
    <div className="sticky top-[110px] z-30 -mx-4 mb-4 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TeamBadge team={view.battingTeam} compact />
          <div className="min-w-0 leading-tight">
            <p className="font-display text-lg font-extrabold leading-none tabular-nums">
              {view.match.runs}
              <span className="text-muted">/</span>
              {view.match.wickets}{' '}
              <span className="text-xs font-semibold text-muted">({view.match.overs} ov)</span>
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted">
              {view.battingTeam?.name ?? 'Match'} · {view.inningsLabel}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right leading-tight">
          <p className={view.target === null ? 'text-xs font-semibold text-muted' : 'text-xs font-semibold text-warning'}>
            {view.target === null
              ? `Run rate ${view.runRate}`
              : `Need ${view.runsNeeded} off ${view.ballsRemaining}`}
          </p>
        </div>
      </div>
    </div>
  )
}
