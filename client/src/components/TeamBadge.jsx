import { cn } from '../utils/format.js'

const SIZES = {
  sm: 'h-8 w-8 text-[10px] rounded-lg',
  md: 'h-11 w-11 text-xs rounded-xl',
  lg: 'h-12 w-12 text-sm rounded-xl',
}

export function TeamBadge({ shortName, tone = 'primary', size = 'md', className }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center border border-line bg-surface-2 font-display font-extrabold tracking-wide',
        SIZES[size] ?? SIZES.md,
        tone === 'warning' ? 'text-warning' : 'text-primary',
        className,
      )}
      aria-hidden="true"
    >
      {shortName}
    </span>
  )
}
