import { LogOut, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { cn, getInitials } from '../utils/format.js'
import { getSyncPresentation } from '../utils/matchView.js'
import { Logo } from './Logo.jsx'
import { StatusBadge } from './StatusBadge.jsx'

const NAV_ITEMS = [
  { id: 'live-match', label: 'Live Match' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { label: 'Fan Chat', interaction: 'chat' },
  { label: 'Ask the Match', interaction: 'ask' },
]

export function Navbar({ onNavigate, onOpenInteraction }) {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const match = useMatchStore((state) => state.currentMatch)
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const isSyncing = useMatchStore((state) => state.isSyncing)
  const error = useMatchStore((state) => state.error)
  const isAdmin = user?.role === 'admin'
  const syncPresentation = getSyncPresentation(match, syncStatus, isSyncing)

  const linkClass =
    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] font-medium text-muted transition-colors hover:bg-surface/70 hover:text-foreground'

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link to="/dashboard" aria-label="Krikbuzz Live dashboard" className="shrink-0 rounded-lg">
          <Logo compactOnMobile />
        </Link>

        <nav aria-label="Dashboard sections" className="hidden min-w-0 overflow-x-auto lg:block">
          <ul className="flex w-max items-center gap-0.5 px-1 py-1">
            {NAV_ITEMS.map((item) => (
              <li key={item.label}>
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => (item.interaction ? onOpenInteraction(item.interaction) : onNavigate(item.id))}
                >
                  {item.label}
                </button>
              </li>
            ))}
            {isAdmin && (
              <li>
                <button
                  type="button"
                  className={cn(linkClass, 'text-warning hover:text-warning')}
                  onClick={() => onNavigate('admin')}
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  Admin Controls
                </button>
              </li>
            )}
          </ul>
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <StatusBadge
            tone={syncPresentation.tone}
            dot
            title={error || 'Match score synchronization status'}
          >
            {syncPresentation.label}
          </StatusBadge>

          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-xs font-bold text-primary"
              aria-hidden="true"
            >
              {getInitials(user?.name)}
            </span>
            <span className="hidden leading-tight md:block">
              <span className="block max-w-[140px] truncate text-[13px] font-semibold">{user?.name}</span>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {isAdmin ? 'Administrator' : 'Fan'}
              </span>
            </span>
            <span className="sr-only">
              Signed in as {user?.name}, {isAdmin ? 'administrator' : 'fan'}
            </span>
          </div>

          <button
            type="button"
            onClick={logout}
            title="Log out"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted transition-colors hover:border-danger/50 hover:text-danger"
          >
            <LogOut size={17} aria-hidden="true" />
            <span className="sr-only">Log out</span>
          </button>
        </div>
      </div>
    </header>
  )
}
