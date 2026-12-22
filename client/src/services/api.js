import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api'

export const api = axios.create({
  baseURL,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
})

let authToken = null
let unauthorizedHandler = null

export function setAuthToken(token) {
  authToken = token || null
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler
}

api.interceptors.request.use((config) => {
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`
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
      unauthorizedHandler()
    }

    return Promise.reject(error)
  },
)
