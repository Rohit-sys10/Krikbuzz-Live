import { HttpError } from '../utils/HttpError.js'

function validationMiddleware(schema, source, assign) {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source])
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message,
      }))
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Please check the highlighted fields and try again.',
        details,
      )
    }
    assign(req, result.data)
    next()
  }
}

export function validateBody(schema) {
  return validationMiddleware(schema, 'body', (req, value) => {
    req.body = value
  })
}

export function validateParams(schema) {
  return validationMiddleware(schema, 'params', (req, value) => {
    req.params = value
  })
}

export function validateQuery(schema) {
  return validationMiddleware(schema, 'query', (req, value) => {
    req.validatedQuery = value
  })
}
