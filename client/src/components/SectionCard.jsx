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
    <section id={id} aria-labelledby={headingId} className={cn('min-w-0 scroll-mt-48 lg:scroll-mt-32 xl:scroll-mt-24', className)}>
      <div className="card min-w-0">
        <div className="card-header">
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon && (
              <span
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-primary"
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
          {action && <div className="flex min-w-0 items-center justify-end gap-2">{action}</div>}
        </div>
        <div className={cn('card-body p-4 sm:p-5', bodyClassName)}>{children}</div>
      </div>
    </section>
  )
}
