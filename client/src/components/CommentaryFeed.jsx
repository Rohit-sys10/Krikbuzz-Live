import { useState } from 'react'
import { ScrollText } from 'lucide-react'
import { useMatchView } from '../hooks/useMatchView.js'
import { fetchBallsBefore } from '../services/matchApi.js'
import { useMatchStore } from '../stores/matchStore.js'
import { cn } from '../utils/format.js'
import {
  formatBallNotation,
  getBallDescription,
  getBallOutcome,
  getCurrentAndPreviousOverBalls,
  groupCommentaryBalls,
} from '../utils/matchView.js'
import { getApiErrorMessage } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

function outcomeTone(ball) {
  if (ball.isWicket) return 'border-danger/40 bg-danger/15 text-danger'
  if (ball.batRuns === 6) return 'border-warning/40 bg-warning/15 text-warning'
  if (ball.batRuns === 4) return 'border-primary/40 bg-primary/15 text-primary'
  if (ball.totalRuns === 0) return 'border-line bg-surface-2 text-muted'
  return 'border-line bg-surface-2 text-foreground'
}

function outcomeSrText(ball) {
  if (ball.isWicket) return `Wicket, ${ball.dismissalType}`
  if (ball.totalRuns === 0) return 'Dot ball, no runs'
  return `${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'}`
}

function Delivery({ ball }) {
  return (
    <li key={`${ball.matchId}:${ball.seq}`} className="flex gap-3 border-t border-line py-3.5 first:border-t-0 first:pt-0">
      <span
        className={cn(
          'mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-display text-sm font-extrabold tabular-nums',
          outcomeTone(ball),
        )}
        aria-label={outcomeSrText(ball)}
      >
        {getBallOutcome(ball)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          <span className="font-semibold tabular-nums text-foreground">{formatBallNotation(ball)}</span>
          <span aria-hidden="true">·</span>
          <span>{ball.bowler.name} to {ball.batter.name}</span>
          <span aria-hidden="true">·</span>
          <span>Seq {ball.seq}</span>
          {ball.extraType && <StatusBadge tone="warning">{ball.extraType}</StatusBadge>}
        </div>
        <p className="mt-1 text-sm leading-relaxed text-foreground/95">{getBallDescription(ball)}</p>
        <p className="mt-1 text-xs tabular-nums text-muted">
          Cycle {ball.cycle} · Innings {ball.innings} · Score after {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
          {' '}({Math.floor(ball.scoreAfter.legalBalls / 6)}.{ball.scoreAfter.legalBalls % 6} overs)
        </p>
      </div>
    </li>
  )
}

export function CommentaryFeed({ className }) {
  const view = useMatchView()
  const recentBalls = useMatchStore((state) => state.recentBalls)
  const historyBalls = useMatchStore((state) => state.historyBalls)
  const historyHasMore = useMatchStore((state) => state.historyHasMore)
  const prependHistoryBalls = useMatchStore((state) => state.prependHistoryBalls)
  const [expanded, setExpanded] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [historyError, setHistoryError] = useState('')
  if (!view) return null

  const currentCycleBalls = getCurrentAndPreviousOverBalls(view.match, recentBalls)
  const visibleBalls = expanded
    ? [...historyBalls, ...recentBalls]
    : currentCycleBalls
  const groups = groupCommentaryBalls(visibleBalls)
  const firstLoadedSeq = Math.min(...[...historyBalls, ...recentBalls].map((ball) => ball.seq), Infinity)
  const canLoadOlder = Number.isFinite(firstLoadedSeq) &&
    firstLoadedSeq > 1 &&
    historyHasMore !== false

  async function loadOlder() {
    if (loadingHistory || !canLoadOlder) return
    setLoadingHistory(true)
    setHistoryError('')
    try {
      const result = await fetchBallsBefore(view.match.matchId, firstLoadedSeq)
      prependHistoryBalls(result.balls, result.hasMore)
    } catch (error) {
      setHistoryError(getApiErrorMessage(error))
    } finally {
      setLoadingHistory(false)
    }
  }

  async function toggleHistory() {
    const nextExpanded = !expanded
    setExpanded(nextExpanded)
    if (nextExpanded && historyHasMore === null) await loadOlder()
  }

  return (
    <SectionCard
      id="commentary"
      title="Ball-by-Ball Commentary"
      icon={ScrollText}
      className={className}
      action={
        <button
          type="button"
          className="btn btn-secondary h-9 px-3 text-xs"
          onClick={toggleHistory}
          aria-expanded={expanded}
        >
          {expanded ? 'Current overs' : 'View full commentary'}
        </button>
      }
    >
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Commentary starts with the recorded delivery. AI may select a different wording when capacity is available.
      </p>
      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted" role="status">
          {expanded
            ? 'No deliveries have been recorded for this match yet.'
            : 'No deliveries have been recorded in the current or previous over.'}
        </p>
      ) : (
        <div
          className="max-h-[34rem] space-y-4 overflow-y-auto overscroll-contain pr-1"
          aria-label={expanded ? 'Full ball-by-ball commentary' : 'Current and previous over commentary'}
        >
          {groups.map((group) => (
            <section key={group.key} aria-label={`Cycle ${group.cycle}, innings ${group.innings}, over ${group.over}`}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.08em] text-muted">
                {expanded && `Cycle ${group.cycle} · Innings ${group.innings} · `}Over {group.over}
              </h3>
              <ol className="divide-y divide-line" aria-label={`Over ${group.over} deliveries`}>
                {group.deliveries.map((ball) => <Delivery key={`${ball.matchId}:${ball.seq}`} ball={ball} />)}
              </ol>
            </section>
          ))}
        </div>
      )}
      {expanded && canLoadOlder && (
        <button
          type="button"
          className="btn btn-secondary mt-4 w-full"
          onClick={loadOlder}
          disabled={loadingHistory}
          aria-busy={loadingHistory}
        >
          {loadingHistory ? 'Loading older deliveries…' : 'Load older commentary'}
        </button>
      )}
      {expanded && historyError && <p className="mt-3 text-sm text-danger" role="alert">{historyError}</p>}
      {!expanded && (
        <p className="mt-3 border-t border-line pt-3 text-xs text-muted">
          Showing only the ongoing over and the immediately preceding completed over.
        </p>
      )}
    </SectionCard>
  )
}
