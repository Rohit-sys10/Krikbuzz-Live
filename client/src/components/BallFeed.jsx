import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

function outcome(ball) {
  if (ball.isWicket) return 'W'
  if (ball.extraType === 'wide') return `Wd${ball.extras > 1 ? `+${ball.extras - 1}` : ''}`
  if (ball.extraType === 'no-ball') return `Nb+${ball.extras}`
  if (ball.totalRuns === 0) return '0'
  return String(ball.totalRuns)
}

function tone(ball) {
  if (ball.isWicket) return 'danger'
  if (ball.batRuns === 6) return 'warning'
  if (ball.batRuns === 4) return 'primary'
  return 'neutral'
}

function description(ball) {
  const players = `${ball.bowler.name} to ${ball.batter.name}`
  if (ball.commentary) return ball.commentary
  if (ball.isWicket) return `${players}: wicket (${ball.dismissalType}).`
  if (ball.extraType) return `${players}: ${ball.extraType}, ${ball.totalRuns} total run${ball.totalRuns === 1 ? '' : 's'}.`
  if (ball.batRuns === 0) return `${players}: no run.`
  return `${players}: ${ball.batRuns} run${ball.batRuns === 1 ? '' : 's'}.`
}

export function BallFeed({ balls }) {
  const recent = balls.slice(-6)

  return (
    <SectionCard id="ball-feed" title="Ball-by-ball feed">
      {recent.length > 0 && (
        <div className="mb-5">
          <h3 className="eyebrow">Recent deliveries</h3>
          <ol className="mt-2 flex flex-wrap gap-2" aria-label="Six most recent delivery outcomes">
            {recent.map((ball) => (
              <li key={`${ball.matchId}:${ball.seq}`}>
                <StatusBadge tone={tone(ball)} title={`Sequence ${ball.seq}`}>
                  <span aria-hidden="true">{outcome(ball)}</span>
                  <span className="sr-only">
                    {description(ball)} Sequence {ball.seq}.
                  </span>
                </StatusBadge>
              </li>
            ))}
          </ol>
        </div>
      )}

      {balls.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-sm text-muted" role="status">
          No deliveries recorded yet.
        </p>
      ) : (
        <ol className="divide-y divide-line" aria-label="Ball-by-ball delivery history">
          {balls.map((ball) => (
            <li
              key={`${ball.matchId}:${ball.seq}`}
              className="flex gap-3 py-3.5 first:pt-0"
            >
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-display text-sm font-extrabold tabular-nums ${
                  tone(ball) === 'danger'
                    ? 'border-danger/40 bg-danger/15 text-danger'
                    : tone(ball) === 'warning'
                      ? 'border-warning/40 bg-warning/15 text-warning'
                      : tone(ball) === 'primary'
                        ? 'border-primary/40 bg-primary/15 text-primary'
                        : 'border-line bg-surface-2 text-foreground'
                }`}
              >
                <span aria-hidden="true">{outcome(ball)}</span>
                <span className="sr-only">{description(ball)}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted">
                  Cycle {ball.cycle} · Innings {ball.innings} · Over {ball.over}.{ball.deliveryInOver}
                  {' '}· Sequence {ball.seq}
                </p>
                <p className="mt-1 text-sm leading-relaxed">{description(ball)}</p>
                <p className="mt-1 text-xs tabular-nums text-muted">
                  Score after: {ball.scoreAfter.runs}/{ball.scoreAfter.wickets} ({Math.floor(ball.scoreAfter.legalBalls / 6)}.{ball.scoreAfter.legalBalls % 6} overs)
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {balls.length > 0 && (
        <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
          Showing the latest {balls.length} deliveries. Full match history remains available from the API.
        </p>
      )}
    </SectionCard>
  )
}
