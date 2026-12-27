import { cn } from '../utils/format.js'

export function BrandMark({ size = 32 }) {
  return (
    <img
      src="/images/krikbuzz-logo.jpeg"
      alt=""
      className="w-auto shrink-0 object-contain"
      style={{ height: size }}
    />
  )
}

export function Logo({ size = 'md', className }) {
  const isLarge = size === 'lg'

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandMark />
      <span className="inline-flex items-baseline gap-1 leading-none">
        <span
          className={cn(
            'font-display font-extrabold tracking-tight text-foreground',
            isLarge ? 'text-2xl' : 'text-lg',
          )}
        >
          Krikbuzz
        </span>
        <span className="font-display text-sm font-bold text-primary">
          Live
        </span>
      </span>
    </span>
  )
}
