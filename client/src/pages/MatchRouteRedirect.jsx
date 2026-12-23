import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMatchStore } from '../stores/matchStore.js'

export function MatchRouteRedirect() {
  const { matchId = 'demo' } = useParams()
  const navigate = useNavigate()
  const setActiveMatchId = useMatchStore((state) => state.setActiveMatchId)

  useEffect(() => {
    setActiveMatchId(matchId)
    navigate('/dashboard', { replace: true })
  }, [matchId, navigate, setActiveMatchId])

  return <p className="p-6 text-center text-sm text-muted" role="status">Opening the match centre…</p>
}
