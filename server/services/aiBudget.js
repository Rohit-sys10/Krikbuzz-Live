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
  return {
    available(now) {
      while (start < timestamps.length && timestamps[start] <= now - duration) start += 1
      if (start > 0 && start * 2 >= timestamps.length) {
        timestamps = timestamps.slice(start)
        start = 0
      }
      return timestamps.length - start < limit
    },
    reserve(now) { timestamps.push(now) },
  }
}

function dailyWindow(limit, provider) {
  if (provider !== 'gemini') return rollingWindow(limit, DAY)
  let resetAt = 0
  let count = 0
  return {
    available(now) {
      if (now >= resetAt) {
        resetAt = nextPacificDay(now)
        count = 0
      }
      return count < limit
    },
    reserve() { count += 1 },
  }
}

function budget({ rpm, rpd }, provider) {
  return [rollingWindow(rpm, MINUTE), dailyWindow(rpd, provider)]
}

export function createProviderGate(provider, config, { now, sleep }) {
  if (!config) return async () => { throw new AiError('not_configured', provider) }
  const shared = budget(config, provider)
  const purposes = new Map(Object.entries(config.budgets).map(([name, caps]) => [name, budget(caps, provider)]))
  let active = 0
  let failures = 0
  let cooldown = 0
  let configurationError
  let scheduledRetry = false

  async function dispatch(purpose, send, mayRetry, deadline) {
    if (deadline?.aborted) throw new AiError('deadline', provider)
    const time = now()
    if (configurationError) throw configurationError
    if (time < cooldown) throw new AiError('cooldown', provider, { retryAt: cooldown })
    if (active >= config.concurrency || (failures > 0 && active > 0)) {
      throw new AiError('busy', provider)
    }
    const purposeBudget = purposes.get(purpose)
    if (!purposeBudget) throw new AiError('not_configured', provider)
    const windows = [...shared, ...purposeBudget]
    if (!windows.every((window) => window.available(time))) throw new AiError('quota', provider)

    for (const window of windows) window.reserve(time)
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
      return await dispatch(purpose, send, false, deadline)
    } catch (error) {
      if (deadline?.aborted) throw new AiError('deadline', provider)
      throw error
    } finally {
      scheduledRetry = false
    }
  }

  return (purpose, send, deadline) => dispatch(purpose, send, true, deadline)
}
