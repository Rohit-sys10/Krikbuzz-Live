import { User } from '../models/User.js'
import { hashPassword } from '../utils/password.js'

// Local-development accounts for the in-memory database, which starts empty
// on every server restart. Never used when MONGODB_URI is configured.
export const DEMO_ACCOUNTS = [
  { name: 'Demo Fan', email: 'fan@krikbuzz.live', password: 'DemoFan123', role: 'fan' },
  { name: 'Match Admin', email: 'admin@krikbuzz.live', password: 'DemoAdmin123', role: 'admin' },
]

export async function seedDemoUsers() {
  for (const account of DEMO_ACCOUNTS) {
    const exists = await User.exists({ email: account.email })
    if (exists) continue

    const passwordHash = await hashPassword(account.password)
    await User.create({
      name: account.name,
      email: account.email,
      passwordHash,
      role: account.role,
    })
  }
}
