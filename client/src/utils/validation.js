const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Client-side mirror of the backend rules. The server remains the source of truth.
 */
export function validateAuthForm(mode, values) {
  const errors = {}
  const isSignup = mode === 'fan-signup'

  if (isSignup) {
    const name = values.name.trim()
    if (!name) errors.name = 'Name is required.'
    else if (name.length < 2) errors.name = 'Name must be at least 2 characters.'
    else if (name.length > 60) errors.name = 'Name must be at most 60 characters.'
  }

  const email = values.email.trim()
  if (!email) errors.email = 'Email is required.'
  else if (!EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address.'

  if (!values.password) {
    errors.password = 'Password is required.'
  } else if (new TextEncoder().encode(values.password).length > 72) {
    errors.password = 'Use a shorter password. The limit is 72 bytes, and some characters use more than one byte.'
  } else if (isSignup) {
    if (values.password.length < 8) errors.password = 'Password must be at least 8 characters.'
    else if (!/[A-Za-z]/.test(values.password) || !/[0-9]/.test(values.password)) {
      errors.password = 'Use at least one letter and one number.'
    }
  }

  if (isSignup) {
    if (!values.confirmPassword) errors.confirmPassword = 'Confirm your password.'
    else if (values.confirmPassword !== values.password) {
      errors.confirmPassword = 'Passwords do not match.'
    }
  }

  return errors
}
