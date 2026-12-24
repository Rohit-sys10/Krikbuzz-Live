import { useEffect, useRef, useState } from 'react'
import { Pause, Play, ShieldCheck } from 'lucide-react'
import {
  fetchSimulatorStatus,
  pauseSimulator,
  resumeSimulator,
  simulateDelivery,
} from '../services/matchApi.js'
import { useMatchStore } from '../stores/matchStore.js'
import { getApiErrorMessage } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'

export function AdminControls({ user, className }) {
  const match = useMatchStore((state) => state.currentMatch)
  const simulatorStatus = useMatchStore((state) => state.simulatorStatus)
  const setSimulatorStatus = useMatchStore((state) => state.setSimulatorStatus)
  const applySnapshot = useMatchStore((state) => state.applySnapshot)
  const applyLiveBallEvent = useMatchStore((state) => state.applyLiveBallEvent)
  const [isSimulating, setIsSimulating] = useState(false)
  const manualSimulationInFlight = useRef(false)
  const [isToggling, setIsToggling] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!match) return undefined
    fetchSimulatorStatus(match.matchId)
      .then((status) => {
        if (active) setSimulatorStatus(status)
      })
      .catch((requestError) => {
        if (active) setError(getApiErrorMessage(requestError))
      })
    return () => {
      active = false
    }
  }, [match?.matchId, setSimulatorStatus])

  if (user?.role !== 'admin') return null

  async function handleToggleSimulator() {
    if (!match || isToggling || !simulatorStatus?.manualControlsEnabled) return
    setIsToggling(true)
    setError('')
    try {
      const nextStatus = simulatorStatus.paused
        ? await resumeSimulator(match.matchId)
        : await pauseSimulator(match.matchId)
      setSimulatorStatus(nextStatus)
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
    } finally {
      setIsToggling(false)
    }
  }

  async function handleSimulate() {
    if (!match || isSimulating || manualSimulationInFlight.current || !simulatorStatus?.manualControlsEnabled) return
    manualSimulationInFlight.current = true
    setIsSimulating(true)
    setError('')
    try {
      const result = await simulateDelivery(match.matchId)
      applySnapshot(result.scoreboard)
      applyLiveBallEvent({ ...result.event, type: 'ball', scoreboard: result.scoreboard })
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
    } finally {
      manualSimulationInFlight.current = false
      setIsSimulating(false)
    }
  }

  return (
    <SectionCard
      id="admin"
      title="Administrator Controls"
      icon={ShieldCheck}
      className={className}
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {simulatorStatus && (
            <StatusBadge tone={simulatorStatus.paused ? 'warning' : simulatorStatus.running ? 'primary' : 'neutral'}>
              {simulatorStatus.paused
                ? `Paused · ${simulatorStatus.pauseReason}`
                : simulatorStatus.running
                  ? 'Running'
                  : 'Automatic simulation disabled'}
            </StatusBadge>
          )}
          <StatusBadge tone="neutral">Admin only</StatusBadge>
        </div>
      }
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
            Signed in as an administrator ({user.email}). A controlled delivery uses the same
            server-side simulator queue and transaction path.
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
          {simulatorStatus?.manualControlsEnabled ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {simulatorStatus.enabled && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleToggleSimulator}
                  disabled={!match || isToggling}
                  aria-busy={isToggling}
                >
                  {simulatorStatus.paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
                  {isToggling ? 'Updating…' : simulatorStatus.paused ? 'Resume simulator' : 'Pause simulator'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSimulate}
                disabled={!match || isSimulating}
                aria-busy={isSimulating}
              >
                {isSimulating ? 'Simulating…' : 'Simulate one delivery'}
              </button>
            </div>
          ) : simulatorStatus ? (
            <p className="mt-4 text-sm text-muted">
              Manual simulator controls are disabled by the server configuration.
            </p>
          ) : null}
          {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
        </div>
      </div>
    </SectionCard>
  )
}
