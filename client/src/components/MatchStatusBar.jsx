import { useMatchView } from '../hooks/useMatchView.js'
import { useMatchStore } from '../stores/matchStore.js'
import { cn } from '../utils/format.js'
import { getSyncPresentation } from '../utils/matchView.js'
import { StatusBadge } from './StatusBadge.jsx'

export function MatchStatusBar({ className }) {
  const view = useMatchView()
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const isSyncing = useMatchStore((state) => state.isSyncing)
  const error = useMatchStore((state) => state.error)
  const lastSyncedAt = useMatchStore((state) => state.lastSyncedAt)
  const retrySync = useMatchStore((state) => state.retrySync)
  const presentation = getSyncPresentation(view?.match, syncStatus, isSyncing)

  return (
    <div
      className={cn(
        'card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4 sm:px-5',
        className,
      )}
      aria-label="Match status"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={presentation.tone} dot>{presentation.label}</StatusBadge>
        <StatusBadge tone="neutral">
          {view ? view.formatLabel : 'Demo match'}
        </StatusBadge>
        {view && (
          <>
            <StatusBadge tone="neutral">{view.inningsLabel}</StatusBadge>
            <StatusBadge tone="neutral">Cycle {view.match.cycle}</StatusBadge>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
        {view ? (
          <>
            <span className="font-display font-bold">{view.battingTeam?.name ?? '—'}</span>
            <span className="text-xs text-muted">vs</span>
            <span className="font-display font-bold">{view.bowlingTeam?.name ?? '—'}</span>
          </>
        ) : (
          <span className="text-xs text-muted">Loading the authoritative match snapshot…</span>
        )}
        {lastSyncedAt && (
          <>
            <span className="hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
            <span className="text-xs text-muted">
              Last synced {new Date(lastSyncedAt).toLocaleTimeString()}
            </span>
          </>
        )}
      </div>

      {error && (
        <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm sm:basis-full" role="alert">
          <p>
            {view ? 'Showing the last synchronized score; it may be stale. ' : ''}
            {error}
          </p>
          <button type="button" className="btn btn-secondary h-9 px-3" onClick={retrySync}>
            Retry
          </button>
        </div>
      )}
    </div>
  )
}
