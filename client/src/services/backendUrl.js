export function resolveApiBaseUrl(value, { requireHttps = false } = {}) {
  const base = value?.trim().replace(/\/+$/, '') || '/api'
  if (base === '/api' && !requireHttps) return base

  try {
    const url = new URL(base)
    if (/^https?:\/\//i.test(base) && (!requireHttps || url.protocol === 'https:') &&
        !url.username && !url.password && !/[?#]/.test(base) &&
        ['/', '/api'].includes(url.pathname)) {
      return `${url.origin}/api`
    }
  } catch {
    // Report malformed URLs with the same configuration error as unsupported URLs.
  }

  throw new Error('Set VITE_API_BASE_URL to the backend origin or its /api URL. Vercel requires HTTPS.')
}
