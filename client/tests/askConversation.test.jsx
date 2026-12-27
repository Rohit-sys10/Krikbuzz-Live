import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AskTurn } from '../src/components/AskMatch.jsx'
import { ASK_HISTORY_LIMIT, createAskConversation } from '../src/stores/askConversation.js'
import { askSuggestions, presentAskReply } from '../src/utils/askMatch.js'

const snapshot = { cycle: 1, innings: 2, seq: 60 }
const answer = (text, conversationId = 'private-conversation') => ({
  answer: text, status: 'verified', snapshot, conversationId,
})
const makeConversation = (sendQuestion, options = {}) => createAskConversation({
  sendQuestion, matchId: 'demo', cycle: 1, isCurrent: () => true, cooldown: { until: 0 }, ...options,
})

it('keeps answers paired, propagates only the conversation ID, and coalesces duplicate submissions', async () => {
  let resolveFirst
  const api = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
    .mockResolvedValueOnce(answer('Ari hit two fours.'))
  const ask = makeConversation(api)
  const first = ask.getState().send('Who is the top scorer?')
  await ask.getState().send('Duplicate')
  expect(api).toHaveBeenCalledTimes(1)
  expect(ask.getState().turns).toMatchObject([{ question: 'Who is the top scorer?', status: 'pending' }])
  resolveFirst(answer('Ari leads with 16.'))
  await first
  await ask.getState().send('How many fours did he hit?')
  expect(api.mock.calls[1]).toEqual(['demo', 'How many fours did he hit?', {
    conversationId: 'private-conversation', signal: expect.any(AbortSignal), withMetadata: true,
  }])
  expect(ask.getState().turns).toMatchObject([
    { question: 'Who is the top scorer?', text: 'Ari leads with 16.' },
    { question: 'How many fours did he hit?', text: 'Ari hit two fours.' },
  ])
})

it('preserves rate-limited questions and retries the same turn after the shared cooldown', async () => {
  let now = 1000
  const cooldown = { until: 0 }
  const api = vi.fn().mockRejectedValueOnce({
    response: { status: 429, headers: { 'retry-after': '5' } },
  }).mockResolvedValue(answer('Ari leads with 16.'))
  const ask = makeConversation(api, { now: () => now, cooldown })
  await ask.getState().send('Who is the top scorer?')
  const failed = ask.getState().turns[0]
  expect(failed).toMatchObject({ retryable: true, label: 'Question limit reached' })
  expect(cooldown.until).toBe(6000)
  await ask.getState().retry(failed.id)
  await makeConversation(api, { now: () => now, cooldown }).getState().send('Score?')
  expect(api).toHaveBeenCalledTimes(1)
  now = 6000
  await ask.getState().retry(failed.id)
  expect(ask.getState().turns).toMatchObject([{ id: failed.id, status: 'verified' }])
  expect(ask.getState().pending).toBe(false)
})

it('releases input after a provider failure and drops expired context on retry', async () => {
  const api = vi.fn().mockResolvedValueOnce(answer('Ari leads.'))
    .mockRejectedValueOnce({ response: { status: 503 } })
    .mockResolvedValueOnce({ answer: 'Conversation expired.', status: 'reset' })
    .mockResolvedValueOnce(answer('Ari hit two fours.', 'new-conversation'))
  const ask = makeConversation(api)
  await ask.getState().send('Top scorer?')
  await ask.getState().send('Fours?')
  const id = ask.getState().turns.at(-1).id
  expect(ask.getState()).toMatchObject({ pending: false, turns: [{ status: 'verified' }, { status: 'error', retryable: true }] })
  await ask.getState().retry(id)
  expect(ask.getState().turns).toHaveLength(2)
  expect(ask.getState().turns.at(-1)).toMatchObject({ status: 'reset' })
  await ask.getState().retry(id)
  expect(api.mock.lastCall[2].conversationId).toBeUndefined()
  expect(ask.getState().turns.at(-1)).toMatchObject({ id, text: 'Ari hit two fours.' })
})

it('isolates independent sessions and ignores replies after clear or a scope change', async () => {
  let isCurrent = true
  let resolve
  const api = vi.fn().mockImplementation(() => new Promise((done) => { resolve = done }))
  const old = makeConversation(api, { isCurrent: () => isCurrent })
  const pending = old.getState().send('Score?')
  const signal = api.mock.lastCall[2].signal
  old.getState().clear()
  expect(signal.aborted).toBe(true)
  resolve(answer('Obsolete'))
  await pending
  expect(old.getState().turns).toEqual([])

  const stale = old.getState().send('Last over?')
  isCurrent = false
  resolve(answer('Obsolete scope'))
  await stale
  const next = makeConversation(api)
  const nextRequest = next.getState().send('Different tab or match')
  expect(api.mock.lastCall[2].conversationId).toBeUndefined()
  resolve(answer('New scope'))
  await nextRequest
  expect(next.getState().turns).toMatchObject([{ question: 'Different tab or match', text: 'New scope' }])
  expect(old.getState().turns[0].text).toBeUndefined()
})

it('keeps only recent turns and safely distinguishes AI from fallback', async () => {
  const ask = makeConversation(async () => answer('Recorded information.'))
  for (let i = 0; i < ASK_HISTORY_LIMIT + 3; i += 1) await ask.getState().send(`Question ${i}?`)
  expect(ask.getState().turns).toHaveLength(ASK_HISTORY_LIMIT)
  expect(ask.getState().turns[0].question).toBe('Question 3?')

  const text = '<img src=x onerror=alert(1)>'
  const reply = presentAskReply({ answer: text, status: 'fallback', snapshot }, 1)
  const markup = renderToStaticMarkup(<AskTurn turn={{ ...reply, question: '<script>unsafe()</script>' }} />)
  expect(markup).toContain('Answer from match data')
  expect(markup).toContain('Innings 2')
  expect(markup).not.toContain('Delivery 60')
  expect(markup).toContain('&lt;img')
  expect(markup).toContain('&lt;script&gt;')
  expect(markup).not.toMatch(/<img|<script|AI-assisted answer/)
  expect(presentAskReply(answer('Verified wording'), 1).label).toBe('AI-assisted answer')
  expect(presentAskReply(answer('Stale wording'), 2).status).toBe('reset')
})

it('changes suggestions with match progress and expanded capacity', () => {
  expect(askSuggestions({}).map(([label]) => label)).toEqual(['Score', 'Batting', 'Bowling', 'Match summary'])
  expect(askSuggestions({ chase: true, hasOver: true })[0][0]).toBe('Chase')
  expect(askSuggestions({ followUp: true, hasBalls: true, expanded: true }).map(([label]) => label))
    .toContain('Recent balls')
  expect(askSuggestions({ completed: true })[0][0]).toBe('Match summary')
})
