import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, Maximize2, MessageCircle, Mic, Send, Square, Trash2, Volume2, X } from 'lucide-react'
import { useStore } from 'zustand'
import { useAskVoice } from '../hooks/useAskVoice.js'
import { useAuthStore } from '../stores/authStore.js'
import { useMatchStore } from '../stores/matchStore.js'
import { ASK_QUESTION_LIMIT, createAskConversation } from '../stores/askConversation.js'
import { askSuggestions } from '../utils/askMatch.js'
import { cn } from '../utils/format.js'
import { SectionCard } from './SectionCard.jsx'

const toolButton = 'inline-flex min-h-11 items-center gap-1.5 lg:min-h-9 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-50'

const headerTool = 'min-w-10 justify-center'
const headerToolLabel = 'sr-only sm:not-sr-only lg:sr-only xl:not-sr-only'
const voiceFocus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

export function AskMatch({ visible = true }) {
  const matchId = useMatchStore((state) => state.activeMatchId)
  const cycle = useMatchStore((state) => state.currentMatch?.cycle)
  const token = useAuthStore((state) => state.token)
  const userId = useAuthStore((state) => state.user?.id)
  return <AskSession key={`${userId ?? ''}:${token ?? ''}`} {...{ token, userId, matchId, cycle, visible }} />
}

function AskSession(props) {
  // The API rate limit belongs to the account, even when its match or cycle changes.
  const [cooldown] = useState(() => ({ until: 0 }))
  return <AskConversation key={`${props.matchId}:${props.cycle}`} {...props} cooldown={cooldown} />
}

function AskConversation({ matchId, cycle, token, userId, cooldown, visible }) {
  const [draft, setDraft] = useState('')
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef(null)
  const expandButton = useRef(null)
  const headingId = useId()
  const [store] = useState(() => createAskConversation({
    matchId, cycle, cooldown,
    isCurrent: () => {
      const session = useAuthStore.getState()
      const match = useMatchStore.getState()
      return Boolean(token) && session.token === token && session.user?.id === userId &&
        match.activeMatchId === matchId && match.currentMatch?.matchId === matchId &&
        match.currentMatch?.cycle === cycle
    },
  }))
  const conversation = useStore(store)
  const offline = useMatchStore((state) => state.syncStatus === 'offline')
  const hasBalls = useMatchStore((state) => Boolean(state.currentMatch?.legalBalls || state.currentMatch?.deliveryAttempts))
  const hasOver = useMatchStore((state) => state.currentMatch?.legalBalls >= 6)
  const completed = useMatchStore((state) => state.currentMatch?.status === 'completed')
  const chase = useMatchStore((state) => state.currentMatch?.target > 0)
  const ready = Boolean(token) && cycle != null
  const retrySeconds = useRetryCountdown(conversation.retryAt)
  const voice = useAskVoice(visible, expanded, draft,
    !ready || offline || conversation.pending || retrySeconds > 0, conversation.turns)

  useEffect(() => () => store.getState().cancel(), [store])
  useLayoutEffect(() => {
    if (expanded && !dialog.current.open) dialog.current.showModal()
  }, [expanded])

  function clear() {
    voice.reset()
    conversation.clear()
    setDraft('')
  }

  function submit(event) {
    event.preventDefault()
    if (!ready || offline || retrySeconds || store.getState().pending || !draft.trim()) return
    const sending = conversation.send(draft)
    if (store.getState().pending) setDraft('')
    void sending
  }

  const common = {
    ...conversation, ready, offline, draft, setDraft, retrySeconds, submit, voice,
    suggestionOptions: { hasBalls, hasOver, chase, completed, followUp: conversation.turns.length > 0 },
  }

  return (
    <SectionCard
      id="ask"
      title="Ask the Match"
      icon={MessageCircle}
      className="dashboard-fill [&_.card-header]:gap-2"
      bodyClassName="lg:flex lg:flex-col lg:py-3"
      action={
        <>
          <button
            ref={expandButton}
            type="button"
            className={cn(toolButton, headerTool)}
            aria-haspopup="dialog"
            onClick={() => setExpanded(true)}
          >
            <Maximize2 size={14} aria-hidden="true" />
            <span className={headerToolLabel}>Expand</span>
          </button>
          <ClearButton compact disabled={!conversation.turns.length && !draft} onClick={clear} />
        </>
      }
    >
      <ConversationView {...common} visible={visible && !expanded} />
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onCancel={() => voice.reset()}
        onClose={() => {
          setExpanded(false)
          if (visible) expandButton.current?.focus({ preventScroll: true })
        }}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-2xl overflow-hidden rounded-2xl border border-line bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/70"
      >
        {expanded && (
          <div className="flex max-h-[calc(100dvh-1.5rem)] min-w-0 flex-col overflow-y-auto p-3 sm:p-5">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-1">
              <h2 id={headingId} className="flex items-center gap-2 font-display text-lg font-bold">
                <MessageCircle size={18} className="text-ai" aria-hidden="true" /> Ask the Match
              </h2>
              <div className="flex items-center gap-1">
                <ClearButton disabled={!conversation.turns.length && !draft} onClick={clear} />
                <button type="button" className={toolButton} aria-label="Close conversation" onClick={() => {
                  voice.reset()
                  dialog.current.close()
                }}>
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </header>
            <ConversationView {...common} visible={visible} expanded />
          </div>
        )}
      </dialog>
    </SectionCard>
  )
}

function ClearButton({ compact = false, disabled, onClick }) {
  return (
    <button type="button" className={cn(toolButton, compact && headerTool)} disabled={disabled} onClick={onClick}>
      <Trash2 size={14} aria-hidden="true" />
      <span className={compact ? headerToolLabel : undefined}>Clear chat</span>
    </button>
  )
}

function useRetryCountdown(retryAt) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    if (retryAt <= Date.now()) return
    const timer = setInterval(() => {
      const time = Date.now()
      setNow(time)
      if (time >= retryAt) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [retryAt])
  return Math.max(0, Math.ceil((retryAt - now) / 1000))
}

function ConversationView({
  turns, pending, send, retry, ready, offline, draft, setDraft, retrySeconds, submit,
  suggestionOptions, voice, visible, expanded = false,
}) {
  const list = useRef(null)
  const input = useRef(null)
  const followLatest = useRef(true)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  const inputId = useId()
  const noticeId = useId()
  const sendingBlocked = !ready || offline || pending || retrySeconds > 0
  const suggestions = askSuggestions({ ...suggestionOptions, expanded })
  const prefix = draft && !/\s$/.test(draft) ? `${draft} ` : draft
  const MicIcon = voice.recognizing ? Square : Mic

  function transcribe() {
    voice.toggleListening((transcript) => {
      const spoken = transcript.slice(0, ASK_QUESTION_LIMIT - prefix.length)
        .replace(/[\uD800-\uDBFF]$/, '').trimEnd()
      if (spoken) setDraft(prefix + spoken)
      input.current?.focus({ preventScroll: true })
    })
  }

  function latest() {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
    followLatest.current = true
    setAwayFromLatest(false)
  }

  useLayoutEffect(() => {
    if (!turns.length) {
      followLatest.current = true
      setAwayFromLatest(false)
    }
    if (visible && followLatest.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [turns, visible])

  return (
    <div className={cn('min-w-0', !expanded && 'lg:flex lg:grow lg:flex-col')}>
      <div className={cn('relative', !expanded && 'lg:flex lg:grow lg:flex-col')}>
        <div
          ref={list}
          aria-label="Private Ask the Match conversation"
          role="log"
          aria-live={visible ? 'polite' : 'off'}
          aria-relevant="additions text"
          tabIndex={0}
          className={cn(
            'min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface-2/35 p-3 focus-visible:outline-primary',
            expanded ? 'min-h-36 max-h-[min(44dvh,28rem)]' : 'min-h-24 max-h-48 lg:min-h-16 lg:max-h-40 lg:grow lg:p-2.5',
          )}
          onScroll={() => {
            const node = list.current
            const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 40
            followLatest.current = nearBottom
            setAwayFromLatest(!nearBottom)
          }}
        >
          {turns.length ? (
            <ol className="space-y-4">
              {turns.map((turn, index) => (
                <AskTurn
                  key={turn.id}
                  turn={turn}
                  voice={visible && voice.canSpeak ? voice : undefined}
                  canRetry={!sendingBlocked}
                  onRetry={() => {
                    if (index === turns.length - 1) void retry(turn.id)
                    else void send(turn.question)
                  }}
                  latest={index === turns.length - 1}
                />
              ))}
            </ol>
          ) : (
            <div className="grid min-h-16 place-content-center justify-items-center gap-2 text-center text-sm text-muted lg:min-h-10">
              <p>{ready ? 'Ask a question about the match.' : 'Sign in to ask a question about the match.'}</p>
            </div>
          )}
        </div>
        {awayFromLatest && turns.length > 0 && (
          <button type="button" className="btn btn-secondary absolute bottom-2 right-3 z-10 shadow-md" onClick={latest}>
            Latest messages
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5 lg:mt-2" role="group" aria-label="Suggested questions">
        {suggestions.map(([label, question]) => (
          <button
            key={label}
            type="button"
            className="btn btn-secondary h-auto min-h-9 rounded-full px-2.5 py-1 text-xs disabled:opacity-50"
            disabled={!ready}
            onClick={() => {
              setDraft(question)
              input.current?.focus()
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form className="mt-3 lg:mt-2" onSubmit={submit}>
        <label htmlFor={inputId} className="sr-only">Ask a question about the match</label>
        <div className="flex min-w-0 items-center gap-2">
          <input
            ref={input}
            id={inputId}
            className="field min-w-0 flex-1"
            placeholder={turns.length ? 'Ask a follow-up' : 'What is the current score?'}
            maxLength={ASK_QUESTION_LIMIT}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={!ready}
            aria-describedby={retrySeconds > 0 || offline ? noticeId : undefined}
          />
          {visible && voice.canListen && (
            <button
              type="button"
              className={cn('btn btn-secondary w-11 shrink-0 px-0!', voiceFocus, voice.recognizing && 'text-primary')}
              aria-label={voice.recognizing ? 'Cancel voice input' : 'Start voice input'}
              disabled={!voice.recognizing && (sendingBlocked || prefix.length >= ASK_QUESTION_LIMIT)}
              onClick={transcribe}
            >
              <MicIcon size={16} aria-hidden="true" />
            </button>
          )}
          <button type="submit" className="btn btn-primary shrink-0 disabled:opacity-50" aria-label="Send question"
            disabled={sendingBlocked || !draft.trim()} aria-busy={pending}>
            <Send size={16} aria-hidden="true" />
          </button>
        </div>
        <p role="status" className={visible && voice.notice ? 'mt-2 text-xs text-muted' : 'sr-only'}>
          {visible ? voice.notice : ''}
        </p>
        {(retrySeconds > 0 || offline) && (
          <p id={noticeId} className="mt-2 text-xs text-muted" role="status">
            {offline ? 'You are offline. Reconnect to send a question.' : `You can send another question in ${retrySeconds}s.`}
          </p>
        )}
      </form>
    </div>
  )
}

export function AskTurn({ turn, canRetry, onRetry, latest, voice }) {
  const pending = turn.status === 'pending'
  const ai = turn.status === 'verified'
  const playing = voice?.playingId === turn.id
  const SpeakerIcon = playing ? Square : Volume2
  return (
    <li className="flex min-w-0 flex-col gap-2">
      <p className="max-w-[92%] self-end whitespace-pre-wrap rounded-lg rounded-br-sm bg-primary/10 px-3 py-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
        <span className="sr-only">You: </span>{turn.question}
      </p>
      <div className="min-w-0 max-w-[96%] self-start rounded-lg rounded-bl-sm border border-line bg-surface px-3 py-2.5">
        {!pending && (
          <div className={cn('mb-1 flex items-center gap-1.5 text-xs font-semibold', ai ? 'text-ai' : 'text-muted')}>
            <p>{turn.label}</p>
            {voice && turn.text && turn.status !== 'error' && (
              <button
                type="button"
                className={cn('ml-auto inline-flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-2 hover:text-foreground',
                  voiceFocus, playing && 'text-primary')}
                aria-label={playing ? 'Stop reading answer' : 'Read answer aloud'}
                onClick={() => voice.togglePlayback(turn.id, turn.text)}
              >
                <SpeakerIcon size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {pending ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <LoaderCircle size={15} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" /> Checking match data…
          </p>
        ) : (
          <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{turn.text}</p>
        )}
        {!!turn.metadata?.length && <p className="mt-2 text-xs text-muted">{turn.metadata.join(' · ')}</p>}
        {turn.retryable && (
          <button type="button" className="mt-2 text-xs font-semibold text-primary underline disabled:text-muted"
            disabled={!canRetry} onClick={onRetry}>
            {latest ? 'Retry question' : 'Ask again'}
          </button>
        )}
      </div>
    </li>
  )
}
