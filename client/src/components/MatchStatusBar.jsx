import { useMatchView } from '../hooks/useMatchView.js'
import { useMatchStore } from '../stores/matchStore.js'
import { cn } from '../utils/format.js'
import { getMatchPresentation, getSyncPresentation, matchErrorCopy } from '../utils/matchView.js'
import { StatusBadge } from './StatusBadge.jsx'

export function MatchStatusBar({ className }) {
  const view = useMatchView()
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const isSyncing = useMatchStore((state) => state.isSyncing)
  const error = useMatchStore((state) => state.error)
  const lastSyncedAt = useMatchStore((state) => state.lastSyncedAt)
  const retrySync = useMatchStore((state) => state.retrySync)
  const paused = useMatchStore((state) => state.simulatorStatus?.paused)
  const status = view && getMatchPresentation(view.match, paused)
  const connection = (!view || syncStatus !== 'live' || isSyncing)
    ? getSyncPresentation(view?.match, syncStatus, isSyncing, paused)
    : null

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1.5',
        className,
      )}
      aria-label="Match status"
    >
      <div className="flex flex-wrap items-center gap-2">
        {status && <StatusBadge tone={status.tone} dot>{status.label}</StatusBadge>}
        <span className="text-xs font-medium text-muted">Simulated match{view && ` · ${view.formatLabel}`}</span>
        {connection && <span className="text-xs font-semibold text-warning" role="status">{connection.label}</span>}
      </div>

      {lastSyncedAt && (
        <span className={cn('text-xs text-muted', !connection && 'hidden sm:inline')}>
          Updated {new Date(lastSyncedAt).toLocaleTimeString()}
        </span>
      )}

      {error && (
        <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm sm:basis-full" role="alert">
          <p>
            {view ? 'Showing the last available score. ' : ''}
            {matchErrorCopy(error)}
          </p>
          <button type="button" className="btn btn-secondary h-9 px-3" onClick={retrySync}>
            Retry
          </button>
        </div>
      )}
    </div>
  )
}
