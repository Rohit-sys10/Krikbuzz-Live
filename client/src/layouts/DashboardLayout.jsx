import { MobileNavigation } from '../components/MobileNavigation.jsx'
import { MobileScoreBar } from '../components/MobileScoreBar.jsx'
import { Navbar } from '../components/Navbar.jsx'

export function DashboardLayout({ children, activeNav, onNavigate }) {
  return (
    <div className="min-h-svh">
      <a
        href="#live-match"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-background"
      >
        Skip to match centre
      </a>

      <Navbar activeNav={activeNav} onNavigate={onNavigate} />

      <main className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-4 sm:px-6 lg:px-8 lg:pb-14 lg:pt-6">
        <MobileScoreBar />
        {children}
      </main>

      <MobileNavigation
        activeKey={activeNav}
        onNavigate={onNavigate}
      />
    </div>
  )
}
