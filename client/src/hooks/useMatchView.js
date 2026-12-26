import { useMemo } from 'react'
import { useMatchStore } from '../stores/matchStore.js'
import { createMatchView } from '../utils/matchView.js'

export function useMatchView({ includeDeliveries = false } = {}) {
  const match = useMatchStore((state) => state.currentMatch)
  const balls = useMatchStore((state) => includeDeliveries ? state.recentBalls : undefined)
  return useMemo(() => createMatchView(match, balls), [match, balls])
}
