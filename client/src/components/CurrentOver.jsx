import { useMatchView } from '../hooks/useMatchView.js'
import { cn } from '../utils/format.js'
import { formatBallNotation, getBallOutcome, getDeliveryTone } from '../utils/matchView.js'
import { TeamBadge } from './TeamBadge.jsx'

export function CurrentOver({ className }) {
  const view = useMatchView({ includeDeliveries: true })
  if (!view) return null

  const deliveries = view.currentOver.deliveries
  const remaining = Array.from(
    { length: view.currentOver.legalBallsRemaining },
    (_, index) => index,
  )

  return (
    <div className={cn('border-t border-line px-2 pt-2.5 sm:px-3', className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Over {view.currentOver.number}</p>
        <p className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <TeamBadge team={view.bowlingTeam} compact showCode decorative={false} />
          <span>{view.match.bowler?.name ?? 'Bowler to be confirmed'}</span>
        </p>
      </div>

      <ol className="mt-2 flex flex-wrap items-center gap-1.5" aria-label={`Deliveries in over ${view.currentOver.number}`}>
        {deliveries.map((ball) => {
          const outcome = getBallOutcome(ball)
          return (
            <li key={`${ball.matchId}:${ball.seq}`}>
              <span
                className={cn(
                  'inline-flex size-8 items-center justify-center rounded-full border text-sm font-bold tabular-nums',
                  getDeliveryTone(ball),
                )}
                title={`Ball ${formatBallNotation(ball)}`}
              >
                <span aria-hidden="true">{outcome}</span>
                <span className="sr-only">{ball.commentary ?? `Delivery ${ball.deliveryInOver}: ${outcome}`}</span>
              </span>
            </li>
          )
        })}
        {remaining.map((index) => (
          <li key={`remaining-${index}`} aria-hidden="true">
            <span className="inline-flex size-8 items-center justify-center rounded-full border border-dashed border-line">
              <span className="h-1.5 w-1.5 rounded-full bg-muted/50" />
            </span>
          </li>
        ))}
      </ol>
      <p className="sr-only">{view.currentOver.legalBallsRemaining} legal balls remaining in the over.</p>

      {view.currentBowler && (
        <p className="mt-2 text-xs text-muted">
          <span className="font-medium text-foreground">{view.currentBowler.overs} overs</span>
          {' · '}<span className="tabular-nums">{view.currentBowler.runs} runs, {view.currentBowler.wickets} {view.currentBowler.wickets === 1 ? 'wicket' : 'wickets'}</span>
          {' · '}Econ <span className="tabular-nums text-foreground">{view.currentBowler.economy}</span>
        </p>
      )}
    </div>
  )
}
