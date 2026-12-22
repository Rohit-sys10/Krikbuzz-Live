import { useState } from 'react'
import { Target } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'

const SCORING_ROWS = [
  { label: 'Correct bucket', points: '+10 pts', tone: 'text-primary' },
  { label: 'Adjacent bucket', points: '+3 pts', tone: 'text-warning' },
  { label: 'Any other bucket', points: '0 pts', tone: 'text-muted' },
]

export function PredictionCard({ className }) {
  const { prediction, scoring } = demoMatch
  const [selected, setSelected] = useState('')
  const [notice, setNotice] = useState('')

  const selectedBucket = scoring.buckets.find((bucket) => bucket.id === selected)

  function handleSubmit(event) {
    event.preventDefault()
    if (!selectedBucket) {
      setNotice('Select a bucket first. Predictions are not connected yet, so nothing was submitted.')
      return
    }
    setNotice(
      `Predictions are not connected yet. Your pick for over ${prediction.overNumber} (${selectedBucket.label}) was not submitted.`,
    )
  }

  return (
    <SectionCard
      id="predictions"
      title="Predict the Next Over"
      icon={Target}
      className={className}
      action={
        <StatusBadge tone="primary" dot>
          {prediction.status} · preview
        </StatusBadge>
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-display text-base font-bold">
          Over {prediction.overNumber}{' '}
          <span className="text-sm font-medium text-muted">· {prediction.bowler} to bowl</span>
        </p>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        {prediction.note} Layout demonstration only — nothing is saved or scored.
      </p>

      <form onSubmit={handleSubmit} className="mt-4">
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted">
            Runs in over {prediction.overNumber}
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {scoring.buckets.map((bucket) => (
              <label key={bucket.id} className="relative block cursor-pointer">
                <input
                  type="radio"
                  name="prediction-bucket"
                  value={bucket.id}
                  checked={selected === bucket.id}
                  onChange={() => {
                    setSelected(bucket.id)
                    setNotice('')
                  }}
                  className="peer sr-only"
                />
                <span className="flex flex-col items-center justify-center gap-1 rounded-xl border border-line bg-surface-2 px-2 py-3 text-center transition-colors hover:border-muted/50 peer-checked:border-primary peer-checked:bg-primary/15 peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
                  <span className="font-display text-sm font-bold leading-tight sm:text-[15px]">
                    {bucket.label}
                  </span>
                  <span className="text-[10px] leading-tight text-muted">{bucket.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <button type="submit" className="btn btn-primary mt-4 w-full">
          Submit Prediction
        </button>

        <div aria-live="polite">
          {notice && (
            <p role="status" className="mt-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-warning">
              {notice}
            </p>
          )}
        </div>
      </form>

      <div className="surface-tile mt-4 p-3.5">
        <p className="eyebrow">How scoring works</p>
        <dl className="mt-2 space-y-1.5 text-sm">
          {SCORING_ROWS.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3">
              <dt className="text-muted">{row.label}</dt>
              <dd className={`font-display font-bold tabular-nums ${row.tone}`}>{row.points}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
          Adjacent means the neighbouring bucket: 0-5 ↔ 6-10 and 6-10 ↔ 11+. Points are applied
          when an over is completed in the predictions module.
        </p>
      </div>
    </SectionCard>
  )
}
