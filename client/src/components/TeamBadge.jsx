const TEAM_ART = new Map([
  ['AUR', '/images/aurora-falcons-logo.jpeg'],
  ['CND', '/images/cinder-waves-logo.jpeg'],
])

export function TeamBadge({ team, compact = false, showCode = false, decorative = true }) {
  const src = TEAM_ART.get(team?.shortName)
  if (!src) return null

  const size = compact ? 24 : 32

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <img
        src={src}
        alt={decorative ? '' : team.name}
        width={size}
        height={size}
        className={compact ? 'size-6 object-contain' : 'size-8 object-contain'}
      />
      {showCode && (
        <span className="hidden text-xs font-semibold text-muted sm:inline" aria-hidden="true">
          {team.shortName}
        </span>
      )}
    </span>
  )
}
