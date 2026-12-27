import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { AskTurn } from '../src/components/AskMatch.jsx'
import { createAskVoice } from '../src/hooks/useAskVoice.js'
import { createAskConversation } from '../src/stores/askConversation.js'

function fixture({ prefixed = false } = {}) {
  const recognitions = []
  const utterances = []
  class Recognition {
    start = vi.fn()
    abort = vi.fn()
    constructor() {
      recognitions.push(this)
    }
  }
  class Utterance {
    constructor(text) {
      this.text = text
      utterances.push(this)
    }
  }
  const synthesis = { speak: vi.fn(), cancel: vi.fn(), getVoices: vi.fn(() => []) }
  const browser = {
    [prefixed ? 'webkitSpeechRecognition' : 'SpeechRecognition']: Recognition,
    SpeechSynthesisUtterance: Utterance,
    speechSynthesis: synthesis,
  }
  const state = { setNotice: vi.fn(), setRecognizing: vi.fn(), setPlayingId: vi.fn() }
  const controls = createAskVoice(browser, state)
  return { browser, synthesis, recognitions, utterances, state, controls }
}

function result(transcript, isFinal = true) {
  return { resultIndex: 0, results: [{ isFinal, 0: { transcript } }] }
}

afterEach(() => vi.useRealTimers())

it('detects recognition and synthesis independently and initializes without browser globals', () => {
  const { browser, state } = fixture()
  expect(createAskVoice(undefined, state)).toMatchObject({ canListen: false, canSpeak: false })
  expect(createAskVoice({ SpeechRecognition: browser.SpeechRecognition }, state))
    .toMatchObject({ canListen: true, canSpeak: false })
  delete browser.SpeechRecognition
  expect(createAskVoice(browser, state)).toMatchObject({ canListen: false, canSpeak: true })
})

it.each([false, true])('starts one single-shot session on demand (prefixed: %s)', (prefixed) => {
  const { controls, recognitions, state } = fixture({ prefixed })
  const transcript = vi.fn()
  expect(recognitions).toHaveLength(0)
  controls.toggleListening(transcript)
  const [session] = recognitions
  expect(session).toMatchObject({ lang: 'en-IN', continuous: false, interimResults: false, maxAlternatives: 1 })
  expect(session.start).toHaveBeenCalledTimes(1)
  expect(state.setNotice).not.toHaveBeenCalledWith('Listening…')
  session.onstart()
  expect(state.setNotice).toHaveBeenLastCalledWith('Listening…')
  session.onresult(result('Interim words', false))
  expect(transcript).not.toHaveBeenCalled()
  session.onresult(result('   What is the score?   '))
  expect(transcript).toHaveBeenCalledExactlyOnceWith('What is the score?')
  expect(session.abort).toHaveBeenCalledTimes(1)
  expect(state.setRecognizing).toHaveBeenLastCalledWith(false)
})

it('cancels a rapid second click and ignores late events after cancel and teardown', () => {
  const { controls, recognitions, state } = fixture()
  const oldTranscript = vi.fn()
  const newTranscript = vi.fn()
  controls.toggleListening(oldTranscript)
  const [first] = recognitions
  const staleResult = first.onresult
  controls.toggleListening(oldTranscript)
  expect(recognitions).toHaveLength(1)
  expect(first.abort).toHaveBeenCalledTimes(1)
  controls.toggleListening(newTranscript)
  const latestResult = recognitions[1].onresult
  staleResult(result('Obsolete question'))
  expect(oldTranscript).not.toHaveBeenCalled()
  const updates = state.setNotice.mock.calls.length
  controls.reset(false)
  latestResult(result('Unmounted question'))
  expect(newTranscript).not.toHaveBeenCalled()
  expect(state.setNotice).toHaveBeenCalledTimes(updates)
  expect(recognitions[1].onend).toBeNull()
})

it.each([
  ['not-allowed', 'Allow microphone access to use voice questions.'],
  ['audio-capture', 'Microphone unavailable.'],
  ['no-speech', 'No speech detected. Try again.'],
  ['network', 'Voice input is unavailable. You can still type.'],
  ['service-not-allowed', 'Voice input is unavailable. You can still type.'],
  ['aborted', 'Voice input stopped. Try again.'],
])('recovers from the %s recognition error', (error, notice) => {
  const { controls, recognitions, state } = fixture()
  controls.toggleListening(vi.fn())
  recognitions[0].onerror({ error })
  expect(state.setNotice).toHaveBeenLastCalledWith(notice)
  expect(state.setRecognizing).toHaveBeenLastCalledWith(false)
})

it('handles an empty result, silent end, start failure, and a session that never starts', () => {
  vi.useFakeTimers()
  const { controls, recognitions, state, browser } = fixture()
  const transcript = vi.fn()
  controls.toggleListening(transcript)
  recognitions[0].onresult(result('   '))
  controls.toggleListening(transcript)
  recognitions[1].onend()
  controls.toggleListening(transcript)
  vi.advanceTimersByTime(12_000)
  expect(recognitions[2].abort).toHaveBeenCalledTimes(1)
  expect(transcript).not.toHaveBeenCalled()
  expect(state.setNotice).toHaveBeenLastCalledWith('No speech detected. Try again.')
  browser.SpeechRecognition = class {
    start() { throw new DOMException('private diagnostic', 'InvalidStateError') }
  }
  createAskVoice(browser, state).toggleListening(transcript)
  expect(state.setRecognizing).toHaveBeenLastCalledWith(false)
  expect(state.setNotice).toHaveBeenLastCalledWith('Voice input is unavailable. You can still type.')
  expect(vi.getTimerCount()).toBe(0)
})

it('only speaks the supplied answer and makes microphone and playback mutually exclusive', () => {
  const { controls, recognitions, utterances, synthesis, state } = fixture()
  controls.toggleListening(vi.fn())
  controls.togglePlayback(1, 'Ari scored 16 at 4.3 overs.')
  const [first] = utterances
  expect(recognitions[0].abort.mock.invocationCallOrder[0]).toBeLessThan(synthesis.speak.mock.invocationCallOrder[0])
  expect(first.text).toBe('Ari scored 16 at 4.3 overs.')
  const lateEnd = first.onend
  const english = { lang: 'en-GB', default: true }
  const indian = { lang: 'en-IN' }
  synthesis.getVoices.mockReturnValue([english, indian])
  controls.togglePlayback(2, 'The stored match data is insufficient.')
  expect(synthesis.cancel).toHaveBeenCalledTimes(1)
  expect(utterances[1]).toMatchObject({ text: 'The stored match data is insufficient.', voice: indian, rate: 0.95, pitch: 1 })
  lateEnd()
  expect(state.setPlayingId).toHaveBeenLastCalledWith(2)
  controls.togglePlayback(2, utterances[1].text)
  expect(synthesis.cancel).toHaveBeenCalledTimes(2)
  expect(state.setPlayingId).toHaveBeenLastCalledWith(null)
  controls.togglePlayback(1, first.text)
  controls.toggleListening(vi.fn())
  expect(synthesis.cancel.mock.invocationCallOrder[2]).toBeLessThan(recognitions[1].start.mock.invocationCallOrder[0])
  controls.reset()
})

it('releases playback on end, error, startup timeout, reset and unmount', () => {
  vi.useFakeTimers()
  const { controls, utterances, synthesis, state } = fixture()
  controls.togglePlayback(1, 'First answer')
  utterances[0].onstart()
  expect(vi.getTimerCount()).toBe(0)
  utterances[0].onend()
  expect(state.setPlayingId).toHaveBeenLastCalledWith(null)
  controls.togglePlayback(2, 'Second answer')
  utterances[1].onerror()
  expect(state.setNotice).toHaveBeenLastCalledWith('Could not play this answer. Try again.')
  controls.togglePlayback(3, 'Third answer')
  vi.advanceTimersByTime(8_000)
  expect(synthesis.cancel).toHaveBeenCalledTimes(1)
  controls.togglePlayback(4, 'Fourth answer')
  controls.syncPlayback([{ id: 4, status: 'verified' }, { id: 5, status: 'reset' }])
  expect(synthesis.cancel).toHaveBeenCalledTimes(2)
  controls.togglePlayback(5, 'Retry your question to start a new conversation.')
  const lateError = utterances[4].onerror
  controls.reset(false)
  lateError()
  expect(synthesis.cancel).toHaveBeenCalledTimes(3)
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps transcription, playback and the existing request flow separate', async () => {
  const { controls, recognitions } = fixture()
  const sendQuestion = vi.fn().mockResolvedValue({
    answer: 'Ari scored 16.', status: 'fallback', conversationId: 'fixture-chat',
  })
  const store = createAskConversation({
    matchId: 'demo', cycle: 1, cooldown: { until: 0 }, isCurrent: () => true, sendQuestion,
  })
  let draft = ''
  controls.toggleListening((text) => { draft = text })
  recognitions[0].onresult(result('What is the current score?'))
  expect(sendQuestion).not.toHaveBeenCalled()
  await store.getState().send(draft)
  expect(sendQuestion).toHaveBeenCalledTimes(1)
  const turn = store.getState().turns[0]
  controls.togglePlayback(turn.id, turn.text)
  expect(sendQuestion).toHaveBeenCalledTimes(1)
  controls.reset()
  await store.getState().send('And the run rate?')
  expect(sendQuestion.mock.lastCall[2].conversationId).toBe('fixture-chat')
  store.getState().clear()
  expect(store.getState().turns).toEqual([])
})

it('shows playback controls only for a completed answer with synthesis available', () => {
  const turn = { id: 1, question: 'Top scorer?', text: 'Ari scored 16.', label: 'Answer from match data', status: 'fallback' }
  const markup = (props) => renderToStaticMarkup(<AskTurn turn={turn} {...props} />)
  expect(markup()).not.toContain('Read answer aloud')
  expect(markup({ voice: { playingId: null } })).toContain('aria-label="Read answer aloud"')
  expect(markup({ voice: { playingId: 1 } })).toContain('aria-label="Stop reading answer"')
  expect(markup({ voice: {}, turn: { ...turn, status: 'pending' } })).not.toContain('Read answer aloud')
  expect(markup({ voice: {}, turn: { ...turn, status: 'error' } })).not.toContain('Read answer aloud')
})
