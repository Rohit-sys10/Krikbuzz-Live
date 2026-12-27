export function cn(...values) {
  return values.filter(Boolean).join(' ')
}

export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/**
 * Reads a readable message from an Axios error produced by the Krikbuzz API.
 */
export function getApiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.response?.data?.error?.message) {
    return error.response.data.error.message
  }
  if (error?.code === 'ECONNABORTED') {
    return 'The server is taking longer than expected. Please try again.'
  }
  if (!error?.response) {
    return 'Unable to reach the server. Check your connection and try again.'
  }
  return fallback
}

/**
 * Maps API validation details to { field: message } for inline form errors.
 */
export function getFieldErrors(error) {
  const details = error?.response?.data?.error?.details
  if (!Array.isArray(details)) return {}
  return details.reduce((accumulator, detail) => {
    if (detail?.field && !accumulator[detail.field]) {
      accumulator[detail.field] = detail.message
    }
    return accumulator
  }, {})
}

export function scrollToSection(id) {
  const element = document.getElementById(id)
  if (!element) return
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  element.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
}
