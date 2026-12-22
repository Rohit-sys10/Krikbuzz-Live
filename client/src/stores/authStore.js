import { create } from 'zustand'
import { setAuthToken, setUnauthorizedHandler } from '../services/api.js'
import * as authApi from '../services/authApi.js'

const TOKEN_KEY = 'krikbuzz.token'
const USER_KEY = 'krikbuzz.user'

function readStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeSession(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    // Storage can be unavailable (private mode, quota); the in-memory session still works.
  }
}

function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  } catch {
    // Ignore storage failures during logout.
  }
}

const storedToken = localStorage.getItem(TOKEN_KEY)
if (storedToken) setAuthToken(storedToken)

export const useAuthStore = create((set, get) => ({
  token: storedToken,
  user: storedToken ? readStoredUser() : null,
  // idle | restoring | authenticated | anonymous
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
    try {
      const user = await authApi.fetchCurrentUser()
      setAuthToken(token)
      writeSession(token, user)
      set({ user, status: 'authenticated' })
    } catch {
      get().logout()
    }
  },
}))

setUnauthorizedHandler(() => {
  useAuthStore.getState().logout()
})
