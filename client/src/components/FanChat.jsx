import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Send, ShieldCheck } from 'lucide-react'
import { useAuthStore } from '../stores/authStore.js'
import { getInitials } from '../utils/format.js'
import { CHAT_MAX_LENGTH, useChatStore } from '../stores/chatStore.js'
import { useMatchStore } from '../stores/matchStore.js'

const timestamp = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const fullTimestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function useRetryCountdown(retryAt) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (retryAt <= Date.now()) return
    const timer = setInterval(() => {
      tick((value) => value + 1)
      if (Date.now() >= retryAt) clearInterval(timer)
    }, 250)
    return () => clearInterval(timer)
  }, [retryAt])
  return Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
}

export function ChatMessage({ message, userId }) {
  const name = typeof message.sender?.name === 'string' ? message.sender.name : 'Former fan'
  const ownMessage = Boolean(userId && message.sender?.id === userId)
  const sentAt = new Date(message.createdAt)

  return (
    <li className="flex items-start gap-2 py-2 text-sm lg:py-1 [overflow-wrap:anywhere]">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[11px] font-bold text-muted" aria-hidden="true">
        {getInitials(name)}
      </span>
      <div className={`min-w-0 rounded-lg px-2.5 py-1.5 ${ownMessage ? 'bg-primary/10' : 'bg-surface'}`}>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
          <span className="font-semibold text-foreground">{name}{ownMessage && <span className="ml-1 text-primary">(You)</span>}</span>
          <time className="text-muted" dateTime={message.createdAt} title={fullTimestamp.format(sentAt)}>
            {timestamp.format(sentAt)}
          </time>
        </div>
        <p className="mt-0.5 whitespace-pre-wrap text-foreground">{message.text}</p>
      </div>
    </li>
  )
}

export function FanChat({ visible }) {
  const chat = useChatStore()
  const userId = useAuthStore((state) => state.user?.id)
  const activeMatchId = useMatchStore((state) => state.activeMatchId)
  const syncStatus = useMatchStore((state) => state.syncStatus)
  const offline = syncStatus === 'offline'
  const current = chat.matchId === activeMatchId
  const older = chat.olderMessages !== null
  const messages = older ? chat.olderMessages : chat.messages
  const retrySeconds = useRetryCountdown(chat.retryAt)
  const list = useRef(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    if (current && chat.historyStatus === 'idle') void chat.refresh(activeMatchId)
  }, [activeMatchId, current, chat.historyStatus, chat.refresh])

  useLayoutEffect(() => {
    if (visible && !older && stickToBottom.current && list.current) {
      list.current.scrollTop = list.current.scrollHeight
    }
  }, [messages, older, visible])

  useLayoutEffect(() => {
    if (older && list.current) list.current.scrollTop = 0
  }, [chat.olderMessages, older])

  function handleSubmit(event) {
    event.preventDefault()
    if (current && !offline) void chat.send()
  }

  if (!current) return <p className="text-sm text-muted" role="status">Loading chat…</p>

  return (
    <div>
      {syncStatus !== 'live' && (
        <p className="mb-2 text-xs text-muted" role="status">
          {offline ? 'You’re offline. Reconnect to send a message.' : 'Chat is reconnecting.'}
        </p>
      )}
      {chat.historyStatus === 'loading' && messages.length === 0 && (
        <p className="mb-2 text-xs text-muted" role="status">Loading chat history…</p>
      )}
      <div
        ref={list}
        tabIndex={0}
        className="min-h-16 max-h-48 overflow-y-auto overscroll-contain rounded-lg bg-surface-2/55 px-2 py-1 lg:min-h-12 lg:max-h-32"
        aria-label={older ? 'Older chat messages' : 'Recent chat messages'}
        onScroll={() => {
          const node = list.current
          if (!older && node) stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 32
        }}
      >
        {messages.length > 0 ? (
          <ol className="space-y-0.5" aria-live={older ? 'off' : 'polite'} aria-relevant="additions">
            {messages.map((message) => <ChatMessage key={message.id} message={message} userId={userId} />)}
          </ol>
        ) : chat.historyStatus === 'ready' && (
          <p className="py-4 text-center text-sm text-muted lg:py-2.5">No messages yet.</p>
        )}
      </div>
      {(older || chat.hasOlder) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {(older ? chat.olderCursor : chat.hasOlder) && (
            <button
              type="button"
              className="btn btn-secondary px-3 text-xs"
              disabled={chat.fetchingOlder || offline}
              onClick={() => void chat.loadOlder()}
            >
              {chat.fetchingOlder ? 'Loading older messages…' : 'Older messages'}
            </button>
          )}
          {older && (
            <button
              type="button"
              className="btn btn-secondary px-3 text-xs"
              onClick={() => {
                stickToBottom.current = true
                chat.showLive()
              }}
            >
              Back to recent messages
            </button>
          )}
        </div>
      )}
      {chat.historyError && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-danger">
          <p role="alert">{chat.historyError}</p>
          {chat.historyStatus === 'error' && (
            <button type="button" className="underline" disabled={offline} onClick={() => void chat.refresh(activeMatchId)}>
              Retry
            </button>
          )}
        </div>
      )}

      <form className="mt-2.5" onSubmit={handleSubmit} aria-busy={chat.sending}>
        <label htmlFor="fan-chat-message" className="sr-only">Message for the fan chat</label>
        <div className="flex items-center gap-2">
          <input
            id="fan-chat-message"
            type="text"
            className="field min-w-0 flex-1"
            placeholder="Write a message"
            value={chat.draft}
            maxLength={CHAT_MAX_LENGTH}
            onChange={(event) => chat.setDraft(event.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary shrink-0 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Send message"
            disabled={chat.sending || retrySeconds > 0 || offline || !chat.draft.trim()}
          >
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted" role="status">
          <ShieldCheck size={13} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          {chat.sending ? 'Checking message…' : 'Messages are moderated before posting.'}
        </p>
        {retrySeconds > 0 && (
          <p className="mt-1 text-xs text-danger" role="status">
            Too many messages. Try again in {retrySeconds}s.
          </p>
        )}
        {chat.sendError && <p className="mt-1 text-xs text-danger" role="alert">{chat.sendError}</p>}
      </form>
    </div>
  )
}
