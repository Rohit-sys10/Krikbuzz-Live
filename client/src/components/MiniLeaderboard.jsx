import { Trophy } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'
import { cn, getInitials } from '../utils/format.js'

export function MiniLeaderboard({ currentUser, className }) {
  const rows = demoMatch.leaderboard

  return (
    <SectionCard
      id="leaderboard"
      title="Leaderboard"
      icon={Trophy}
      className={className}
      action={<StatusBadge>Sample standings</StatusBadge>}
    >
      <ol className="flex flex-col gap-1.5">
        {rows.map((entry) => {
          const isCurrentUser = Boolean(entry.isCurrentUser)
          const displayName = isCurrentUser ? currentUser?.name || entry.name : entry.name

          return (
            <li
              key={entry.rank}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-3 py-2.5',
                isCurrentUser ? 'border-primary/45 bg-primary/10' : 'border-transparent bg-surface-2',
              )}
            >
              <span
                className={cn(
                  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                  isCurrentUser
                    ? 'bg-primary text-background'
                    : 'border border-line bg-surface text-muted',
                )}
              >
                {entry.rank}
                <span className="sr-only">{` rank`}</span>
              </span>
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-[11px] font-bold text-primary"
                aria-hidden="true"
              >
                {getInitials(displayName)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">{displayName}</span>
                  {isCurrentUser && (
                    <span className="shrink-0 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                      You
                    </span>
                  )}
                </span>
                {isCurrentUser && (
                  <span className="block text-[11px] text-muted">
                    {currentUser?.role === 'admin' ? 'Administrator' : 'Fan'} account · highlighted
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-display text-base font-bold leading-none tabular-nums">
                  {entry.points}
                </span>
                <span className="block text-[10px] uppercase tracking-wide text-muted">pts</span>
              </span>
            </li>
          )
        })}
      </ol>

      <p className="mt-3 text-xs leading-relaxed text-muted">
        Sample standings with your highlighted row. These are static preview numbers — the live
        leaderboard is not connected yet.
      </p>
    </SectionCard>
  )
}
