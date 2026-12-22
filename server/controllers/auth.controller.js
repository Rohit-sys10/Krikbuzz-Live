import { getCurrentUser, loginUser, registerFan } from '../services/auth.service.js'

export async function signup(req, res) {
  const result = await registerFan(req.body)
  res.status(201).json(result)
}

export async function login(req, res) {
  const result = await loginUser(req.body)
  res.json(result)
}

export async function me(req, res) {
  const user = await getCurrentUser(req.user._id)
  res.json({ user })
}
