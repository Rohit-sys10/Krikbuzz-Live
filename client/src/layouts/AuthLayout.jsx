import { Logo } from '../components/Logo.jsx'
import { StatusBadge } from '../components/StatusBadge.jsx'
import { TeamBadge } from '../components/TeamBadge.jsx'
import { useMatchView } from '../hooks/useMatchView.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getSyncPresentation, matchErrorCopy } from '../utils/matchView.js'

function MatchSnapshotCard() {
  const view = useMatchView()
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const isSyncing = useMatchStore((state) => state.isSyncing)
  const error = useMatchStore((state) => state.error)
  const retrySync = useMatchStore((state) => state.retrySync)
  const paused = useMatchStore((state) => state.simulatorStatus?.paused)
  const presentation = getSyncPresentation(view?.match, syncStatus, isSyncing, paused)

  return (
    <div className="max-w-lg rounded-xl border border-white/15 bg-surface/85 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Featured Match</h2>
          <p className="text-xs text-muted">Simulated cricket</p>
        </div>
        <StatusBadge tone={presentation.tone} dot>{presentation.label}</StatusBadge>
      </div>

      {view ? (
        <>
          <div className="mt-4 flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <TeamBadge team={view.battingTeam} showCode />
              <div className="min-w-0">
                <p className="truncate font-display text-base font-bold leading-tight">{view.battingTeam?.name ?? '—'}</p>
                <p className="text-xs text-muted">{view.inningsLabel} · {view.formatLabel}</p>
              </div>
            </div>
            <p className="shrink-0 font-display text-4xl font-extrabold leading-none tabular-nums">
              {view.match.runs}<span className="text-muted">/</span>{view.match.wickets}
            </p>
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/15 pt-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-muted">
              <TeamBadge team={view.bowlingTeam} compact showCode />
              <span className="truncate">{view.bowlingTeam?.name ?? '—'}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {view.match.overs} overs
            </span>
          </div>
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-line p-4 text-sm text-muted" role={error ? 'alert' : 'status'}>
          <p>
            {error
              ? `Match preview unavailable. ${matchErrorCopy(error)}`
              : 'Loading match preview…'}
          </p>
          {error && (
            <button type="button" className="btn btn-secondary mt-3 h-9 px-3" onClick={retrySync}>
              Retry
            </button>
          )}
        </div>
      )}

      {view?.target !== null && view?.target !== undefined && (
        <p className="mt-3 text-xs font-semibold text-warning">
          Need {view.runsNeeded} off {view.ballsRemaining} · RRR {view.requiredRunRate}
        </p>
      )}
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
          className="absolute inset-0 h-full w-full object-cover object-[55%_center]"
        />
        <div
          className="absolute inset-0 bg-linear-to-br from-background/95 via-background/40 to-background/90"
          aria-hidden="true"
        />
        <div className="relative flex h-full min-h-svh flex-col justify-between gap-10 p-10 xl:p-14">
          <Logo size="lg" />
          <div className="max-w-xl">
            <p className="mt-3 text-balance font-display text-4xl font-extrabold leading-[1.05] xl:text-5xl">
              Every ball. Every over. <span className="block text-primary">All live.</span>
            </p>
            <p className="mt-4 max-w-md text-pretty text-base leading-relaxed text-foreground">
              Real-time scores, ball-by-ball action and fan predictions.
            </p>
          </div>
          <MatchSnapshotCard />
        </div>
      </aside>

      <main className="flex min-h-svh flex-col px-4 py-6 sm:px-8 lg:justify-center lg:px-12 xl:px-20">
        <div className="mx-auto mb-7 flex w-full max-w-sm lg:hidden">
          <Logo size="lg" />
        </div>
        <div className="mx-auto w-full max-w-sm">{children}</div>
      </main>
    </div>
  )
}
