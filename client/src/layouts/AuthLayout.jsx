import { Activity, MessageCircle, MessagesSquare, Target } from 'lucide-react'
import { Logo } from '../components/Logo.jsx'
import { StatusBadge } from '../components/StatusBadge.jsx'
import { TeamBadge } from '../components/TeamBadge.jsx'
import { useMatchView } from '../hooks/useMatchView.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getSyncPresentation, matchErrorCopy } from '../utils/matchView.js'

const FEATURES = [
  { title: 'Live Match', description: 'Follow every ball as it happens.', icon: Activity },
  { title: 'Predictions', description: 'Predict the next over and earn points.', icon: Target },
  { title: 'Ask the Match', description: 'Get AI-powered answers grounded in match data.', icon: MessageCircle },
  { title: 'Fan Chat', description: 'Join the conversation with other fans.', icon: MessagesSquare },
]

function MatchSnapshotCard() {
  const view = useMatchView()
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const isSyncing = useMatchStore((state) => state.isSyncing)
  const error = useMatchStore((state) => state.error)
  const retrySync = useMatchStore((state) => state.retrySync)
  const paused = useMatchStore((state) => state.simulatorStatus?.paused)
  const presentation = getSyncPresentation(view?.match, syncStatus, isSyncing, paused)

  return (
    <section aria-labelledby="auth-preview-heading" className="rounded-xl border border-white/15 bg-surface/95 p-4 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="auth-preview-heading" className="text-base font-bold">Featured Match</h2>
          <p className="text-xs text-muted">Simulated cricket</p>
        </div>
        <StatusBadge tone={presentation.tone} dot>{presentation.label}</StatusBadge>
      </div>

      {view ? (
        <>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <TeamBadge team={view.battingTeam} showCode />
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted">Batting</p>
                <p className="font-display text-sm font-bold leading-tight sm:text-base">{view.battingTeam?.name ?? '—'}</p>
                <p className="text-xs text-muted">{view.inningsLabel} · {view.formatLabel}</p>
              </div>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className="font-display text-4xl font-extrabold leading-none">
                {view.match.runs}<span className="text-muted">/</span>{view.match.wickets}
              </p>
              <p className="mt-1 text-xs font-semibold text-muted">{view.match.overs} overs</p>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/15 pt-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-muted">
              <TeamBadge team={view.bowlingTeam} compact showCode />
              <span className="truncate">{view.bowlingTeam?.name ?? '—'}</span>
            </span>
            <span className="shrink-0 text-muted">Bowling</span>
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
    </section>
  )
}

export function AuthLayout({ children, mode }) {
  const showFanIntro = mode !== 'admin-login'

  return (
    <div className="relative isolate grid min-h-svh grid-cols-1 content-start lg:grid-cols-[54%_46%] lg:grid-rows-[auto_auto] lg:content-center lg:py-7 xl:grid-cols-[56%_44%]">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 overflow-hidden lg:inset-x-auto lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[54%] xl:w-[56%]" aria-hidden="true">
        <img
          src="/images/stadium-night.jpg"
          alt=""
          width="756"
          height="1344"
          className="h-full w-full object-cover object-[52%_62%] [object-view-box:inset(15%_0_43%)]"
        />
        <div className="absolute inset-0 bg-[linear-gradient(105deg,#0b1118ed_0%,#0b1118b8_55%,#0b11184d_100%),linear-gradient(to_bottom,transparent_42%,#0b1118_100%)]" />
      </div>

      <header className={`mx-auto w-full min-w-0 max-w-xl px-4 pt-3 pb-2.5 sm:px-8 lg:col-start-1 lg:row-start-1 lg:max-w-[44rem] lg:px-10 lg:pt-0 lg:pb-5 xl:px-12 ${showFanIntro ? '' : 'lg:self-end'}`}>
        <Logo size="lg" markSize={50} className="align-top" />
        {showFanIntro && (
          <div className="mt-3 max-w-none lg:mt-6">
            <p className="font-display text-[clamp(1.625rem,4.8vw,2.25rem)] font-extrabold leading-[1.1] tracking-tight text-foreground lg:text-[clamp(2rem,3.15vw,2.875rem)]">
              Don&apos;t just watch the match. <span className="block text-primary">Be part of it.</span>
            </p>
            <p className="mt-2 max-w-md text-pretty text-sm text-foreground/90 lg:mt-3 lg:text-base">
              Follow every ball, make your predictions and get closer to the game.
            </p>
          </div>
        )}
      </header>

      <main className="flex min-w-0 items-center justify-center px-4 pb-5 sm:px-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:px-8 lg:py-0 xl:px-12">
        <div className="w-full max-w-[27rem] rounded-2xl border border-line bg-surface/95 p-4 shadow-xl shadow-background/30 sm:p-7">
          {children}
        </div>
      </main>

      <aside aria-label={showFanIntro ? 'Krikbuzz Live match preview and features' : 'Krikbuzz Live match preview'} className="mx-auto grid w-full min-w-0 max-w-xl content-start gap-4 px-4 pb-6 sm:px-8 lg:col-start-1 lg:row-start-2 lg:max-w-[44rem] lg:px-10 lg:pb-0 xl:px-12">
        {showFanIntro && (
          <ul aria-label="Krikbuzz Live features" className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {FEATURES.map(({ title, description, icon: Icon }) => (
              <li key={title} className="flex min-w-0 items-start gap-2 rounded-lg border border-white/10 bg-background/85 p-2.5 sm:gap-2.5 sm:p-3">
                <Icon size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-snug">{title}</p>
                  <p className="mt-0.5 text-xs leading-snug text-muted">{description}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <MatchSnapshotCard />
      </aside>
    </div>
  )
}
