import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollText } from 'lucide-react'
import { commentaryLabel } from '../utils/commentary.js'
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

const Delivery = memo(function Delivery({ ball }) {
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
        <p className="mt-1 text-xs text-muted">{commentaryLabel(ball)}</p>
        <p className="mt-1 text-xs tabular-nums text-muted">
          Cycle {ball.cycle} · Innings {ball.innings} · Score after {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
          {' '}({Math.floor(ball.scoreAfter.legalBalls / 6)}.{ball.scoreAfter.legalBalls % 6} overs)
        </p>
      </div>
    </li>
  )
})

export function CommentaryFeed(props) {
  const matchId = useMatchStore((state) => state.activeMatchId)
  return <MatchCommentaryFeed key={matchId} matchId={matchId} {...props} />
}

function MatchCommentaryFeed({ className, matchId }) {
  const match = useMatchStore((state) => state.currentMatch)
  const recentBalls = useMatchStore((state) => state.recentBalls)
  const historyBalls = useMatchStore((state) => state.historyBalls)
  const historyHasMore = useMatchStore((state) => state.historyHasMore)
  const prependHistoryBalls = useMatchStore((state) => state.prependHistoryBalls)
  const [expanded, setExpanded] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])

  const groups = useMemo(() => groupCommentaryBalls(expanded
    ? [...historyBalls, ...recentBalls]
    : match ? getCurrentAndPreviousOverBalls(match, recentBalls) : []),
  [expanded, historyBalls, match, recentBalls])
  const firstLoadedSeq = historyBalls[0]?.seq ?? recentBalls[0]?.seq
  const canLoadOlder = firstLoadedSeq > 1 && historyHasMore !== false
  const historyGapAfter = historyBalls.at(-1)?.seq
  const hasHistoryGap = historyGapAfter != null && historyGapAfter + 1 < recentBalls[0]?.seq

  async function loadOlder(before = firstLoadedSeq) {
    if (request.current || before <= 1 || !Number.isSafeInteger(before)) return
    const controller = new AbortController()
    request.current = controller
    setLoadingHistory(true)
    setHistoryError('')
    const recentAtRequest = useMatchStore.getState().recentBalls
    try {
      const result = await fetchBallsBefore(matchId, before, 60, { signal: controller.signal })
      if (!controller.signal.aborted) {
        prependHistoryBalls(matchId, [...result.balls, ...recentAtRequest], result.hasMore)
      }
    } catch (error) {
      if (!controller.signal.aborted) setHistoryError(getApiErrorMessage(error))
    } finally {
      if (request.current === controller) {
        request.current = null
        if (!controller.signal.aborted) setLoadingHistory(false)
      }
    }
  }

  function toggleHistory() {
    if (expanded) {
      request.current?.abort()
      request.current = null
      setLoadingHistory(false)
      setHistoryError('')
      useMatchStore.getState().resetHistory()
    } else if (canLoadOlder) {
      void loadOlder()
    }
    setExpanded(!expanded)
  }

  if (!match) return null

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
      {expanded && hasHistoryGap && (
        <button
          type="button"
          className="btn btn-secondary mt-4 w-full"
          disabled={loadingHistory}
          onClick={() => {
            useMatchStore.getState().resetHistory()
            void loadOlder(recentBalls[0]?.seq)
          }}
        >
          Return to recent commentary
        </button>
      )}
      {expanded && canLoadOlder && (
        <button
          type="button"
          className="btn btn-secondary mt-4 w-full"
          onClick={() => void loadOlder()}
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
