import { useMatchView } from '../hooks/useMatchView.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getSyncPresentation } from '../utils/matchView.js'

/**
 * Compact sticky scoreboard for mobile, pinned under the global header.
 * Rendered directly inside <main> so it stays stuck while the page scrolls.
 */
export function MobileScoreBar() {
  const view = useMatchView()
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const isSyncing = useMatchStore((state) => state.isSyncing)
  if (!view) return null

  const presentation = getSyncPresentation(view.match, syncStatus, isSyncing)

  return (
    <div className="sticky top-16 z-30 -mx-4 mb-4 border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-[10px] font-bold text-primary">
            {view.battingTeam?.shortName ?? '—'}
          </span>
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
          <p className="text-[11px] font-semibold text-warning">
            {view.target === null
              ? view.match.status === 'completed' ? 'Match complete' : 'First innings'
              : `Need ${view.runsNeeded} off ${view.ballsRemaining}`}
          </p>
          <p className="text-[10px] text-muted">{presentation.label}</p>
        </div>
      </div>
    </div>
  )
}
