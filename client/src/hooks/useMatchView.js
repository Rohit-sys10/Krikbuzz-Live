import { useMemo } from 'react'
import { useMatchStore } from '../stores/matchStore.js'
import { createMatchView } from '../utils/matchView.js'

export function useMatchView() {
  const match = useMatchStore((state) => state.currentMatch)
  const balls = useMatchStore((state) => state.recentBalls)
  return useMemo(() => createMatchView(match, balls), [match, balls])
}
