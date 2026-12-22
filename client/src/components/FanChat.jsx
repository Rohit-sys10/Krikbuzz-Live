import { useState } from 'react'
import { Send, ShieldAlert, ShieldCheck } from 'lucide-react'
import { demoMatch } from '../data/demoMatch.js'
import { cn } from '../utils/format.js'

export function FanChat() {
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState('')

  function handleSubmit(event) {
    event.preventDefault()
    setNotice("Fan chat isn't connected yet. Your message was not sent.")
  }

  return (
    <div>
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Static chat preview. Live fan messages, AI moderation and rate limiting are not active in
        this phase.
      </p>

      <ul className="flex max-h-72 flex-col gap-2.5 overflow-y-auto pr-1" aria-label="Sample fan messages">
        {demoMatch.chatPreview.map((message) => (
          <li
            key={message.id}
            className={cn(
              'rounded-xl border px-3 py-2.5 text-sm',
              message.system ? 'border-warning/25 bg-warning/10' : 'border-line bg-surface-2',
            )}
          >
            {message.system ? (
              <p className="flex items-start gap-2 text-xs leading-relaxed text-warning">
                <ShieldAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{message.text}</span>
              </p>
            ) : (
              <>
                <p className="text-xs font-semibold text-primary">{message.name}</p>
                <p className="mt-0.5 leading-relaxed text-foreground/90">{message.text}</p>
              </>
            )}
          </li>
        ))}
      </ul>

      <form onSubmit={handleSubmit} className="mt-3">
        <label htmlFor="fan-chat-message" className="sr-only">
          Message for the fan chat
        </label>
        <div className="flex items-center gap-2">
          <input
            id="fan-chat-message"
            type="text"
            className="field min-w-0 flex-1"
            placeholder="Share your take on the match"
            value={draft}
            maxLength={280}
            onChange={(event) => {
              setDraft(event.target.value)
              if (notice) setNotice('')
            }}
            aria-describedby="fan-chat-feedback"
          />
          <button type="submit" className="btn btn-primary shrink-0 px-4" aria-label="Send message">
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>

        <div className="mt-2 flex items-start justify-between gap-3" id="fan-chat-feedback" aria-live="polite">
          {notice ? (
            <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-1.5 text-xs text-warning">
              {notice}
            </p>
          ) : (
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-primary/80" aria-hidden="true" />
              AI moderation and rate-limit feedback will appear here once chat is connected.
            </p>
          )}
          <span className="shrink-0 text-[11px] tabular-nums text-muted" aria-hidden="true">
            {draft.length}/280
          </span>
        </div>
      </form>
    </div>
  )
}
