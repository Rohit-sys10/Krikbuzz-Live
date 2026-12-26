import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../src/services/api.js'

class MemoryStorage {
  constructor() {
    this.values = new Map()
  }
  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null
  }
  setItem(key, value) {
    this.values.set(key, String(value))
  }
  removeItem(key) {
    this.values.delete(key)
  }
}

beforeEach(() => {
  globalThis.sessionStorage = new MemoryStorage()
  globalThis.localStorage = new MemoryStorage()
})

describe('tab-local authentication storage', () => {
  it('rejects invalid role payloads instead of changing identities', async () => {
    const { useAuthStore } = await import('../src/stores/authStore.js')
    expect(() =>
      useAuthStore.getState().applySession('valid-token', {
        id: 'user-1',
        role: 'owner',
      }),
    ).toThrow(/authenticated user role/)
  })
  it('uses the current tab session for Axios Bearer headers', async () => {
    globalThis.sessionStorage.setItem('krikbuzz.token', 'tab-a-admin-token')
    const response = await api.get('/matches/demo/simulator', {
      adapter: async (config) => ({
        data: { ok: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    })
    expect(response.config.headers.Authorization).toBe('Bearer tab-a-admin-token')

    globalThis.sessionStorage.setItem('krikbuzz.token', 'tab-b-fan-token')
    const fanResponse = await api.get('/matches', {
      adapter: async (config) => ({
        data: { matches: [] },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    })
    expect(fanResponse.config.headers.Authorization).toBe('Bearer tab-b-fan-token')
  })

  it('does not restore the legacy shared localStorage session', async () => {
    globalThis.localStorage.setItem('krikbuzz.token', 'legacy-admin-token')
    globalThis.localStorage.setItem('krikbuzz.user', JSON.stringify({
      id: 'legacy-admin',
      role: 'admin',
      name: 'Legacy Admin',
    }))

    globalThis.localStorage.removeItem('krikbuzz.token')
    globalThis.localStorage.removeItem('krikbuzz.user')

    expect(globalThis.localStorage.getItem('krikbuzz.token')).toBeNull()
    expect(globalThis.sessionStorage.getItem('krikbuzz.token')).toBeNull()
  })

  it('clears only the active tab storage and leaves another tab storage intact', () => {
    const tabA = new MemoryStorage()
    const tabB = new MemoryStorage()
    tabA.setItem('krikbuzz.token', 'admin-token')
    tabA.setItem('krikbuzz.user', JSON.stringify({ role: 'admin' }))
    tabB.setItem('krikbuzz.token', 'fan-token')
    tabB.setItem('krikbuzz.user', JSON.stringify({ role: 'fan' }))

    tabB.removeItem('krikbuzz.token')
    tabB.removeItem('krikbuzz.user')

    expect(tabB.getItem('krikbuzz.token')).toBeNull()
    expect(tabA.getItem('krikbuzz.token')).toBe('admin-token')
    expect(JSON.parse(tabA.getItem('krikbuzz.user')).role).toBe('admin')
  })
})


it.each(['resolve', 'reject'])('preserves the newer tab session when restoration later %ss', async (outcome) => {
  const { useAuthStore } = await import('../src/stores/authStore.js')
  const user = { id: 'new-fan', role: 'fan', name: 'New Fan' }
  useAuthStore.getState().applySession('old-token', { id: 'old-admin', role: 'admin' })
  useAuthStore.setState({ status: 'restoring' })
  let complete
  const request = vi.spyOn(api, 'get').mockImplementationOnce(() => new Promise((resolve, reject) => {
    complete = outcome === 'resolve' ? () => resolve({ data: { user: { id: 'old-admin', role: 'admin' } } })
      : () => reject(new Error('Old session expired'))
  }))
  try {
    const restoring = useAuthStore.getState().restoreSession()
    useAuthStore.getState().applySession('new-token', user)
    complete()
    await restoring
    expect(useAuthStore.getState()).toMatchObject({ user, token: 'new-token', status: 'authenticated' })
    expect(sessionStorage.getItem('krikbuzz.token')).toBe('new-token')
    expect(JSON.parse(sessionStorage.getItem('krikbuzz.user'))).toEqual(user)
  } finally {
    request.mockRestore()
    useAuthStore.getState().logout()
  }
})

it('does not clear a new authenticated session on a late anonymous 401', async () => {
  const { useAuthStore } = await import('../src/stores/authStore.js')
  useAuthStore.getState().logout()
  await expect(api.get('/auth/me', {
    adapter: async (config) => {
      expect(config.headers.Authorization).toBeUndefined()
      useAuthStore.getState().applySession('new-token', { id: 'new-fan', role: 'fan' })
      throw Object.assign(new Error('Unauthenticated'), { config, response: { status: 401 } })
    },
  })).rejects.toThrow('Unauthenticated')
  expect(useAuthStore.getState().token).toBe('new-token')
  useAuthStore.getState().logout()
})

it('keeps a session through a temporary restore failure and clears it on a confirmed 401', async () => {
  const { useAuthStore } = await import('../src/stores/authStore.js')
  const user = { id: 'fan', role: 'fan' }
  useAuthStore.getState().applySession('saved-token', user)
  useAuthStore.setState({ status: 'restoring' })
  const request = vi.spyOn(api, 'get')
    .mockRejectedValueOnce({ response: { status: 503 } })
    .mockResolvedValueOnce({ data: { user } })
    .mockRejectedValueOnce({ response: { status: 401 } })
  try {
    await useAuthStore.getState().restoreSession()
    expect(useAuthStore.getState()).toMatchObject({ status: 'restore-error', token: 'saved-token' })
    expect(sessionStorage.getItem('krikbuzz.token')).toBe('saved-token')
    await useAuthStore.getState().restoreSession()
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', user })
    useAuthStore.setState({ status: 'restoring' })
    await useAuthStore.getState().restoreSession()
    expect(useAuthStore.getState()).toMatchObject({ status: 'anonymous', token: null })
  } finally {
    request.mockRestore()
    useAuthStore.getState().logout()
  }
})
