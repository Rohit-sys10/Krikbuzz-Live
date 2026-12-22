import { demoMatch } from '../data/demoMatch.js'
import { cn } from '../utils/format.js'
import { StatusBadge } from './StatusBadge.jsx'

export function MatchStatusBar({ className }) {
  const { label, format, oversPerInnings, venue, innings, battingTeam, bowlingTeam } = demoMatch

  return (
    <div
      className={cn(
        'card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4 sm:px-5',
        className,
      )}
      aria-label="Match status"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone="warning" dot>
          {label}
        </StatusBadge>
        <StatusBadge tone="neutral">
          {format} · {oversPerInnings} overs
        </StatusBadge>
        <StatusBadge tone="neutral">{innings.label}</StatusBadge>
        <span className="text-xs text-muted">{venue}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
        <span className="font-display font-bold">{battingTeam.name}</span>
        <span className="text-xs text-muted">vs</span>
        <span className="font-display font-bold">{bowlingTeam.name}</span>
        <span className="hidden h-4 w-px bg-line sm:block" aria-hidden="true" />
        <span className="text-xs text-muted">Live connection not enabled</span>
      </div>
    </div>
  )
}
