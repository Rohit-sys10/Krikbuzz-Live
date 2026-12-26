import { Loader2 } from 'lucide-react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../stores/authStore.js'
import { Logo } from './Logo.jsx'

function SessionLoader() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-5 px-6">
      <Logo size="lg" />
      <p className="inline-flex items-center gap-2 text-sm text-muted" role="status">
        <Loader2 size={16} className="animate-spin text-primary" aria-hidden="true" />
        Restoring your session...
      </p>
    </div>
  )
}

/**
 * Guards authenticated routes. Expired tokens are cleared by the API
 * interceptor, which flips the store to "anonymous" and sends the fan here.
 */
export function ProtectedRoute({ role, children }) {
  const status = useAuthStore((state) => state.status)
  const user = useAuthStore((state) => state.user)
  const restoreSession = useAuthStore((state) => state.restoreSession)
  const logout = useAuthStore((state) => state.logout)
  const location = useLocation()

  if (status === 'restoring' || status === 'idle') {
    return <SessionLoader />
  }

  if (status === 'restore-error') {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-5 px-6 text-center">
        <Logo size="lg" />
        <p className="text-sm text-muted" role="alert">Your session could not be verified. Please try again.</p>
        <div className="flex gap-4">
          <button type="button" className="px-3 py-2 text-primary underline" onClick={restoreSession}>Retry</button>
          <button type="button" className="px-3 py-2 underline" onClick={logout}>Sign out</button>
        </div>
      </div>
    )
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }

  if (role && user.role !== role) {
    return <Navigate to="/dashboard" replace />
  }

  return children
}
