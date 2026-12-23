import { ScrollText } from 'lucide-react'
import { useMatchView } from '../hooks/useMatchView.js'
import { useMatchStore } from '../stores/matchStore.js'
import { cn } from '../utils/format.js'
import { getBallDescription, getBallOutcome } from '../utils/matchView.js'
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

export function CommentaryFeed({ className }) {
  const view = useMatchView()
  const recentBalls = useMatchStore((state) => state.recentBalls)
  if (!view) return null

  return (
    <SectionCard
      id="commentary"
      title="Ball-by-Ball Commentary"
      icon={ScrollText}
      className={className}
      action={<StatusBadge tone="neutral">{recentBalls.length} recent deliveries</StatusBadge>}
    >
      {recentBalls.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted" role="status">
          No deliveries have been recorded for this match yet.
        </p>
      ) : (
        <>
          <p className="mb-4 text-xs leading-relaxed text-muted">
            Delivery details come from the match record. AI-generated commentary is not available yet.
          </p>
          <ol className="divide-y divide-line" aria-label="Recent ball-by-ball deliveries">
            {recentBalls.map((ball) => (
              <li key={`${ball.matchId}:${ball.seq}`} className="flex gap-3 py-3.5 first:pt-0">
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
                    <span className="font-semibold tabular-nums text-foreground">
                      {ball.over}.{ball.deliveryInOver}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ball.bowler.name} to {ball.batter.name}</span>
                    <span aria-hidden="true">·</span>
                    <span>Seq {ball.seq}</span>
                    {ball.extraType && <StatusBadge tone="warning">{ball.extraType}</StatusBadge>}
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-foreground/95">
                    {getBallDescription(ball)}
                  </p>
                  <p className="mt-1 text-xs tabular-nums text-muted">
                    Cycle {ball.cycle} · Innings {ball.innings} · Score after {ball.scoreAfter.runs}/{ball.scoreAfter.wickets}
                    {' '}({Math.floor(ball.scoreAfter.legalBalls / 6)}.{ball.scoreAfter.legalBalls % 6} overs)
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
            Showing the latest {recentBalls.length} deliveries. Full match history remains available through the replay API.
          </p>
        </>
      )}
    </SectionCard>
  )
}
