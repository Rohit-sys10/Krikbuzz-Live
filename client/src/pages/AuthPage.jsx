import { Navigate } from 'react-router-dom'
import { AuthForm } from '../components/AuthForm.jsx'
import { AuthLayout } from '../layouts/AuthLayout.jsx'
import { useAuthStore } from '../stores/authStore.js'

/**
 * One reusable authentication page with three states:
 * fan-login, fan-signup and admin-login.
 */
export function AuthPage({ mode }) {
  const status = useAuthStore((state) => state.status)

  if (status === 'authenticated') {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <AuthLayout mode={mode}>
      <AuthForm mode={mode} />
    </AuthLayout>
  )
}
