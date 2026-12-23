import { useState } from 'react'
import { Play, ShieldCheck } from 'lucide-react'
import { simulateDelivery } from '../services/matchApi.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getApiErrorMessage } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

export function AdminControls({ user, className }) {
  const match = useMatchStore((state) => state.currentMatch)
  const applySnapshot = useMatchStore((state) => state.applySnapshot)
  const applyBalls = useMatchStore((state) => state.applyBalls)
  const [isSimulating, setIsSimulating] = useState(false)
  const [error, setError] = useState('')

  if (user?.role !== 'admin') return null

  async function handleSimulate() {
    if (!match || isSimulating) return
    setIsSimulating(true)
    setError('')
    try {
      const result = await simulateDelivery(match.matchId)
      applySnapshot(result.scoreboard)
      applyBalls([result.event])
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
    } finally {
      setIsSimulating(false)
    }
  }

  return (
    <SectionCard
      id="admin"
      title="Administrator Controls"
      icon={ShieldCheck}
      className={className}
      action={<StatusBadge tone="neutral">Admin only</StatusBadge>}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
        <span
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary"
          aria-hidden="true"
        >
          <Play size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-relaxed text-foreground/95">
            Signed in as an administrator ({user.email}). A controlled delivery uses the same server-side
            simulator queue and transaction path as automatic simulation.
          </p>
          {match ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusBadge tone="neutral">Match ID: {match.matchId}</StatusBadge>
              <StatusBadge tone="neutral">Cycle: {match.cycle}</StatusBadge>
              <StatusBadge tone="neutral">Latest sequence: {match.lastSeq}</StatusBadge>
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted">Waiting for the match snapshot.</p>
          )}
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={handleSimulate}
            disabled={!match || isSimulating}
            aria-busy={isSimulating}
          >
            {isSimulating ? 'Simulating…' : 'Simulate one delivery'}
          </button>
          {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
        </div>
      </div>
    </SectionCard>
  )
}
