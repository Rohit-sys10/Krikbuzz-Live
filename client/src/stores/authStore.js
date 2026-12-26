import { create } from 'zustand'
import { setAuthToken, setUnauthorizedHandler } from '../services/api.js'
import * as authApi from '../services/authApi.js'

const TOKEN_KEY = 'krikbuzz.token'
const USER_KEY = 'krikbuzz.user'

function readStoredUser() {
  try {
    const raw = globalThis.sessionStorage?.getItem(USER_KEY)
    if (!raw) return null
    const user = JSON.parse(raw)
    return user && (user.role === 'fan' || user.role === 'admin') ? user : null
  } catch {
    return null
  }
}

function writeSession(token, user) {
  try {
    if (typeof token !== 'string' || !token) return
    if (!user || (user.role !== 'fan' && user.role !== 'admin')) return
    globalThis.sessionStorage?.setItem(TOKEN_KEY, token)
    globalThis.sessionStorage?.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    // Storage can be unavailable (private mode, quota); the in-memory session still works.
  }
}

function clearSession() {
  try {
    globalThis.sessionStorage?.removeItem(TOKEN_KEY)
    globalThis.sessionStorage?.removeItem(USER_KEY)
  } catch {
    // Ignore storage failures during logout.
  }
}

try {
  globalThis.localStorage?.removeItem(TOKEN_KEY)
  globalThis.localStorage?.removeItem(USER_KEY)
} catch {
  // Ignore legacy storage cleanup failures.
}

let storedToken = null
try {
  storedToken = globalThis.sessionStorage?.getItem(TOKEN_KEY) || null
} catch {
  storedToken = null
}
if (storedToken) setAuthToken(storedToken)

export const useAuthStore = create((set, get) => ({
  token: storedToken,
  user: storedToken ? readStoredUser() : null,
  // restoring | restore-error | authenticated | anonymous
  status: storedToken ? 'restoring' : 'anonymous',

  async signup(values) {
    const { token, user } = await authApi.signup(values)
    get().applySession(token, user)
    return user
  },

  async login(values) {
    const { token, user } = await authApi.login(values)
    get().applySession(token, user)
    return user
  },

  applySession(token, user) {
    if (typeof token !== 'string' || !token) {
      throw new TypeError('A valid authentication token is required.')
    }
    if (!user || (user.role !== 'fan' && user.role !== 'admin')) {
      throw new TypeError('A valid authenticated user role is required.')
    }
    setAuthToken(token)
    writeSession(token, user)
    set({ token, user, status: 'authenticated' })
  },

  logout() {
    setAuthToken(null)
    clearSession()
    set({ token: null, user: null, status: 'anonymous' })
  },

  async restoreSession() {
    const { token, status } = get()
    if (!token) {
      set({ status: 'anonymous' })
      return
    }
    if (status === 'authenticated' && get().user) return

    set({ status: 'restoring' })
    const isCurrent = () => get().token === token && get().status === 'restoring'
    try {
      const user = await authApi.fetchCurrentUser()
      if (!isCurrent()) return
      setAuthToken(token)
      writeSession(token, user)
      set({ user, status: 'authenticated' })
    } catch (error) {
      if (!isCurrent()) return
      if (error?.response?.status === 401) get().logout()
      else set({ status: 'restore-error' })
    }
  },
}))

setUnauthorizedHandler(() => {
  useAuthStore.getState().logout()
})
