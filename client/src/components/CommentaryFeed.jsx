import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { List } from 'lucide-react'
import { commentaryLabel } from '../utils/commentary.js'
import { fetchBallsBefore } from '../services/matchApi.js'
import { useMatchStore } from '../stores/matchStore.js'
import { cn } from '../utils/format.js'
import {
  formatBallNotation,
  getBallDescription,
  getBallOutcome,
  getDeliveryTone,
  getCurrentAndPreviousOverBalls,
  groupCommentaryBalls,
} from '../utils/matchView.js'
import { getApiErrorMessage } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { TeamBadge } from './TeamBadge.jsx'

function outcomeSrText(ball) {
  if (ball.isWicket) return `Wicket, ${ball.dismissalType}`
  if (ball.extraType) return getBallDescription(ball)
  if (ball.totalRuns === 0) return 'Dot ball, no runs'
  return `${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'}`
}

const Delivery = memo(function Delivery({ ball }) {
  const source = commentaryLabel(ball)
  const isAI = ball.commentaryStatus === 'completed' && ball.commentarySource === 'ai' && ball.commentary
  const isPending = ball.commentaryStatus === 'pending' || ball.commentaryStatus === 'processing'

  return (
    <li key={`${ball.matchId}:${ball.seq}`} className="grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-x-2.5 py-2 sm:gap-x-3">
      <span
        className={cn(
          'inline-flex size-9 items-center justify-center self-start rounded-md border font-display text-sm font-extrabold tabular-nums',
          getDeliveryTone(ball),
        )}
        aria-label={outcomeSrText(ball)}
      >
        {getBallOutcome(ball)}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium leading-5 text-foreground">
          <span className="font-bold tabular-nums">{formatBallNotation(ball)}</span>
          {' · '}{ball.bowler.name} to {ball.batter.name}
        </p>
        <p className="text-sm leading-5 text-muted [overflow-wrap:anywhere]">
          {getBallDescription(ball)}{' '}
          <span className={cn('inline-block text-[11px] sm:ml-2', isAI ? 'text-ai' : 'text-muted')} title={source}>
            {isAI ? 'AI wording' : isPending ? 'AI wording pending' : 'Score log'}
          </span>
        </p>
      </div>
      <span className="text-right text-xs font-semibold leading-5 tabular-nums text-foreground/90" title="Score after delivery">
        {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
      </span>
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
      title="Commentary"
      icon={List}
      className={className}
      action={
        <button
          type="button"
          className="btn btn-secondary h-9 px-3 text-xs"
          onClick={toggleHistory}
          aria-expanded={expanded}
        >
          {expanded ? 'Current overs' : 'Full commentary'}
        </button>
      }
    >
      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted" role="status">
          {expanded
            ? 'No deliveries yet.'
            : 'No deliveries in the current or previous over.'}
        </p>
      ) : (
        <div
          className={cn(
            'grid min-w-0 gap-3',
            expanded
              ? 'max-h-[min(65dvh,40rem)] overflow-y-auto overscroll-contain pr-2'
              : 'lg:grid-cols-2 lg:items-start',
          )}
          role="region"
          tabIndex={expanded ? 0 : undefined}
          aria-label={expanded ? 'Full ball-by-ball commentary' : 'Current and previous over commentary'}
        >
          {groups.map((group) => {
            const batterId = group.deliveries[0].batter?.id
            const battingTeam = batterId && match.teams.find((team) => team.players?.some((player) => player.id === batterId))

            return (
              <section key={group.key} className="min-w-0 only:col-span-full" aria-label={`Innings ${group.innings}, over ${group.over}`}>
                <h3 className="flex items-center gap-2 rounded-md bg-surface-2 px-2.5 py-1 text-xs font-semibold text-foreground/85">
                  <TeamBadge team={battingTeam} compact showCode decorative={false} />
                  <span>{expanded && `Innings ${group.innings} · `}Over {group.over}</span>
                </h3>
                <ol className="max-w-[86ch] divide-y divide-line/75" aria-label={`Over ${group.over} deliveries`}>
                  {group.deliveries.map((ball) => <Delivery key={`${ball.matchId}:${ball.seq}`} ball={ball} />)}
                </ol>
              </section>
            )
          })}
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
          Current and previous over
        </p>
      )}
    </SectionCard>
  )
}
