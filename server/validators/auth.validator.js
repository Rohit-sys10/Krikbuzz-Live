import { z } from 'zod'

const passwordInput = z.string({ error: 'Password is required.' })
const fitsBcrypt = (password) => Buffer.byteLength(password, 'utf8') <= 72
const passwordByteMessage = 'Password must be at most 72 UTF-8 bytes.'

export const passwordSchema = passwordInput
  .min(8, 'Password must be at least 8 characters.')
  .regex(/[A-Za-z]/, 'Password must include at least one letter.')
  .regex(/[0-9]/, 'Password must include at least one number.')
  .refine(fitsBcrypt, passwordByteMessage)

const emailSchema = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254, 'Email is too long.')

export const signupSchema = z.object({
  name: z
    .string({ error: 'Name is required.' })
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(60, 'Name must be at most 60 characters.'),
  email: emailSchema,
  password: passwordSchema,
})

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordInput.min(1, 'Password is required.').refine(fitsBcrypt, passwordByteMessage),
  // Optional role the caller expects. Checked against the verified account
  // role after the password succeeds, so admin login uses the same system.
  expectedRole: z.enum(['fan', 'admin'], { error: 'expectedRole must be fan or admin.' }).optional(),
})
