import { ClipboardList } from 'lucide-react'
import { useMatchView } from '../hooks/useMatchView.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { TeamBadge } from './TeamBadge.jsx'

const headCell =
  'bg-surface-2 px-1.5 py-1.5 text-xs font-semibold text-foreground/85 sm:px-2.5 lg:py-2'
const bodyCell = 'border-t border-line/75 px-1.5 py-1.5 tabular-nums sm:px-2.5 lg:py-2.5'

export function PlayerStats({ className }) {
  const view = useMatchView()
  if (!view) return null

  return (
    <SectionCard
      id="scorecard"
      title="Scorecard"
      icon={ClipboardList}
      className={className}
      bodyClassName="lg:flex lg:flex-col"
      action={<StatusBadge tone="neutral">{view.inningsLabel}</StatusBadge>}
    >
      <div
        className="min-w-0 space-y-4 overflow-x-auto lg:flex lg:max-h-[min(54dvh,29rem)] lg:grow lg:flex-col lg:gap-4 lg:space-y-0 lg:overflow-y-auto"
        role="region"
        aria-label="Batting and bowling scorecards"
        tabIndex={0}
      >
        <div className="lg:flex lg:grow lg:flex-col">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <TeamBadge team={view.battingTeam} showCode />
            <span>Batting <span className="font-normal text-muted">· {view.battingTeam?.name ?? '—'}</span></span>
          </h3>
          {view.battingRows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-3 text-sm text-muted lg:flex lg:grow lg:items-center" role="status">
              No batting figures yet.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-xs sm:text-[13px] [overflow-wrap:anywhere] lg:grow lg:[&>thead]:h-8">
              <caption className="sr-only">
                Batting figures for {view.battingTeam?.name ?? 'the batting team'} in {view.inningsLabel}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={headCell}>Batter</th>
                  <th scope="col" className={`${headCell} text-right`}>R</th>
                  <th scope="col" className={`${headCell} text-right`}>B</th>
                  <th scope="col" className={`${headCell} text-right`}>4s</th>
                  <th scope="col" className={`${headCell} text-right`}>6s</th>
                  <th scope="col" className={`${headCell} text-right`}>SR</th>
                </tr>
              </thead>
              <tbody>
                {view.battingRows.map((player) => (
                  <tr key={player.id}>
                    <th scope="row" className={`${bodyCell} text-left font-semibold`}>
                      <span className={player.onStrike ? 'block leading-tight text-primary' : 'block leading-tight'}>{player.name}</span>
                      {player.atCrease && (
                        <span className="block text-[11px] font-medium text-muted">
                          {player.onStrike ? 'On strike' : 'At the crease'}
                        </span>
                      )}
                    </th>
                    <td className={`${bodyCell} text-right font-bold`}>{player.runs}</td>
                    <td className={`${bodyCell} text-right text-muted`}>{player.balls}</td>
                    <td className={`${bodyCell} text-right text-muted`}>{player.fours}</td>
                    <td className={`${bodyCell} text-right text-muted`}>{player.sixes}</td>
                    <td className={`${bodyCell} text-right text-muted`}>{player.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="lg:flex lg:grow lg:flex-col">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <TeamBadge team={view.bowlingTeam} showCode />
            <span>Bowling <span className="font-normal text-muted">· {view.bowlingTeam?.name ?? '—'}</span></span>
          </h3>
          {view.bowlingRows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-3 text-sm text-muted lg:flex lg:grow lg:items-center" role="status">
              No bowling figures yet.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-xs sm:text-[13px] [overflow-wrap:anywhere] lg:grow lg:[&>thead]:h-8">
              <caption className="sr-only">
                Bowling figures for {view.bowlingTeam?.name ?? 'the bowling team'} in {view.inningsLabel}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className={headCell}>Bowler</th>
                  <th scope="col" className={`${headCell} text-right`}>O</th>
                  <th scope="col" className={`${headCell} text-right`}>R</th>
                  <th scope="col" className={`${headCell} text-right`}>W</th>
                  <th scope="col" className={`${headCell} text-right`}>Econ</th>
                </tr>
              </thead>
              <tbody>
                {view.bowlingRows.map((player) => (
                  <tr key={player.id}>
                    <th scope="row" className={`${bodyCell} text-left font-semibold`}>
                      <span className="block leading-tight">{player.name}</span>
                      {view.currentBowler?.id === player.id && <span className="block text-[11px] font-medium text-primary">Bowling now</span>}
                    </th>
                    <td className={`${bodyCell} text-right text-muted`}>{player.overs}</td>
                    <td className={`${bodyCell} text-right text-muted`}>{player.runs}</td>
                    <td className={`${bodyCell} text-right font-bold`}>{player.wickets}</td>
                    <td className={`${bodyCell} text-right text-muted`}>{player.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </SectionCard>
  )
}
