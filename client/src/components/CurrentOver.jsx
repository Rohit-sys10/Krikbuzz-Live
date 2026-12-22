import { demoMatch } from '../data/demoMatch.js'
import { cn } from '../utils/format.js'

function deliveryTone(value) {
  if (value === 'W') return 'border-danger/40 bg-danger/15 text-danger'
  if (value === '6') return 'border-warning/40 bg-warning/15 text-warning'
  if (value === '4') return 'border-primary/40 bg-primary/15 text-primary'
  if (value === '0') return 'border-line bg-surface text-muted'
  return 'border-line bg-surface text-foreground'
}

export function CurrentOver({ className }) {
  const { currentOver, bowler } = demoMatch
  const remaining = Array.from({ length: currentOver.ballsRemaining }, (_, index) => index)

  return (
    <div className={cn('surface-tile p-3.5 sm:p-4', className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">Over {currentOver.number}</p>
        <p className="text-xs text-muted">{currentOver.bowler} bowling</p>
      </div>

      <ol className="mt-3 flex flex-wrap items-center gap-2" aria-label={`Deliveries in over ${currentOver.number}`}>
        {currentOver.deliveries.map((delivery, index) => (
          <li key={`${delivery.value}-${index}`}>
            <span
              className={cn(
                'inline-flex h-9 w-9 items-center justify-center rounded-full border text-sm font-bold tabular-nums',
                deliveryTone(delivery.value),
              )}
              title={delivery.label}
            >
              <span aria-hidden="true">{delivery.value}</span>
              <span className="sr-only">{delivery.label}</span>
            </span>
          </li>
        ))}
        {remaining.map((index) => (
          <li key={`remaining-${index}`} aria-hidden="true">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-line">
              <span className="h-1.5 w-1.5 rounded-full bg-muted/50" />
            </span>
          </li>
        ))}
      </ol>
      <p className="sr-only">{currentOver.ballsRemaining} balls remaining in the over.</p>

      <p className="mt-3 text-xs text-muted">
        Bowler: <span className="font-medium text-foreground">{bowler.name}</span>{' '}
        <span className="tabular-nums">
          {bowler.overs}-{bowler.maidens}-{bowler.runs}-{bowler.wickets}
        </span>{' '}
        · Econ <span className="tabular-nums text-foreground">{bowler.economy}</span>
      </p>
    </div>
  )
}
