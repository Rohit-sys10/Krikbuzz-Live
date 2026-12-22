import { HttpError } from '../utils/HttpError.js'

export function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      }))
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Please check the highlighted fields and try again.',
        details,
      )
    }
    req.body = result.data
    next()
  }
}
