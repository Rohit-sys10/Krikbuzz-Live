import { api } from './api.js'

export async function signup({ name, email, password }) {
  const { data } = await api.post('/auth/signup', { name, email, password })
  return data
}

export async function login({ email, password, expectedRole }) {
  const { data } = await api.post('/auth/login', { email, password, expectedRole })
  return data
}

export async function fetchCurrentUser() {
  const { data } = await api.get('/auth/me')
  return data.user
}
