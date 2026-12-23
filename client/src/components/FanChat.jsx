import { Send, ShieldCheck } from 'lucide-react'

export function FanChat() {
  return (
    <div>
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Fan chat, moderation and rate limiting are not connected yet. No sample messages are shown.
      </p>

      <div className="flex min-h-20 items-center justify-center rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted" role="status">
        There are no match messages to display.
      </div>

      <form className="mt-3">
        <label htmlFor="fan-chat-message" className="sr-only">
          Message for the fan chat
        </label>
        <div className="flex items-center gap-2">
          <input
            id="fan-chat-message"
            type="text"
            className="field min-w-0 flex-1"
            placeholder="Chat is not available yet"
            disabled
          />
          <button
            type="submit"
            className="btn btn-primary shrink-0 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Send message"
            disabled
          >
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
          <ShieldCheck size={13} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          Sending is disabled until chat and moderation are implemented.
        </p>
      </form>
    </div>
  )
}
