function integer(raw, max, fallback) {
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  return /^\d+$/.test(raw) && value > 0 && value <= max ? value : undefined
}

function provider(source, prefix, keyName, modelName, purposes) {
  const key = source[keyName]?.trim()
  const model = source[modelName]?.trim()
  const rpm = integer(source[`${prefix}_RPM`], 10_000)
  const rpd = integer(source[`${prefix}_RPD`], 100_000)
  const concurrency = integer(source[`${prefix}_CONCURRENCY`], 16, 2)
  const tpm = integer(source[`${prefix}_TPM`], 10_000_000)
  if (!key || !model || !rpm || !rpd || !concurrency) return undefined
  if (!/^[\w./-]{1,100}$/.test(model)) return undefined

  const budgets = {}
  for (const purpose of purposes) {
    const name = `${prefix}_${purpose.toUpperCase()}`
    const purposeRpm = integer(source[`${name}_RPM`], rpm, Math.max(1, Math.floor(rpm / purposes.length)))
    const purposeRpd = integer(source[`${name}_RPD`], rpd, Math.max(1, Math.floor(rpd / purposes.length)))
    if (!purposeRpm || !purposeRpd) return undefined
    budgets[purpose] = { rpm: purposeRpm, rpd: purposeRpd }
  }
  return { key, model, rpm, rpd, tpm, concurrency, budgets }
}

export function readAiConfig(source) {
  const moderationFallback = ['gemini', 'groq'].includes(source.AI_MODERATION_FALLBACK)
    ? source.AI_MODERATION_FALLBACK
    : undefined
  const generationPurposes = (name) => moderationFallback === name
    ? ['commentary', 'qa', 'moderation']
    : ['commentary', 'qa']
  const reserve = source.AI_COMMENTARY_QA_RESERVE_PERCENT?.trim()
  return {
    moderationFallback,
    commentaryQaReserve: reserve === '0' ? 0 : (integer(reserve, 90, 25) ?? 25) / 100,
    timeoutMs: integer(source.AI_TIMEOUT_MS, 10_000, 2500) ?? 2500,
    openai: provider(source, 'OPENAI_MODERATION', 'OPENAI_MODERATION_API_KEY', 'OPENAI_MODERATION_MODEL', ['moderation']),
    gemini: provider(source, 'GEMINI', 'GEMINI_API_KEY', 'GEMINI_MODEL', generationPurposes('gemini')),
    groq: provider(source, 'GROQ', 'GROQ_API_KEY', 'GROQ_MODEL', generationPurposes('groq')),
    sensitiveValues: [
      source.JWT_SECRET, source.MONGODB_URI, source.ADMIN_PASSWORD,
      source.OPENAI_MODERATION_API_KEY, source.GEMINI_API_KEY, source.GROQ_API_KEY,
    ].filter((value) => value?.trim()).map((value) => value.trim()),
  }
}
