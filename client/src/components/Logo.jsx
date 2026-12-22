import { Activity } from 'lucide-react'
import { cn } from '../utils/format.js'

export function Logo({ size = 'md', compactOnMobile = false, className }) {
  const isLarge = size === 'lg'

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-xl bg-primary text-background',
          isLarge ? 'h-11 w-11' : 'h-9 w-9',
        )}
        aria-hidden="true"
      >
        <Activity size={isLarge ? 24 : 19} strokeWidth={2.75} />
      </span>
      <span className={cn('items-center gap-1.5 leading-none', compactOnMobile ? 'hidden sm:inline-flex' : 'inline-flex')}>
        <span
          className={cn(
            'font-display font-extrabold tracking-tight text-foreground',
            isLarge ? 'text-2xl' : 'text-lg',
          )}
        >
          Krikbuzz
        </span>
        <span className="rounded-md border border-primary/30 bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-primary">
          Live
        </span>
      </span>
    </span>
  )
}
