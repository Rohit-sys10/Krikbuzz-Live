import { useMatchView } from '../hooks/useMatchView.js'
import { cn } from '../utils/format.js'
import { getBallOutcome } from '../utils/matchView.js'

function deliveryTone(value) {
  if (value === 'W') return 'border-danger/40 bg-danger/15 text-danger'
  if (value === '6') return 'border-warning/40 bg-warning/15 text-warning'
  if (value === '4') return 'border-primary/40 bg-primary/15 text-primary'
  if (value === '0') return 'border-line bg-surface text-muted'
  return 'border-line bg-surface text-foreground'
}

export function CurrentOver({ className }) {
  const view = useMatchView({ includeDeliveries: true })
  if (!view) return null

  const deliveries = view.currentOver.deliveries
  const remaining = Array.from(
    { length: view.currentOver.legalBallsRemaining },
    (_, index) => index,
  )

  return (
    <div className={cn('surface-tile p-3.5 sm:p-4', className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Over {view.currentOver.number}</p>
        <p className="text-xs text-muted">{view.match.bowler?.name ?? 'Bowler pending'}</p>
      </div>

      <ol className="mt-3 flex flex-wrap items-center gap-2" aria-label={`Deliveries in over ${view.currentOver.number}`}>
        {deliveries.map((ball) => {
          const outcome = getBallOutcome(ball)
          return (
            <li key={`${ball.matchId}:${ball.seq}`}>
              <span
                className={cn(
                  'inline-flex h-9 w-9 items-center justify-center rounded-full border text-sm font-bold tabular-nums',
                  deliveryTone(outcome),
                )}
                title={`Sequence ${ball.seq}`}
              >
                <span aria-hidden="true">{outcome}</span>
                <span className="sr-only">{ball.commentary ?? `Delivery ${ball.deliveryInOver}: ${outcome}`}</span>
              </span>
            </li>
          )
        })}
        {remaining.map((index) => (
          <li key={`remaining-${index}`} aria-hidden="true">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-line">
              <span className="h-1.5 w-1.5 rounded-full bg-muted/50" />
            </span>
          </li>
        ))}
      </ol>
      <p className="sr-only">{view.currentOver.legalBallsRemaining} legal balls remaining in the over.</p>

      {view.currentBowler && (
        <p className="mt-3 text-xs text-muted">
          Bowler figures: <span className="font-medium text-foreground">{view.currentBowler.overs} overs</span>
          {' · '}<span className="tabular-nums">{view.currentBowler.runs} runs, {view.currentBowler.wickets} wickets</span>
          {' · '}Econ <span className="tabular-nums text-foreground">{view.currentBowler.economy}</span>
        </p>
      )}
    </div>
  )
}
