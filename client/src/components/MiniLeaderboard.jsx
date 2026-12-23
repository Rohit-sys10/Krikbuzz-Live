import { Trophy } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

export function MiniLeaderboard({ className }) {
  return (
    <SectionCard
      id="leaderboard"
      title="Leaderboard"
      icon={Trophy}
      className={className}
      action={<StatusBadge tone="neutral">Not available</StatusBadge>}
    >
      <p className="rounded-lg border border-dashed border-line p-4 text-sm leading-relaxed text-muted" role="status">
        Leaderboard data is not available yet. No sample rankings are shown.
      </p>
    </SectionCard>
  )
}
