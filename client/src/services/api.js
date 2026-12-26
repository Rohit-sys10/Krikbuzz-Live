import axios from 'axios'
import { resolveApiBaseUrl } from './backendUrl.js'

export const apiBaseUrl = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL)

export const api = axios.create({
  baseURL: apiBaseUrl,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
})

let unauthorizedHandler = null

export function setAuthToken(token) {
  try {
    if (token) globalThis.sessionStorage?.setItem('krikbuzz.token', token)
    else globalThis.sessionStorage?.removeItem('krikbuzz.token')
  } catch {
    // The in-memory auth store remains authoritative if tab storage is unavailable.
  }
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler
}

api.interceptors.request.use((config) => {
  let token = null
  try {
    token = globalThis.sessionStorage?.getItem('krikbuzz.token') || null
  } catch {
    token = null
  }
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  } else if (config.headers?.Authorization) {
    delete config.headers.Authorization
  }
  return config
})

const AUTH_ATTEMPT_PATHS = ['/auth/login', '/auth/signup']

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status
    const url = error.config?.url || ''
    // A failed login/signup is a form error, not an expired session.
    const isAuthAttempt = AUTH_ATTEMPT_PATHS.some((path) => url.includes(path))

    if (status === 401 && !isAuthAttempt && unauthorizedHandler) {
      let currentToken = null
      let requestToken = null
      try {
        currentToken = globalThis.sessionStorage?.getItem('krikbuzz.token') || null
      } catch {
        currentToken = null
      }
      const authorization = error.config?.headers?.Authorization
      if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
        requestToken = authorization.slice('Bearer '.length)
      }
      if (requestToken && requestToken === currentToken) unauthorizedHandler()
    }

    return Promise.reject(error)
  },
)
