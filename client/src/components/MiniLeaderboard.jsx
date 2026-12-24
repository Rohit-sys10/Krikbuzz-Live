import { useEffect, useRef, useState } from 'react'
import { AlertCircle, RefreshCw, Trophy } from 'lucide-react'
import { fetchMatchLeaderboard } from '../services/matchApi.js'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getApiErrorMessage } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

export function MiniLeaderboard({ className }) {
  const matchId = useMatchStore((state) => state.activeMatchId)
  const refreshRevision = useMatchStore((state) => state.leaderboardRefreshRevision)
  const userId = useAuthStore((state) => state.user?.id)
  const [leaderboard, setLeaderboard] = useState([])
  const [leaderboardMatchId, setLeaderboardMatchId] = useState(null)
  const [loadStatus, setLoadStatus] = useState('loading')
  const [loadError, setLoadError] = useState('')
  const requestGeneration = useRef(0)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const generation = ++requestGeneration.current
    const requestRevision = refreshRevision
    setLoadStatus('loading')
    setLoadError('')

    void fetchMatchLeaderboard(matchId, { signal: controller.signal })
      .then((result) => {
        if (
          !active ||
          generation !== requestGeneration.current ||
          useMatchStore.getState().leaderboardRefreshRevision !== requestRevision ||
          useMatchStore.getState().activeMatchId !== matchId
        ) {
          return
        }
        setLeaderboard(result)
        setLeaderboardMatchId(matchId)
        setLoadStatus('ready')
      })
      .catch((error) => {
        if (
          !active ||
          generation !== requestGeneration.current ||
          error?.code === 'ERR_CANCELED' ||
          useMatchStore.getState().leaderboardRefreshRevision !== requestRevision ||
          useMatchStore.getState().activeMatchId !== matchId
        ) {
          return
        }
        setLoadError(getApiErrorMessage(error, 'Could not load the leaderboard.'))
        setLoadStatus('error')
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [matchId, refreshRevision])

  const rows = leaderboardMatchId === matchId ? leaderboard : []
  const badgeLabel = loadStatus === 'loading'
    ? 'Updating'
    : loadStatus === 'error'
      ? 'Unavailable'
      : 'Live'
  const badgeTone = loadStatus === 'error' ? 'warning' : 'primary'

  return (
    <SectionCard
      id="leaderboard"
      title="Leaderboard"
      icon={Trophy}
      className={className}
      action={<StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>}
    >
      {loadStatus === 'loading' && rows.length === 0 && (
        <p className="text-sm text-muted" role="status">Loading leaderboard…</p>
      )}

      {loadStatus === 'error' && (
        <div className="mb-3 space-y-2" role="alert">
          <p className="flex items-start gap-2 text-sm leading-relaxed text-danger">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </p>
          <button
            type="button"
            className="btn btn-secondary min-h-10"
            onClick={() => useMatchStore.getState().refreshLeaderboardData(matchId)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {loadStatus === 'ready' && rows.length === 0 && (
        <p className="rounded-lg border border-dashed border-line p-4 text-sm leading-relaxed text-muted" role="status">
          No settled predictions yet. Rankings will appear after the first over is scored.
        </p>
      )}

      {rows.length > 0 && (
        <ol
          className="max-h-64 space-y-2 overflow-y-auto pr-1"
          tabIndex={0}
          aria-label="Match leaderboard rankings"
        >
          {rows.map((entry) => {
            const isCurrentUser = entry.user?.id === userId
            return (
              <li
                key={entry.user.id}
                aria-current={isCurrentUser ? 'true' : undefined}
                className={`grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border px-3 py-2 ${
                  isCurrentUser
                    ? 'border-primary/40 bg-primary/10'
                    : 'border-line bg-surface-2'
                }`}
              >
                <span className="font-display text-sm font-bold text-muted">{entry.rank}</span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold" title={entry.user.name}>
                    {entry.user.name}
                    {isCurrentUser && <span className="sr-only">, your ranking</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {entry.correctPredictionCount} correct of {entry.predictionCount}
                  </p>
                </div>
                <p className="whitespace-nowrap text-right text-sm font-bold text-primary">
                  {entry.totalPoints}
                  <span className="ml-1 text-[10px] font-medium text-muted">pts</span>
                </p>
              </li>
            )
          })}
        </ol>
      )}
    </SectionCard>
  )
}
