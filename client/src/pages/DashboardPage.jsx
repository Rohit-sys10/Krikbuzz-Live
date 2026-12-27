import { useCallback, useState } from 'react'
import { MessagesSquare } from 'lucide-react'
import { AdminControls } from '../components/AdminControls.jsx'
import { CommentaryFeed } from '../components/CommentaryFeed.jsx'
import { AskMatch } from '../components/AskMatch.jsx'
import { FanChat } from '../components/FanChat.jsx'
import { MatchStatusBar } from '../components/MatchStatusBar.jsx'
import { MiniLeaderboard } from '../components/MiniLeaderboard.jsx'
import { PlayerStats } from '../components/PlayerStats.jsx'
import { PredictionCard } from '../components/PredictionCard.jsx'
import { Scoreboard } from '../components/Scoreboard.jsx'
import { SectionCard } from '../components/SectionCard.jsx'
import { DashboardLayout } from '../layouts/DashboardLayout.jsx'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { scrollToSection } from '../utils/format.js'

export function DashboardPage() {
  const user = useAuthStore((state) => state.user)
  const match = useMatchStore((state) => state.currentMatch)
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const [activeNav, setActiveNav] = useState('live-match')

  const handleNavigate = useCallback((id) => {
    setActiveNav(id)
    scrollToSection(id)
  }, [])

  return (
    <DashboardLayout
      activeNav={activeNav}
      onNavigate={handleNavigate}
    >
      <h1 className="sr-only">Krikbuzz Live match centre</h1>

      <div className="grid min-w-0 gap-4 lg:gap-5">
        <MatchStatusBar />

        {match ? (
          <>
            <div className="match-dashboard grid min-w-0 items-start gap-4 lg:gap-5">
              <Scoreboard className="order-1 dashboard-primary lg:[grid-area:overview]" />
              <div className="dashboard-stack order-2 contents md:grid md:min-w-0 md:grid-cols-2 md:gap-4 lg:grid-cols-1 lg:gap-5 lg:[grid-area:competition]">
                <PredictionCard className="order-2" />
                <MiniLeaderboard className="order-5 dashboard-fill" />
              </div>
              <PlayerStats className="order-3 dashboard-primary lg:[grid-area:scorecard]" />
              <CommentaryFeed className="order-4 lg:[grid-area:commentary]" />
              <div className="dashboard-stack order-6 grid min-w-0 gap-4 lg:gap-5 lg:[grid-area:conversations]">
                <SectionCard id="chat" title="Fan Chat" icon={MessagesSquare} bodyClassName="lg:py-3">
                  <FanChat visible />
                </SectionCard>
                <AskMatch />
              </div>
            </div>

            {user?.role === 'admin' && <AdminControls user={user} />}
          </>
        ) : (
          <div className="card p-5 text-sm text-muted" role="status">
            {syncStatus === 'error'
              ? 'Could not load the match.'
              : 'Loading match…'}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
