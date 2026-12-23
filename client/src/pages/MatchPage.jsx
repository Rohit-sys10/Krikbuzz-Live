import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { LiveScoreboard } from '../components/LiveScoreboard.jsx'
import { BallFeed } from '../components/BallFeed.jsx'
import { useAuthStore } from '../stores/authStore.js'
import { fetchBallsAfter, fetchMatches, simulateDelivery } from '../services/matchApi.js'
import { getApiErrorMessage } from '../utils/format.js'

const FEED_LIMIT = 60
const POLL_INTERVAL_MS = 2500

function snapshotIsAtLeast(next, current) {
  if (!current || next.matchId !== current.matchId) return true
  return (
    next.cycle > current.cycle ||
    (next.cycle === current.cycle && next.lastSeq >= current.lastSeq)
  )
}

export function MatchPage() {
  const { matchId = 'demo' } = useParams()
  const selectedMatchId = matchId.toLowerCase()
  const user = useAuthStore((state) => state.user)
  const [matches, setMatches] = useState([])
  const [match, setMatch] = useState(null)
  const [balls, setBalls] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [simulationError, setSimulationError] = useState('')
  const [isSimulating, setIsSimulating] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const feedCursor = useRef(null)

  const mergeBalls = useCallback((incoming, observedSeq = 0) => {
    const sequences = incoming
      .filter((ball) => ball.matchId === selectedMatchId)
      .map((ball) => ball.seq)
    feedCursor.current = Math.max(feedCursor.current ?? 0, observedSeq, ...sequences)

    setBalls((current) => {
      const bySequence = new Map(current.map((ball) => [`${ball.matchId}:${ball.seq}`, ball]))
      for (const ball of incoming) {
        if (ball.matchId === selectedMatchId) {
          bySequence.set(`${ball.matchId}:${ball.seq}`, ball)
        }
      }
      return [...bySequence.values()]
        .sort((left, right) => left.seq - right.seq)
        .slice(-FEED_LIMIT)
    })
  }, [selectedMatchId])

  useEffect(() => {
    let active = true
    let timer
    const controller = new AbortController()
    feedCursor.current = null
    setMatch(null)
    setMatches([])
    setBalls([])
    setError('')
    setSimulationError('')
    setLoading(true)

    function acceptSnapshot(snapshot) {
      if (!snapshot) return
      setMatch((current) => (snapshotIsAtLeast(snapshot, current) ? snapshot : current))
    }

    async function poll() {
      try {
        const availableMatches = await fetchMatches({ signal: controller.signal })
        if (!active) return
        setMatches(availableMatches)
        if (availableMatches.length === 0) {
          setMatch(null)
          setError('')
          return
        }

        const snapshot = availableMatches.find((item) => item.matchId === selectedMatchId)
        if (!snapshot) {
          throw new Error(`Match "${selectedMatchId}" was not found.`)
        }
        acceptSnapshot(snapshot)

        const currentCursor = feedCursor.current
        const since = currentCursor === null
          ? Math.max(0, snapshot.lastSeq - FEED_LIMIT)
          : currentCursor
        const incoming = await fetchBallsAfter(selectedMatchId, since, {
          signal: controller.signal,
        })
        if (!active) return
        mergeBalls(incoming, currentCursor === null ? snapshot.lastSeq : 0)

        const newestEventSeq = incoming.reduce((highest, ball) => Math.max(highest, ball.seq), 0)
        if (newestEventSeq > snapshot.lastSeq) {
          const refreshedMatches = await fetchMatches({ signal: controller.signal })
          if (!active) return
          setMatches(refreshedMatches)
          acceptSnapshot(refreshedMatches.find((item) => item.matchId === selectedMatchId))
        }
        setError('')
      } catch (requestError) {
        if (active && requestError?.code !== 'ERR_CANCELED') {
          setError(
            requestError?.message?.includes('was not found')
              ? requestError.message
              : getApiErrorMessage(requestError),
          )
        }
      } finally {
        if (active) {
          setLoading(false)
          timer = setTimeout(() => void poll(), POLL_INTERVAL_MS)
        }
      }
    }

    void poll()
    return () => {
      active = false
      controller.abort()
      clearTimeout(timer)
    }
  }, [mergeBalls, retryKey, selectedMatchId])

  async function handleSimulate() {
    setIsSimulating(true)
    setSimulationError('')
    try {
      const result = await simulateDelivery(selectedMatchId)
      acceptSimulation(result)
      setRetryKey((current) => current + 1)
    } catch (requestError) {
      setSimulationError(getApiErrorMessage(requestError))
    } finally {
      setIsSimulating(false)
    }
  }

  function acceptSimulation(result) {
    if (result.scoreboard) {
      setMatch((current) => (
        snapshotIsAtLeast(result.scoreboard, current) ? result.scoreboard : current
      ))
    }
    if (result.event) mergeBalls([result.event])
  }

  const listedMatch = matches.find((item) => item.matchId === selectedMatchId)

  return (
    <div className="min-h-svh">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/matches/demo" className="font-display text-lg font-extrabold text-primary">
            Krikbuzz Live
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-3 text-sm">
            {user ? (
              <Link className="btn btn-secondary h-10 px-3" to="/dashboard">Dashboard</Link>
            ) : (
              <Link className="btn btn-secondary h-10 px-3" to="/login">Sign in</Link>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Match centre</p>
            <h1 className="mt-1 font-display text-2xl font-extrabold sm:text-3xl">
              {match ? `${match.teams.find((team) => team.id === match.battingTeam)?.name ?? 'Live match'}` : 'Live match'}
            </h1>
          </div>
          {matches.length > 1 && (
            <nav aria-label="Available matches" className="flex flex-wrap gap-2">
              {matches.map((item) => (
                <Link
                  key={item.matchId}
                  to={`/matches/${encodeURIComponent(item.matchId)}`}
                  aria-current={item.matchId === selectedMatchId ? 'page' : undefined}
                  className="btn btn-secondary h-10 px-3"
                >
                  {item.teams.map((team) => team.shortName).join(' vs ')}
                </Link>
              ))}
            </nav>
          )}
        </div>

        {loading && !match && (
          <p className="card mb-4 p-4 text-sm text-muted" role="status">Loading match…</p>
        )}
        {error && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm" role="alert">
            <p>{error}</p>
            <button type="button" className="btn btn-secondary h-10" onClick={() => setRetryKey((value) => value + 1)}>
              Retry
            </button>
          </div>
        )}

        {match && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted" role="status">
                {loading ? 'Refreshing score…' : `Updates every ${POLL_INTERVAL_MS / 1000} seconds`}
              </p>
              {user?.role === 'admin' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSimulate}
                  disabled={isSimulating}
                  aria-busy={isSimulating}
                >
                  {isSimulating ? 'Simulating…' : 'Simulate one delivery'}
                </button>
              )}
            </div>
            {simulationError && <p className="mb-4 text-sm text-danger" role="alert">{simulationError}</p>}
            <div className="grid gap-4">
              <LiveScoreboard match={match} />
              <BallFeed balls={balls} />
            </div>
          </>
        )}

        {!loading && !error && !match && listedMatch === undefined && matches.length === 0 && (
          <p className="card p-4 text-sm text-muted" role="status">No matches are currently available.</p>
        )}
      </main>
    </div>
  )
}
