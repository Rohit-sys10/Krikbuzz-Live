import { ClipboardList } from 'lucide-react'
import { useMatchView } from '../hooks/useMatchView.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

const headCell =
  'px-1.5 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted sm:px-2'
const bodyCell = 'border-t border-line px-1.5 py-2.5 tabular-nums sm:px-2'

export function PlayerStats({ className }) {
  const view = useMatchView()
  if (!view) return null

  return (
    <SectionCard
      id="scorecard"
      title="Scorecard"
      icon={ClipboardList}
      className={className}
      action={<StatusBadge tone="neutral">{view.inningsLabel}</StatusBadge>}
    >
      <div className="space-y-5">
        <div>
          <h3 className="mb-2 text-sm font-semibold">
            Batting <span className="font-normal text-muted">· {view.battingTeam?.name ?? '—'}</span>
          </h3>
          {view.battingRows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-3 text-sm text-muted" role="status">
              No batting figures recorded in this innings yet.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-[12px] sm:text-[13px]">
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
                      <span className="block leading-tight">{player.name}</span>
                      {player.atCrease && (
                        <span className="block text-[11px] font-normal text-muted">
                          {player.onStrike ? 'Striker · not out' : 'At crease · not out'}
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

        <div>
          <h3 className="mb-2 text-sm font-semibold">
            Bowling <span className="font-normal text-muted">· {view.bowlingTeam?.name ?? '—'}</span>
          </h3>
          {view.bowlingRows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-3 text-sm text-muted" role="status">
              No bowling figures recorded in this innings yet.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-[12px] sm:text-[13px]">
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
                      {player.name}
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
