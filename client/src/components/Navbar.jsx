import { LogOut, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore.js'
import { cn, getInitials } from '../utils/format.js'
import { Logo } from './Logo.jsx'

const NAV_ITEMS = [
  { id: 'live-match', label: 'Match' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ask', label: 'Ask the Match' },
]

export function Navbar({ activeNav, onNavigate }) {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const isAdmin = user?.role === 'admin'

  const linkClass =
    'inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs focus-visible:-outline-offset-2 lg:px-2.5 lg:text-[13px] font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-foreground'

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-3 px-4 sm:px-6 lg:px-8 xl:flex-nowrap xl:gap-x-5">
        <Link to="/dashboard" aria-label="Krikbuzz Live dashboard" className="inline-flex h-16 shrink-0 items-center rounded-lg">
          <Logo />
        </Link>

        <nav aria-label="Dashboard sections" className="order-last w-full min-w-0 overflow-x-auto border-t border-line xl:order-0 xl:w-auto xl:border-t-0">
          <ul className="flex w-max items-center gap-0.5 px-1">
            {NAV_ITEMS.map((item) => (
              <li key={item.label} className={item.id === 'scorecard' || item.id === 'commentary' ? undefined : 'hidden lg:block'}>
                <button
                  type="button"
                  aria-current={activeNav === item.id ? 'location' : undefined}
                  className={cn(linkClass, activeNav === item.id && 'bg-primary/10 text-primary')}
                  onClick={() => onNavigate(item.id)}
                >
                  {item.label}
                </button>
              </li>
            ))}
            {isAdmin && (
              <li>
                <button
                  type="button"
                  aria-current={activeNav === 'admin' ? 'location' : undefined}
                  className={cn(linkClass, 'text-warning hover:text-warning', activeNav === 'admin' && 'bg-warning/10')}
                  onClick={() => onNavigate('admin')}
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  Controls
                </button>
              </li>
            )}
          </ul>
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-xs font-bold text-primary"
              aria-hidden="true"
            >
              {getInitials(user?.name)}
            </span>
            <span className="hidden leading-tight md:block">
              <span className="block max-w-[100px] truncate text-[13px] font-semibold">{user?.name}</span>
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
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-muted transition-colors hover:border-danger/50 hover:text-danger"
          >
            <LogOut size={17} aria-hidden="true" />
            <span className="sr-only">Log out</span>
          </button>
        </div>
      </div>
    </header>
  )
}
