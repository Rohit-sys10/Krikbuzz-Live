import { cn } from '../utils/format.js'

const TONES = {
  primary: 'border-primary/30 bg-primary/15 text-primary',
  warning: 'border-warning/30 bg-warning/15 text-warning',
  danger: 'border-danger/30 bg-danger/15 text-danger',
  neutral: 'border-line bg-surface-2 text-muted',
}

const DOTS = {
  primary: 'bg-primary',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-muted',
}

export function StatusBadge({ tone = 'neutral', dot = false, className, children, ...props }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none',
        TONES[tone] ?? TONES.neutral,
        className,
      )}
      {...props}
    >
      {dot && <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOTS[tone] ?? DOTS.neutral)} aria-hidden="true" />}
      {children}
    </span>
  )
}
