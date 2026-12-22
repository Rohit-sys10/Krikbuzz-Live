import { Activity, MessageSquare, Sparkles, Target, Trophy } from 'lucide-react'
import { cn } from '../utils/format.js'

const ITEMS = [
  { key: 'live-match', label: 'Match', icon: Activity, action: { type: 'navigate', id: 'live-match' } },
  { key: 'predictions', label: 'Predict', icon: Target, action: { type: 'navigate', id: 'predictions' } },
  { key: 'chat', label: 'Fan Chat', icon: MessageSquare, action: { type: 'interaction', tab: 'chat' } },
  { key: 'ask', label: 'Ask', icon: Sparkles, action: { type: 'interaction', tab: 'ask' } },
  { key: 'leaderboard', label: 'Ranks', icon: Trophy, action: { type: 'navigate', id: 'leaderboard' } },
]

export function MobileNavigation({ activeKey, onNavigate, onOpenInteraction }) {
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {ITEMS.map((item) => {
          const Icon = item.icon
          const isActive = activeKey === item.key
          return (
            <li key={item.key}>
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() =>
                  item.action.type === 'interaction'
                    ? onOpenInteraction(item.action.tab)
                    : onNavigate(item.action.id)
                }
                className={cn(
                  'flex min-h-16 w-full flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold transition-colors',
                  isActive ? 'text-primary' : 'text-muted hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'inline-flex h-7 w-10 items-center justify-center rounded-full transition-colors',
                    isActive && 'bg-primary/15',
                  )}
                >
                  <Icon size={18} aria-hidden="true" />
                </span>
                {item.label}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
