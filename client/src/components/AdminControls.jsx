import { useEffect, useRef, useState } from 'react'
import { Pause, Play, ShieldCheck } from 'lucide-react'
import {
  fetchMatches,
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
  const [operation, setOperation] = useState(null)
  const inFlight = useRef(false)
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!match) return undefined
    const previous = useMatchStore.getState().simulatorStatus
    fetchSimulatorStatus(match.matchId)
      .then((status) => {
        if (active && useMatchStore.getState().simulatorStatus === previous) setSimulatorStatus(status)
      })
      .catch((requestError) => {
        if (active) setError(getApiErrorMessage(requestError))
      })
    return () => {
      active = false
    }
  }, [match?.matchId, setSimulatorStatus])

  if (user?.role !== 'admin') return null

  const controlsBusy = Boolean(operation || simulatorStatus?.controlPending || needsRefresh)
  const canSimulate = Boolean(simulatorStatus && (simulatorStatus.paused || !simulatorStatus.enabled))

  async function reconcile() {
    const previous = useMatchStore.getState().simulatorStatus
    const status = await fetchSimulatorStatus(match.matchId)
    const latest = useMatchStore.getState().simulatorStatus
    if (latest === previous) setSimulatorStatus(status)
    if (status.controlPending || (latest !== previous && latest?.controlPending)) return
    const matches = await fetchMatches()
    const snapshot = matches.find((candidate) => candidate.matchId === match.matchId)
    if (!snapshot) throw new Error('The match score is unavailable.')
    applySnapshot(snapshot)
    setNeedsRefresh(false)
    return snapshot
  }

  async function handleOperation(action) {
    if (!match || inFlight.current || (action !== 'refresh' &&
      (controlsBusy || !simulatorStatus?.manualControlsEnabled || (action === 'simulate' && !canSimulate)))) return
    inFlight.current = true
    setOperation(action)
    setError('')
    setNotice('')
    try {
      if (action === 'refresh') {
        await reconcile()
      } else if (action === 'simulate') {
        const result = await simulateDelivery(match.matchId)
        applySnapshot(result.scoreboard)
        applyLiveBallEvent({ ...result.event, type: 'ball', scoreboard: result.scoreboard })
        setNotice(`Delivery ${result.event.seq} added.`)
      } else {
        const execute = action === 'pause' ? pauseSimulator : resumeSimulator
        const status = await execute(match.matchId)
        setSimulatorStatus(status)
        setNotice(status.paused ? 'Simulator paused.' : 'Simulator resumed.')
      }
    } catch (requestError) {
      setError(getApiErrorMessage(requestError))
      setNeedsRefresh(true)
      if (action !== 'refresh') {
        try {
          const snapshot = await reconcile()
          if (action === 'simulate' && snapshot?.lastSeq > match.lastSeq) {
            setNotice(`Score updated to delivery ${snapshot.lastSeq}. Check it before simulating again.`)
          }
        } catch { /* Keep controls locked until the next status check. */ }
      }
    } finally {
      inFlight.current = false
      setOperation(null)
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
            <StatusBadge
              tone={simulatorStatus.paused ? 'warning' : simulatorStatus.running ? 'primary' : 'neutral'}
              title={simulatorStatus.paused ? simulatorStatus.pauseReason : undefined}
            >
              {simulatorStatus.controlPending
                ? 'Updating'
                : simulatorStatus.paused
                  ? 'Paused'
                  : simulatorStatus.running
                    ? 'Running'
                    : simulatorStatus.enabled ? 'Pause unconfirmed' : 'Manual'}
            </StatusBadge>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
        <div className="min-w-0 flex-1">
          {simulatorStatus && (
            <p className="text-sm text-muted">
              {simulatorStatus.controlPending
                ? 'Updating simulator…'
                : simulatorStatus.paused
                  ? simulatorStatus.manualControlsEnabled
                    ? 'Simulation paused. Resume or simulate one delivery.'
                    : 'Simulation paused.'
                  : simulatorStatus.running
                    ? 'Automatic simulation is running.'
                    : simulatorStatus.enabled ? 'Waiting for simulator status.' : 'Automatic simulation is off.'}
            </p>
          )}
          {match ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusBadge tone="neutral">Match ID: {match.matchId}</StatusBadge>
              <StatusBadge tone="neutral">Cycle: {match.cycle}</StatusBadge>
              <StatusBadge tone="neutral">Latest sequence: {match.lastSeq}</StatusBadge>
            </div>
          ) : (
            <p className="mt-3 text-xs text-muted">Waiting for match data.</p>
          )}
          {simulatorStatus?.manualControlsEnabled ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {simulatorStatus.enabled && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleOperation(simulatorStatus.paused ? 'resume' : 'pause')}
                  disabled={!match || controlsBusy}
                  aria-busy={operation === 'pause' || operation === 'resume'}
                >
                  {simulatorStatus.paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
                  {operation === 'pause' || operation === 'resume' ? 'Updating…' : simulatorStatus.paused ? 'Resume simulator' : 'Pause simulator'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleOperation('simulate')}
                disabled={!match || controlsBusy || !canSimulate}
                aria-busy={operation === 'simulate'}
              >
                {operation === 'simulate' ? 'Simulating…' : 'Simulate one delivery'}
              </button>
            </div>
          ) : simulatorStatus ? (
            <p className="mt-4 text-sm text-muted">
              Simulator controls are unavailable.
            </p>
          ) : null}
          {needsRefresh && (
            <button type="button" className="btn btn-secondary mt-3"
              disabled={!match || Boolean(operation)} onClick={() => handleOperation('refresh')}>
              Refresh simulator status
            </button>
          )}
          {notice && <p className="mt-3 text-sm text-muted" role="status">{notice}</p>}
          {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
        </div>
      </div>
    </SectionCard>
  )
}
