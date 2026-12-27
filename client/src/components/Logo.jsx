import { cn } from '../utils/format.js'

export function BrandMark({ size = 32 }) {
  return (
    <span
      className="inline-flex aspect-[618/588] shrink-0 overflow-hidden rounded-md"
      style={{ height: size }}
    >
      {/* Frame the artwork inside the supplied JPEG's dark margins. */}
      <img
        src="/images/krikbuzz-logo.jpeg"
        alt=""
        width="618"
        height="588"
        className="size-full object-contain [transform:translate(0.6%,-8.7%)_scale(1.96)]"
      />
    </span>
  )
}

export function Logo({ size = 'md', markSize, className }) {
  const isLarge = size === 'lg'

  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandMark size={markSize ?? (isLarge ? 42 : 38)} />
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
