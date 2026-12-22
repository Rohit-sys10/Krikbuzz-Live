import { Lock, ShieldCheck } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'

const PLANNED_CONTROLS = [
  'Start or pause the continuously looping demo match simulator',
  'Step individual deliveries and inspect the integer sequence',
  'Open a new match cycle without resetting delivery sequence numbers',
]

/**
 * Visible only to authenticated administrators. Nothing in this foundation
 * phase can change match state; simulator controls arrive in a later module.
 */
export function AdminControls({ user, className }) {
  if (user?.role !== 'admin') return null

  return (
    <SectionCard
      id="admin"
      title="Administrator Controls"
      icon={ShieldCheck}
      className={className}
      action={<StatusBadge tone="warning" dot>Not yet implemented</StatusBadge>}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
        <span
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-warning/30 bg-warning/10 text-warning"
          aria-hidden="true"
        >
          <Lock size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-relaxed text-foreground/95">
            You are signed in as an administrator<span className="text-muted"> ({user.email})</span>.
            Match simulator controls belong to a later module, so nothing on this page can change
            the match yet.
          </p>
          <ul className="mt-3 space-y-1.5 text-sm text-muted">
            {PLANNED_CONTROLS.map((control) => (
              <li key={control} className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-warning/70" aria-hidden="true" />
                <span>{control}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <StatusBadge tone="neutral">Match ID: {demoMatch.publicId}</StatusBadge>
            <StatusBadge tone="neutral">Cycle: {demoMatch.cycle}</StatusBadge>
            <StatusBadge tone="neutral">Latest sequence: {demoMatch.latestSequence}</StatusBadge>
          </div>
          <p className="mt-2 text-[11px] text-muted">Preview placeholders from static demo data.</p>
        </div>
      </div>
    </SectionCard>
  )
}
