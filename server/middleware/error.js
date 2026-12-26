import { errorDiagnostic } from '../utils/errorDiagnostic.js'
import mongoose from 'mongoose'
import { HttpError } from '../utils/HttpError.js'

export function notFound(_req, _res, next) {
  next(new HttpError(404, 'NOT_FOUND', 'Route was not found.'))
}

export function errorHandler(err, _req, res, next) {
  if (res.headersSent) {
    return next(new Error('Response failed after headers were sent.'))
  }

  let status = 500
  let code = 'INTERNAL_ERROR'
  let message = 'Something went wrong on the server.'
  let details

  if (err instanceof HttpError) {
    status = err.status
    code = err.code
    message = err.message
    details = err.details
  } else if (err?.type === 'entity.parse.failed') {
    status = 400
    code = 'INVALID_JSON'
    message = 'Request body must be valid JSON.'
  } else if (err?.type === 'entity.too.large') {
    status = 413
    code = 'PAYLOAD_TOO_LARGE'
    message = 'Request body is too large.'
  } else if (err?.code === 11000) {
    status = 409
    code = 'DUPLICATE_KEY'
    message = 'A record with these details already exists.'
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400
    code = 'VALIDATION_ERROR'
    message = 'Please check the submitted data and try again.'
    details = Object.values(err.errors).map((fieldError) => ({
      field: fieldError.path,
      message: fieldError.message,
    }))
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400
    code = 'INVALID_ID'
    message = 'Invalid identifier.'
  }

  if (status >= 500) {
    console.error('[error]', errorDiagnostic(err))
  }

  res.status(status).json({
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  })
}
