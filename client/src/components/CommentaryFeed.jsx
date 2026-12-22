import { useState } from 'react'
import { Clock3, ScrollText, Sparkles } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'
import { cn } from '../utils/format.js'

function outcomeTone(outcome) {
  if (outcome === 'W') return 'border-danger/40 bg-danger/15 text-danger'
  if (outcome === '6') return 'border-warning/40 bg-warning/15 text-warning'
  if (outcome === '4') return 'border-primary/40 bg-primary/15 text-primary'
  if (outcome === '0') return 'border-line bg-surface-2 text-muted'
  return 'border-line bg-surface-2 text-foreground'
}

function outcomeSrText(outcome) {
  if (outcome === 'W') return 'Wicket'
  if (outcome === '0') return 'Dot ball, no runs'
  if (outcome === '4') return 'Four runs'
  if (outcome === '6') return 'Six runs'
  return `${outcome} ${outcome === '1' ? 'run' : 'runs'}`
}

export function CommentaryFeed({ className }) {
  const [showFullInfo, setShowFullInfo] = useState(false)
  const { recentBalls } = demoMatch

  return (
    <SectionCard
      id="commentary"
      title="Ball-by-Ball Commentary"
      icon={ScrollText}
      className={className}
      action={<StatusBadge tone="warning" dot>Sample data</StatusBadge>}
    >
      <p className="mb-4 text-xs leading-relaxed text-muted">
        Static preview deliveries. Live ball-by-ball updates and AI commentary are not connected in
        this phase.
      </p>

      <ol className="divide-y divide-line">
        {recentBalls.map((ball) => (
          <li key={ball.sequence} className="flex gap-3 py-3.5 first:pt-0">
            <span
              className={cn(
                'mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-display text-sm font-extrabold tabular-nums',
                outcomeTone(ball.outcome),
              )}
            >
              <span aria-hidden="true">{ball.outcome}</span>
              <span className="sr-only">{outcomeSrText(ball.outcome)}</span>
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                <span className="font-semibold tabular-nums text-foreground">{ball.overLabel}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {ball.bowler} to {ball.batter}
                </span>
                {ball.extras > 0 && <StatusBadge tone="warning">Wide</StatusBadge>}
              </div>

              <p className="mt-1 text-sm leading-relaxed text-foreground/95">{ball.text}</p>

              {ball.commentaryStatus === 'pending' ? (
                <p className="mt-2 inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-muted">
                  <Clock3 size={13} className="shrink-0 text-warning" aria-hidden="true" />
                  AI commentary pending — async state preview
                </p>
              ) : (
                <p className="mt-2 flex items-start gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs leading-relaxed text-muted">
                  <Sparkles size={14} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>{ball.commentary}</span>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-4 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => setShowFullInfo(true)}
          className="btn btn-secondary h-10 w-full px-4 text-[13px] sm:w-auto"
        >
          View Full Commentary
        </button>
        {showFullInfo && (
          <p role="status" className="mt-2 text-xs text-muted">
            Full commentary view is not available yet. It arrives with the commentary module.
          </p>
        )}
      </div>
    </SectionCard>
  )
}
