import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react'
import { useAuthStore } from '../stores/authStore.js'
import { getApiErrorMessage, getFieldErrors } from '../utils/format.js'
import { validateAuthForm } from '../utils/validation.js'

const COPY = {
  'fan-login': {
    eyebrow: 'Fan access',
    title: 'Welcome back',
    subtitle: 'Sign in to follow every ball of the demo match.',
    submit: 'Login',
    submitting: 'Signing in...',
  },
  'fan-signup': {
    eyebrow: 'Join the stands',
    title: 'Create your fan account',
    subtitle: 'One account for predictions, fan chat and the leaderboard.',
    submit: 'Create Account',
    submitting: 'Creating account...',
  },
  'admin-login': {
    eyebrow: 'Administrator access',
    title: 'Administrator login',
    subtitle: 'Restricted to match operators. Fan accounts cannot use this form.',
    submit: 'Administrator Login',
    submitting: 'Verifying access...',
  },
}

const INITIAL_VALUES = { name: '', email: '', password: '', confirmPassword: '' }

function PasswordToggle({ visible, onToggle, label }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? `Hide ${label}` : `Show ${label}`}
      aria-pressed={visible}
      className="absolute inset-y-1 right-1 inline-flex w-10 items-center justify-center rounded-lg text-muted transition-colors hover:text-foreground"
    >
      {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  )
}

export function AuthForm({ mode }) {
  const copy = COPY[mode]
  const isSignup = mode === 'fan-signup'
  const isAdminLogin = mode === 'admin-login'

  const navigate = useNavigate()
  const location = useLocation()
  const login = useAuthStore((state) => state.login)
  const signup = useAuthStore((state) => state.signup)

  const [values, setValues] = useState(INITIAL_VALUES)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const formRef = useRef(null)

  const headingId = `${mode}-heading`
  const requestedFrom = typeof location.state?.from === 'string' ? location.state.from : ''
  const redirectTo = requestedFrom.startsWith('/dashboard') ? requestedFrom : '/dashboard'

  function updateField(field, value) {
    setValues((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => (previous[field] ? { ...previous, [field]: undefined } : previous))
    if (serverError) setServerError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return

    const nextErrors = validateAuthForm(mode, values)
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      setServerError('')
      const firstInvalid = Object.keys(nextErrors)[0]
      formRef.current?.querySelector(`[name="${firstInvalid}"]`)?.focus()
      return
    }

    setErrors({})
    setServerError('')
    setSubmitting(true)

    try {
      if (isSignup) {
        await signup({
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
        })
      } else {
        await login({
          email: values.email.trim(),
          password: values.password,
          ...(isAdminLogin ? { expectedRole: 'admin' } : {}),
        })
      }
      navigate(redirectTo, { replace: true })
    } catch (error) {
      setErrors(getFieldErrors(error))
      setServerError(
        getApiErrorMessage(error, isAdminLogin ? 'Administrator login failed.' : 'Authentication failed.'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const errorCount = Object.values(errors).filter(Boolean).length

  return (
    <div>
      <header className="mb-7">
        <p className="eyebrow flex items-center gap-2 text-primary">
          {isAdminLogin && <ShieldCheck size={13} aria-hidden="true" />}
          {copy.eyebrow}
        </p>
        <h1 id={headingId} className="mt-2 text-3xl font-extrabold leading-tight sm:text-[2rem]">
          {copy.title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{copy.subtitle}</p>
      </header>

      {serverError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-3 text-sm text-foreground"
        >
          <AlertCircle size={17} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      {!serverError && errorCount > 0 && (
        <p role="alert" className="sr-only">
          The form has {errorCount} {errorCount === 1 ? 'error' : 'errors'}. Review the highlighted fields.
        </p>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby={headingId}
        className="flex flex-col gap-4"
      >
        {isSignup && (
          <div>
            <label htmlFor="auth-name" className="field-label">
              Name
            </label>
            <input
              id="auth-name"
              name="name"
              type="text"
              className="field"
              placeholder="Cricket Fan"
              autoComplete="name"
              value={values.name}
              onChange={(event) => updateField('name', event.target.value)}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'auth-name-error' : undefined}
              disabled={submitting}
            />
            {errors.name && (
              <p id="auth-name-error" className="mt-1.5 text-xs font-medium text-danger">
                {errors.name}
              </p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="field-label">
            Email
          </label>
          <input
            id="auth-email"
            name="email"
            type="email"
            className="field"
            placeholder="fan@example.com"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={values.email}
            onChange={(event) => updateField('email', event.target.value)}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'auth-email-error' : undefined}
            disabled={submitting}
          />
          {errors.email && (
            <p id="auth-email-error" className="mt-1.5 text-xs font-medium text-danger">
              {errors.email}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="auth-password" className="field-label">
            Password
          </label>
          <div className="relative">
            <input
              id="auth-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              className="field pr-12"
              placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={values.password}
              onChange={(event) => updateField('password', event.target.value)}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? 'auth-password-error' : isSignup ? 'auth-password-hint' : undefined
              }
              disabled={submitting}
            />
            <PasswordToggle
              visible={showPassword}
              onToggle={() => setShowPassword((visible) => !visible)}
              label="password"
            />
          </div>
          {errors.password ? (
            <p id="auth-password-error" className="mt-1.5 text-xs font-medium text-danger">
              {errors.password}
            </p>
          ) : (
            isSignup && (
              <p id="auth-password-hint" className="mt-1.5 text-xs text-muted">
                Use 8+ characters with at least one letter and one number.
              </p>
            )
          )}
        </div>

        {isSignup && (
          <div>
            <label htmlFor="auth-confirm-password" className="field-label">
              Confirm password
            </label>
            <div className="relative">
              <input
                id="auth-confirm-password"
                name="confirmPassword"
                type={showConfirm ? 'text' : 'password'}
                className="field pr-12"
                placeholder="Re-enter your password"
                autoComplete="new-password"
                value={values.confirmPassword}
                onChange={(event) => updateField('confirmPassword', event.target.value)}
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={errors.confirmPassword ? 'auth-confirm-error' : undefined}
                disabled={submitting}
              />
              <PasswordToggle
                visible={showConfirm}
                onToggle={() => setShowConfirm((visible) => !visible)}
                label="confirmed password"
              />
            </div>
            {errors.confirmPassword && (
              <p id="auth-confirm-error" className="mt-1.5 text-xs font-medium text-danger">
                {errors.confirmPassword}
              </p>
            )}
          </div>
        )}

        <button type="submit" className="btn btn-primary mt-2 w-full" disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 size={17} className="animate-spin" aria-hidden="true" />
              {copy.submitting}
            </>
          ) : (
            copy.submit
          )}
        </button>
      </form>

      <footer className="mt-6 flex flex-col gap-3 text-sm">
        {mode === 'fan-login' && (
          <>
            <p className="text-muted">
              New to Krikbuzz Live?{' '}
              <Link to="/signup" className="font-semibold text-primary hover:underline">
                Create a fan account
              </Link>
            </p>
            <Link
              to="/admin/login"
              className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground"
            >
              <ShieldCheck size={14} aria-hidden="true" />
              Administrator login
            </Link>
          </>
        )}

        {mode === 'fan-signup' && (
          <>
            <p className="text-muted">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-primary hover:underline">
                Log in
              </Link>
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <ShieldCheck size={13} aria-hidden="true" />
              Administrator?{' '}
              <Link to="/admin/login" className="font-medium text-muted underline-offset-2 hover:text-foreground hover:underline">
                Use the admin portal
              </Link>
            </p>
          </>
        )}

        {mode === 'admin-login' && (
          <>
            <p className="text-xs leading-relaxed text-muted">
              Administrator accounts are provisioned on the server only. Public signup always creates a
              fan account.
            </p>
            <Link
              to="/login"
              className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted transition-colors hover:text-foreground"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              Return to Fan Login
            </Link>
          </>
        )}
      </footer>
    </div>
  )
}
