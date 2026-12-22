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
import { scrollToSection } from '../utils/format.js'

export function DashboardPage() {
  const user = useAuthStore((state) => state.user)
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
      <h1 className="sr-only">Krikbuzz Live match dashboard. Match data is a static demonstration preview.</h1>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:items-start lg:gap-5">
        <MatchStatusBar className="order-1 lg:order-none lg:col-span-2 lg:row-start-1" />

        <PredictionCard className="order-2 lg:order-none lg:col-start-1 lg:row-start-5" />

        <Scoreboard className="order-3 lg:order-none lg:col-start-1 lg:row-start-2" />

        <PlayerStats className="order-4 lg:order-none lg:col-start-1 lg:row-start-3" />

        {/* Wrapper stretches across rows 2-4 so the sticky panel inside stays
            constrained to its column and never overlaps the next section. */}
        <div className="order-5 lg:order-none lg:col-start-2 lg:row-span-3 lg:row-start-2 lg:self-stretch">
          <InteractionPanel
            activeTab={interaction.tab}
            onTabChange={handleTabChange}
            collapsed={interaction.collapsed}
            onToggleCollapsed={handleToggleCollapsed}
          />
        </div>

        <CommentaryFeed className="order-6 lg:order-none lg:col-start-1 lg:row-start-4" />

        <MiniLeaderboard
          className="order-7 lg:order-none lg:col-start-2 lg:row-start-5"
          currentUser={user}
        />

        {user?.role === 'admin' && (
          <AdminControls className="order-8 lg:order-none lg:col-span-2 lg:row-start-6" user={user} />
        )}
      </div>

      <p className="mt-8 text-center text-xs leading-relaxed text-muted">
        Krikbuzz Live foundation build · Every match figure on this page is static preview data, not
        a live feed.
      </p>
    </DashboardLayout>
  )
}
