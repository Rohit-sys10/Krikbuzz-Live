/**
 * Creates an administrator account from environment variables.
 * Intentionally backend-only: there is no public API that can create admins.
 *
 *   ADMIN_NAME="Match Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=... npm run create-admin
 */
import { z } from 'zod'
import { connectDatabase } from '../config/db.js'
import { User } from '../models/User.js'
import { hashPassword } from '../utils/password.js'

const adminSchema = z.object({
  name: z
    .string({ error: 'ADMIN_NAME is required.' })
    .trim()
    .min(2, 'ADMIN_NAME must be at least 2 characters.')
    .max(60, 'ADMIN_NAME must be at most 60 characters.'),
  email: z
    .string({ error: 'ADMIN_EMAIL is required.' })
    .trim()
    .toLowerCase()
    .email('ADMIN_EMAIL must be a valid email address.'),
  password: z
    .string({ error: 'ADMIN_PASSWORD is required.' })
    .min(8, 'ADMIN_PASSWORD must be at least 8 characters.')
    .max(72, 'ADMIN_PASSWORD must be at most 72 characters.')
    .regex(/[A-Za-z]/, 'ADMIN_PASSWORD must include at least one letter.')
    .regex(/[0-9]/, 'ADMIN_PASSWORD must include at least one number.'),
})

const parsed = adminSchema.safeParse({
  name: process.env.ADMIN_NAME,
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
})

if (!parsed.success) {
  console.error('Could not create administrator account. Set the required environment variables:')
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`)
  }
  console.error('\nExample:\n  ADMIN_NAME="Match Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=your-password-1 npm run create-admin')
  process.exit(1)
}

const { name, email, password } = parsed.data
let database = null

try {
  database = await connectDatabase()

  const existing = await User.findOne({ email })
  if (existing) {
    console.error(`An account already exists for ${email} (role: ${existing.role}). Refusing to overwrite it.`)
    process.exitCode = 1
  } else {
    const passwordHash = await hashPassword(password)
    await User.create({ name, email, passwordHash, role: 'admin' })
    console.log(`Administrator account created for ${email}.`)
  }
} catch (error) {
  console.error(`Failed to create administrator: ${error.message}`)
  process.exitCode = 1
} finally {
  if (database) {
    await database.close()
  }
}
