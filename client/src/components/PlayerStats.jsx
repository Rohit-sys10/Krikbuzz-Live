import { ClipboardList } from 'lucide-react'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { demoMatch } from '../data/demoMatch.js'

const headCell =
  'px-1.5 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted sm:px-2'
const bodyCell = 'border-t border-line px-1.5 py-2.5 tabular-nums sm:px-2'

export function PlayerStats({ className }) {
  const { playerStats, battingTeam, bowlingTeam, firstInnings } = demoMatch

  return (
    <SectionCard
      id="scorecard"
      title="Scorecard"
      icon={ClipboardList}
      className={className}
      action={<StatusBadge>Static preview</StatusBadge>}
    >
      <div className="space-y-5">
        <div>
          <h3 className="mb-2 text-sm font-semibold">
            Batting <span className="font-normal text-muted">· {battingTeam.name}</span>
          </h3>
          <table className="w-full border-collapse text-left text-[12px] sm:text-[13px]">
            <caption className="sr-only">
              Batting figures for {battingTeam.name} in the static demo match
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
              {playerStats.batting.map((player) => (
                <tr key={player.name}>
                  <th scope="row" className={`${bodyCell} text-left font-semibold`}>
                    <span className="block leading-tight">{player.name}</span>
                    <span className="block text-[11px] font-normal text-muted">{player.status}</span>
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
          <p className="mt-2 text-xs text-muted">
            Extras <span className="font-semibold tabular-nums text-foreground">{playerStats.extras.total}</span>{' '}
            ({playerStats.extras.breakdown})
          </p>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">
            Bowling <span className="font-normal text-muted">· {bowlingTeam.name}</span>
          </h3>
          <table className="w-full border-collapse text-left text-[12px] sm:text-[13px]">
            <caption className="sr-only">
              Bowling figures for {bowlingTeam.name} in the static demo match
            </caption>
            <thead>
              <tr>
                <th scope="col" className={headCell}>Bowler</th>
                <th scope="col" className={`${headCell} text-right`}>O</th>
                <th scope="col" className={`${headCell} text-right`}>M</th>
                <th scope="col" className={`${headCell} text-right`}>R</th>
                <th scope="col" className={`${headCell} text-right`}>W</th>
                <th scope="col" className={`${headCell} text-right`}>Econ</th>
              </tr>
            </thead>
            <tbody>
              {playerStats.bowling.map((player) => (
                <tr key={player.name}>
                  <th scope="row" className={`${bodyCell} text-left font-semibold`}>
                    {player.name}
                  </th>
                  <td className={`${bodyCell} text-right text-muted`}>{player.overs}</td>
                  <td className={`${bodyCell} text-right text-muted`}>{player.maidens}</td>
                  <td className={`${bodyCell} text-right text-muted`}>{player.runs}</td>
                  <td className={`${bodyCell} text-right font-bold`}>{player.wickets}</td>
                  <td className={`${bodyCell} text-right text-muted`}>{player.economy}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            <span className="font-semibold text-foreground">Fall of wickets: </span>
            {playerStats.fallOfWickets.join(' · ')}
          </p>
        </div>

        <div className="surface-tile p-3.5 sm:p-4">
          <p className="eyebrow">First innings</p>
          <p className="mt-1.5 font-display text-base font-bold tabular-nums">
            {firstInnings.teamName} {firstInnings.runs}/{firstInnings.wickets}{' '}
            <span className="text-sm font-medium text-muted">({firstInnings.overs} overs)</span>
          </p>
          <div className="mt-2.5 grid gap-1.5 text-xs text-muted sm:grid-cols-2">
            <p>
              <span className="font-semibold text-foreground">Top score: </span>
              {firstInnings.topScorers
                .map((player) => `${player.name} ${player.runs} (${player.balls})`)
                .join(' · ')}
            </p>
            <p>
              <span className="font-semibold text-foreground">Best bowling: </span>
              {firstInnings.bestBowling
                .map((player) => `${player.name} ${player.wickets}/${player.runs} (${player.overs} ov)`)
                .join(' · ')}
            </p>
          </div>
        </div>
      </div>
    </SectionCard>
  )
}
