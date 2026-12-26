import { HttpError } from './HttpError.js'

export function errorDiagnostic(error) {
  // Raw errors may carry request values, database records or connection details.
  return {
    type: error instanceof Error ? error.constructor.name : 'Error',
    ...(Number.isSafeInteger(error?.code) || error instanceof HttpError ? { code: error.code } : {}),
  }
}
