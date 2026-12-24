import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

describe('Vite WebSocket proxy configuration', () => {
  it('keeps the API proxy and forwards /ws with ws enabled', async () => {
    const source = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8')
    expect(source).toContain("'/api'")
    expect(source).toContain("'/ws'")
    expect(source).toContain('ws: true')
  })
})
