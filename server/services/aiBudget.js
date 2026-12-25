const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const pacificDate = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'short' })

export class AiError extends Error {
  constructor(code, provider, { retryAt, retryable = false, status } = {}) {
    super(`AI provider ${provider}: ${code}`)
    this.code = code
    this.provider = provider
    this.retryAt = retryAt
    this.retryable = retryable
    this.status = status
  }
}

export function nextPacificDay(now) {
  const today = pacificDate.format(now)
  let low = now
  let high = now + 25 * 60 * MINUTE
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (pacificDate.format(middle) === today) low = middle
    else high = middle
  }
  return high
}

function rollingWindow(limit, duration) {
  let timestamps = []
  let start = 0
  let used = 0
  return {
    remaining(now) {
      while (start < timestamps.length && timestamps[start].time <= now - duration) {
        used -= timestamps[start++].amount
      }
      if (start > 0 && start * 2 >= timestamps.length) {
        timestamps = timestamps.slice(start)
        start = 0
      }
      return limit - used
    },
    reset(now) { return (timestamps[start]?.time ?? now) + duration },
    reserve(time, amount = 1) {
      timestamps.push({ time, amount })
      used += amount
    },
  }
}

function dailyWindow(limit, provider) {
  if (provider !== 'gemini') return rollingWindow(limit, DAY)
  let resetAt = 0
  let count = 0
  return {
    remaining(now) {
      if (now >= resetAt) {
        resetAt = nextPacificDay(now)
        count = 0
      }
      return limit - count
    },
    reset() { return resetAt },
    reserve() { count += 1 },
  }
}

function budget({ rpm, rpd }, provider) {
  return [rollingWindow(rpm, MINUTE), dailyWindow(rpd, provider)]
}

export function createProviderGate(provider, config, { now, sleep, commentaryQaReserve = 0 }) {
  if (!config) return async () => { throw new AiError('not_configured', provider) }
  const shared = budget(config, provider)
  const purposes = new Map(Object.entries(config.budgets).map(([name, caps]) => [name, budget(caps, provider)]))
  const protectedCap = (capacity) => capacity - Math.floor(capacity * commentaryQaReserve)
  const nonQa = budget({
    rpm: protectedCap(config.rpm),
    rpd: protectedCap(config.rpd),
  }, provider)
  const tokens = config.tpm ? rollingWindow(config.tpm, MINUTE) : null
  const nonQaTokens = config.tpm ? rollingWindow(protectedCap(config.tpm), MINUTE) : null
  let active = 0
  let failures = 0
  let cooldown = 0
  let configurationError
  let scheduledRetry = false

  async function dispatch(purpose, send, mayRetry, deadline, cost, ballBatch) {
    if (deadline?.aborted) throw new AiError('deadline', provider)
    const time = now()
    if (configurationError) throw configurationError
    if (time < cooldown) throw new AiError('cooldown', provider, { retryAt: cooldown })
    if (active >= config.concurrency || (failures > 0 && active > 0)) {
      throw new AiError('busy', provider)
    }
    const purposeBudget = purposes.get(purpose)
    if (!purposeBudget) throw new AiError('not_configured', provider)
    const reserveQa = provider !== 'openai' && tokens && purpose !== 'qa'
    const windows = [...shared, ...purposeBudget, ...(reserveQa ? nonQa : [])]
    const tokenWindows = [tokens, reserveQa ? nonQaTokens : null].filter(Boolean)
    if (windows.some((window) => window.remaining(time) < 1) ||
        tokenWindows.some((window) => window.remaining(time) < cost)) throw new AiError('quota', provider)

    for (const window of windows) window.reserve(time)
    for (const window of tokenWindows) window.reserve(time, cost)
    active += 1
    const probing = failures > 0
    let retryDelay
    try {
      const result = await send()
      if (probing) failures = 0
      return result
    } catch (error) {
      if (error.code === 'configuration') configurationError = error
      if (error.retryable || error.code === 'invalid_response') {
        failures += 1
        const delay = failures >= 3 ? MINUTE : 250 * 2 ** (failures - 1)
        cooldown = Math.max(cooldown, error.retryAt ?? 0, now() + delay)
        const wait = cooldown - now()
        if (mayRetry && error.retryable && wait <= 750 && !scheduledRetry) {
          scheduledRetry = true
          retryDelay = wait
        }
      }
      if (retryDelay === undefined) throw error
    } finally {
      active -= 1
    }
    try {
      await sleep(retryDelay, deadline)
      return await dispatch(purpose, send, false, deadline, cost, ballBatch)
    } catch (error) {
      if (deadline?.aborted) throw new AiError('deadline', provider)
      throw error
    } finally {
      scheduledRetry = false
    }
  }

  function gate(purpose, send, deadline, { cost = 1, ballBatch = false } = {}) {
    return dispatch(purpose, send, !ballBatch, deadline, cost, ballBatch)
  }

  gate.commentaryCapacity = () => {
    const time = now()
    if (!tokens || provider === 'openai' || configurationError ||
        time < cooldown || active >= config.concurrency) return null
    const [purposeMinute, purposeDay] = purposes.get('commentary')
    const requests = Math.min(shared[1].remaining(time), purposeDay.remaining(time), nonQa[1].remaining(time))
    const minute = Math.min(shared[0].remaining(time), purposeMinute.remaining(time), nonQa[0].remaining(time))
    const availableTokens = Math.min(tokens.remaining(time), nonQaTokens.remaining(time))
    if (requests < 1 || minute < 1 || availableTokens < 1) return null
    return {
      tokens: availableTokens,
      intervalMs: Math.max(
        MINUTE / Math.min(config.budgets.commentary.rpm, protectedCap(config.rpm)),
        provider === 'gemini' ? (shared[1].reset(time) - time) / requests
          : DAY / Math.min(config.budgets.commentary.rpd, protectedCap(config.rpd)),
      ),
    }
  }
  return gate
}
