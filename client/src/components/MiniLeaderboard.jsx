import { useEffect, useRef, useState } from 'react'
import { AlertCircle, RefreshCw, Trophy } from 'lucide-react'
import { fetchMatchLeaderboard } from '../services/matchApi.js'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getApiErrorMessage, getInitials } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { TeamBadge } from './TeamBadge.jsx'

export function MiniLeaderboard({ className }) {
  const matchId = useMatchStore((state) => state.activeMatchId)
  const teams = useMatchStore((state) => state.currentMatch?.teams)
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
      : ''
  const badgeTone = loadStatus === 'error' ? 'warning' : 'primary'

  return (
    <SectionCard
      id="leaderboard"
      title="Leaderboard"
      icon={Trophy}
      bodyClassName="sm:py-3.5"
      className={className}
      action={badgeLabel && <StatusBadge tone={badgeTone}>{badgeLabel}</StatusBadge>}
    >
      {teams?.length === 2 && (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted">
          <TeamBadge team={teams[0]} compact showCode decorative={false} />
          <span>vs</span>
          <TeamBadge team={teams[1]} compact showCode decorative={false} />
        </div>
      )}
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
          Rankings appear after the first scored prediction.
        </p>
      )}

      {rows.length > 0 && (
        <ol
          className="max-h-72 divide-y divide-line overflow-y-auto pr-1 lg:max-h-40"
          tabIndex={0}
          aria-label="Match leaderboard rankings"
        >
          {rows.map((entry) => {
            const isCurrentUser = entry.user?.id === userId
            return (
              <li
                key={entry.user.id}
                aria-current={isCurrentUser ? 'true' : undefined}
                className={`grid min-w-0 grid-cols-[1.5rem_1.75rem_minmax(0,1fr)_auto] items-center gap-2 px-1.5 py-2 ${
                  isCurrentUser
                    ? 'bg-primary/10'
                    : ''
                }`}
              >
                <span
                  className="text-center font-display text-sm font-extrabold tabular-nums text-muted"
                  style={{ color: ['#efc875', '#c4d6e4', '#dfa383'][entry.rank - 1] }}
                >
                  {entry.rank}
                </span>
                <span className="grid size-7 place-items-center rounded-full bg-surface-2 text-[10px] font-bold text-muted" aria-hidden="true">
                  {getInitials(entry.user.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold" title={entry.user.name}>
                    {entry.user.name}
                    {isCurrentUser && <span className="ml-1 text-xs font-medium text-primary">(You)</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {entry.correctPredictionCount}/{entry.predictionCount} correct
                  </p>
                </div>
                <p className="whitespace-nowrap text-right font-display text-base font-extrabold tabular-nums text-foreground">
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
