import { Target } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

export function PredictionCard({ className }) {
  return (
    <SectionCard
      id="predictions"
      title="Predict the Next Over"
      icon={Target}
      className={className}
      action={<StatusBadge tone="neutral">Not available</StatusBadge>}
    >
      <p className="text-sm leading-relaxed text-muted" role="status">
        Predictions are not connected yet. No prediction window is open and no selections can be submitted.
      </p>
      <fieldset disabled className="mt-4">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted">
          Runs in an over
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {['0-5', '6-10', '11+'].map((bucket) => (
            <label key={bucket} className="rounded-xl border border-line bg-surface-2 px-2 py-3 text-center opacity-60">
              <input type="radio" name="prediction-bucket" value={bucket} className="sr-only" />
              <span className="font-display text-sm font-bold">{bucket}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <button
        type="button"
        className="btn btn-primary mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50"
        disabled
      >
        Submit Prediction
      </button>
    </SectionCard>
  )
}
