import { describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../app.js'
import { env } from '../config/env.js'
import { User } from '../models/User.js'

const app = createApp()

it('reports dependency outages without dispatching database-backed requests and recovers', async () => {
  let ready = false
  const app = createApp({ isReady: () => ready })
  await request(app).get('/api/health').expect(503)
  await request(app).get('/api/matches').expect(503)
  ready = true
  await request(app).get('/api/health').expect(200, { status: 'ok' })
})

describe('API foundation', () => {
  it('GET /api/health returns exactly { status: "ok" }', async () => {
    const res = await request(app).get('/api/health')

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/application\/json/)
    expect(res.body).toEqual({ status: 'ok' })
    expect(Object.keys(res.body)).toEqual(['status'])
  })

  it('applies security headers', async () => {
    const res = await request(app).get('/api/health')

    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-powered-by']).toBeUndefined()
  })

  it('returns a structured 404 for unknown routes', async () => {
    const res = await request(app).get('/api/not-a-route')

    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('NOT_FOUND')
  })

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":')

    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('INVALID_JSON')
  })
})

it('permits only configured browser origins in HTTP CORS responses', async () => {
  await request(app).options('/api/matches/demo/ask')
    .set('Origin', env.clientUrls[0]).set('Access-Control-Request-Method', 'POST')
    .expect(204).expect('Access-Control-Allow-Origin', env.clientUrls[0])
  const denied = await request(app).get('/api/health').set('Origin', 'https://other-origin.example')
  expect(denied.headers['access-control-allow-origin']).toBeUndefined()
})

it('keeps raw server exceptions and URL parameters out of logs and public error bodies', async () => {
  const marker = 'test-only-sensitive-marker'
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const query = vi.spyOn(User, 'exists').mockRejectedValueOnce(new Error(marker))
  try {
    const failed = await request(app).post('/api/auth/signup').send({
      name: 'Test Fan', email: 'test-log@example.com', password: 'Synthetic12',
    }).expect(500)
    expect(failed.body.error.code).toBe('INTERNAL_ERROR')
    expect(failed.text).not.toContain(marker)
    expect(log).toHaveBeenCalledWith('[error]', { type: 'Error' })
    const unknown = await request(app).get('/api/unknown').query({ token: marker }).expect(404)
    expect(unknown.text).not.toContain(marker)
  } finally {
    log.mockRestore()
    query.mockRestore()
  }
})
