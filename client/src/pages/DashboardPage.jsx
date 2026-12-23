import { useCallback, useState } from 'react'
import { AdminControls } from '../components/AdminControls.jsx'
import { CommentaryFeed } from '../components/CommentaryFeed.jsx'
import { InteractionPanel } from '../components/InteractionPanel.jsx'
import { MatchStatusBar } from '../components/MatchStatusBar.jsx'
import { MiniLeaderboard } from '../components/MiniLeaderboard.jsx'
import { PlayerStats } from '../components/PlayerStats.jsx'
import { PredictionCard } from '../components/PredictionCard.jsx'
import { Scoreboard } from '../components/Scoreboard.jsx'
import { DashboardLayout } from '../layouts/DashboardLayout.jsx'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { scrollToSection } from '../utils/format.js'

export function DashboardPage() {
  const user = useAuthStore((state) => state.user)
  const match = useMatchStore((state) => state.currentMatch)
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const [activeNav, setActiveNav] = useState('live-match')
  const [interaction, setInteraction] = useState({ tab: 'chat', collapsed: false })

  const handleNavigate = useCallback((id) => {
    setActiveNav(id)
    scrollToSection(id)
  }, [])

  const handleOpenInteraction = useCallback((tab) => {
    setInteraction({ tab, collapsed: false })
    setActiveNav(tab)
    // Wait one frame so an expanded panel is laid out before scrolling to it.
    requestAnimationFrame(() => scrollToSection('interaction'))
  }, [])

  const handleTabChange = useCallback((tab) => {
    setInteraction((previous) => ({ ...previous, tab }))
    setActiveNav(tab)
  }, [])

  const handleToggleCollapsed = useCallback(() => {
    setInteraction((previous) => ({ ...previous, collapsed: !previous.collapsed }))
  }, [])

  return (
    <DashboardLayout
      activeNav={activeNav}
      onNavigate={handleNavigate}
      onOpenInteraction={handleOpenInteraction}
    >
      <h1 className="sr-only">Krikbuzz Live match centre.</h1>

      <div className="grid min-w-0 grid-cols-1 items-stretch gap-4 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:gap-5">
        <MatchStatusBar className="order-1 lg:order-none lg:col-span-2 lg:row-start-1" />

        {match ? (
          <>
            <Scoreboard className="order-2 min-w-0 lg:order-none lg:col-start-1 lg:row-start-2" />

            <PredictionCard className="order-3 min-w-0 lg:order-none lg:col-start-2 lg:row-start-2" />

            <PlayerStats className="order-4 min-w-0 lg:order-none lg:col-start-1 lg:row-start-3" />

            <MiniLeaderboard className="order-5 min-w-0 lg:order-none lg:col-start-2 lg:row-start-3" />

            <CommentaryFeed className="order-6 min-w-0 lg:order-none lg:col-start-1 lg:row-start-4" />

            <InteractionPanel
              className="order-7 min-w-0 lg:order-none lg:col-start-2 lg:row-start-4"
              activeTab={interaction.tab}
              onTabChange={handleTabChange}
              collapsed={interaction.collapsed}
              onToggleCollapsed={handleToggleCollapsed}
            />

            {user?.role === 'admin' && (
              <AdminControls className="order-8 min-w-0 lg:order-none lg:col-span-2 lg:row-start-5" user={user} />
            )}
          </>
        ) : (
          <div className="card p-5 text-sm text-muted lg:col-span-2" role="status">
            {syncStatus === 'error'
              ? 'The match could not be loaded. No sample scores are being displayed.'
              : 'Loading the current match snapshot…'}
          </div>
        )}
      </div>

      <p className="mt-8 text-center text-xs leading-relaxed text-muted">
        Match scores refresh every 2.5 seconds from the match service. WebSocket synchronization is a future integration.
      </p>
    </DashboardLayout>
  )
}
