import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from './components/ProtectedRoute.jsx'
import { useMatchSync } from './hooks/useMatchSync.js'
import { AuthPage } from './pages/AuthPage.jsx'
import { DashboardPage } from './pages/DashboardPage.jsx'
import { MatchRouteRedirect } from './pages/MatchRouteRedirect.jsx'
import { useAuthStore } from './stores/authStore.js'

export default function App() {
  const restoreSession = useAuthStore((state) => state.restoreSession)
  useMatchSync()

  useEffect(() => {
    restoreSession()
  }, [restoreSession])

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/matches" element={<Navigate to="/matches/demo" replace />} />
      <Route path="/matches/:matchId" element={<MatchRouteRedirect />} />
      <Route path="/login" element={<AuthPage mode="fan-login" />} />
      <Route path="/signup" element={<AuthPage mode="fan-signup" />} />
      <Route path="/admin/login" element={<AuthPage mode="admin-login" />} />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  )
}
