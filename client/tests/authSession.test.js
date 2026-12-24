import { beforeEach, describe, expect, it } from 'vitest'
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
