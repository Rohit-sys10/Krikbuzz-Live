import mongoose from 'mongoose'

const MAX_TRANSACTION_ATTEMPTS = 8
const MAX_COMMIT_ATTEMPTS = 5

const matchWrites = new Map()

// Keep commit and its post-commit publication ordered for each match.
export function serializeMatchWrite(matchId, write) {
  const result = (matchWrites.get(matchId) ?? Promise.resolve()).then(write)
  const tail = result.then(() => undefined, () => undefined)
  matchWrites.set(matchId, tail)
  void tail.then(() => {
    if (matchWrites.get(matchId) === tail) matchWrites.delete(matchId)
  })
  return result
}

function hasErrorLabel(error, label) {
  return typeof error?.hasErrorLabel === 'function' && error.hasErrorLabel(label)
}

function isRetryableTransactionError(error, shouldRetry) {
  return (
    error?.retryable === true ||
    error?.code === 112 ||
    error?.code === 251 ||
    shouldRetry?.(error) === true ||
    hasErrorLabel(error, 'TransientTransactionError')
  )
}

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function commitWithRetry(session) {
  for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt += 1) {
    try {
      await session.commitTransaction()
      return
    } catch (error) {
      if (!hasErrorLabel(error, 'UnknownTransactionCommitResult') || attempt === MAX_COMMIT_ATTEMPTS) {
        throw error
      }
      await pause(attempt * 10)
    }
  }
}

export async function runMatchTransaction(work, { resolveUnknownCommit, shouldRetry, transactionOptions } = {}) {
  let finalError
  let unknownCommit

  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    const session = await mongoose.startSession()
    let result
    try {
      session.startTransaction(transactionOptions)
      result = await work(session)
      await commitWithRetry(session)
      return result
    } catch (error) {
      finalError = error
      if (hasErrorLabel(error, 'UnknownTransactionCommitResult')) {
        unknownCommit = { error, result, abortError: null }
        if (session.inTransaction()) {
          try {
            await session.abortTransaction()
          } catch (abortError) {
            unknownCommit.abortError = abortError
          }
        }
        break
      }
      if (session.inTransaction()) {
        try {
          await session.abortTransaction()
        } catch (abortError) {
          throw new AggregateError(
            [error, abortError],
            'The transaction failed and its abort could not be confirmed.',
          )
        }
      }

      if (!isRetryableTransactionError(error, shouldRetry) || attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw error
      }
    } finally {
      await session.endSession()
    }
    await pause(Math.min(attempt * 15, 100))
  }

  if (unknownCommit) {
    if (resolveUnknownCommit && unknownCommit.result) {
      try {
        if (await resolveUnknownCommit(unknownCommit.result)) return unknownCommit.result
      } catch (resolutionError) {
        throw new AggregateError(
          [unknownCommit.error, unknownCommit.abortError, resolutionError].filter(Boolean),
          'The transaction commit result is unknown and could not be resolved.',
        )
      }
    }
    if (unknownCommit.abortError) {
      throw new AggregateError(
        [unknownCommit.error, unknownCommit.abortError],
        'The transaction commit result is unknown and its abort could not be confirmed.',
      )
    }
    throw unknownCommit.error
  }

  throw finalError
}
