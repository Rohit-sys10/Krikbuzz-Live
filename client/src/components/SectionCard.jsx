import { cn } from '../utils/format.js'

/**
 * Shared dashboard section shell: anchor target, accessible heading and the
 * consistent card header used by every feature preview.
 */
export function SectionCard({
  id,
  title,
  icon: Icon,
  eyebrow,
  action,
  className,
  bodyClassName,
  children,
}) {
  const headingId = `${id}-heading`

  return (
    <section id={id} aria-labelledby={headingId} className={cn('h-full min-w-0 scroll-mt-32 lg:scroll-mt-24', className)}>
      <div className="card flex h-full min-w-0 flex-col overflow-hidden">
        <div className="card-header">
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon && (
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary"
                aria-hidden="true"
              >
                <Icon size={16} />
              </span>
            )}
            <div className="min-w-0">
              {eyebrow && <p className="eyebrow">{eyebrow}</p>}
              <h2 id={headingId} className="card-title text-balance">
                {title}
              </h2>
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
        <div className={cn('flex-1 p-4 sm:p-5', bodyClassName)}>{children}</div>
      </div>
    </section>
  )
}
