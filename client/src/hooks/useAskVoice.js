import { useLayoutEffect, useState } from 'react'

const LISTEN_LIMIT_MS = 12_000
const PLAYBACK_START_LIMIT_MS = 8_000
const NO_SPEECH = 'No speech detected. Try again.'
const INPUT_UNAVAILABLE = 'Voice input is unavailable. You can still type.'
const PLAYBACK_UNAVAILABLE = 'Could not play this answer. Try again.'
const recognitionErrors = new Map([
  ['not-allowed', 'Allow microphone access to use voice questions.'],
  ['service-not-allowed', INPUT_UNAVAILABLE],
  ['audio-capture', 'Microphone unavailable.'],
  ['no-speech', NO_SPEECH],
  ['aborted', 'Voice input stopped. Try again.'],
])

export function useAskVoice(visible, expanded, draft, sendingBlocked, turns) {
  const [notice, setNotice] = useState('')
  const [recognizing, setRecognizing] = useState(false)
  const [playingId, setPlayingId] = useState(null)
  const [controls] = useState(() => createAskVoice(
    typeof window === 'undefined' ? undefined : window,
    { setNotice, setRecognizing, setPlayingId },
  ))

  useLayoutEffect(() => () => controls.reset(false), [controls])
  useLayoutEffect(() => controls.reset(), [controls, visible, expanded])
  useLayoutEffect(() => controls.cancelListening(), [controls, draft, sendingBlocked])
  useLayoutEffect(() => controls.syncPlayback(turns), [controls, turns])

  return { ...controls, notice, recognizing, playingId }
}

export function createAskVoice(browser, { setNotice, setRecognizing, setPlayingId }) {
  const Recognition = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition
  const Utterance = browser?.SpeechSynthesisUtterance
  const synthesis = browser?.speechSynthesis
  const canListen = typeof Recognition === 'function'
  const canSpeak = typeof Utterance === 'function' &&
    typeof synthesis?.speak === 'function' && typeof synthesis?.cancel === 'function'
  let listening
  let playback

  function finishListening(session, notice, abort, publish = true) {
    if (listening !== session) return
    listening = undefined
    clearTimeout(session.timer)
    const { recognition } = session
    recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null
    if (abort) recognition.abort()
    if (publish) {
      setRecognizing(false)
      setNotice(notice)
    }
  }

  function cancelListening(publish = true) {
    if (listening) finishListening(listening, '', true, publish)
  }

  function stopPlayback(publish = true, notice = '', cancel = true) {
    if (!playback) return
    const { utterance, timer } = playback
    playback = undefined
    clearTimeout(timer)
    utterance.onstart = utterance.onend = utterance.onerror = null
    if (cancel) synthesis.cancel()
    if (publish) {
      setPlayingId(null)
      setNotice(notice)
    }
  }

  function toggleListening(onTranscript) {
    if (!canListen) return
    if (listening) {
      cancelListening()
      return
    }
    stopPlayback()
    setNotice('')
    try {
      // Each explicit attempt owns its handlers. A queued event from an earlier
      // attempt must never reach the composer for a newer one.
      const recognition = new Recognition()
      recognition.lang = 'en-IN'
      recognition.continuous = false
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      const session = { recognition }
      listening = session
      recognition.onstart = () => {
        if (listening === session) setNotice('Listening…')
      }
      recognition.onresult = (event) => {
        if (listening !== session) return
        const result = event.results[event.resultIndex]
        if (!result?.isFinal) return
        const transcript = result[0]?.transcript?.trim()
        finishListening(session, transcript ? '' : NO_SPEECH, true)
        if (transcript) onTranscript(transcript)
      }
      recognition.onerror = (event) => {
        finishListening(session, recognitionErrors.get(event.error) ?? INPUT_UNAVAILABLE, true)
      }
      recognition.onend = () => finishListening(session, NO_SPEECH, false)
      session.timer = setTimeout(() => finishListening(session, NO_SPEECH, true), LISTEN_LIMIT_MS)
      setRecognizing(true)
      recognition.start()
    } catch (error) {
      const notice = error?.name === 'NotAllowedError' ? recognitionErrors.get('not-allowed') : INPUT_UNAVAILABLE
      if (listening) finishListening(listening, notice, false)
      else setNotice(notice)
    }
  }

  function togglePlayback(id, text) {
    if (!canSpeak) return
    if (playback?.id === id) {
      stopPlayback()
      return
    }
    cancelListening()
    stopPlayback()
    setNotice('')
    try {
      const utterance = new Utterance(text)
      const voices = synthesis.getVoices?.() ?? []
      const english = voices.filter((voice) => /^en(?:-|$)/i.test(voice.lang))
      const voice = english.find((voice) => /^en-IN$/i.test(voice.lang)) ??
        english.find((voice) => voice.default) ?? english[0]
      if (voice) {
        utterance.voice = voice
        utterance.lang = voice.lang
      }
      utterance.rate = 0.95
      utterance.pitch = 1
      const session = { id, utterance }
      playback = session
      const finish = (notice, cancel = false) => {
        if (playback === session) stopPlayback(true, notice, cancel)
      }
      utterance.onstart = () => {
        if (playback === session) clearTimeout(session.timer)
      }
      utterance.onend = () => finish('')
      utterance.onerror = () => finish(PLAYBACK_UNAVAILABLE)
      session.timer = setTimeout(() => finish(PLAYBACK_UNAVAILABLE, true), PLAYBACK_START_LIMIT_MS)
      setPlayingId(id)
      synthesis.speak(utterance)
    } catch {
      stopPlayback()
      setNotice(PLAYBACK_UNAVAILABLE)
    }
  }

  function reset(publish = true) {
    cancelListening(publish)
    stopPlayback(publish)
    if (publish) setNotice('')
  }

  function syncPlayback(turns) {
    if (playback && (
      turns.at(-1)?.status === 'reset' ||
      !turns.some((turn) => turn.id === playback.id && turn.status !== 'pending')
    )) stopPlayback()
  }

  return { canListen, canSpeak, toggleListening, togglePlayback, cancelListening, syncPlayback, reset }
}
