import { Send } from 'lucide-react'

export function AskMatch() {
  return (
    <div>
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Ask the Match is not connected yet. No generated answers or suggested questions are shown.
      </p>

      <div className="flex min-h-20 items-center justify-center rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted" role="status">
        Match questions will be available when verified-data Q&amp;A is implemented.
      </div>

      <form className="mt-3">
        <label htmlFor="ask-match-question" className="sr-only">
          Ask a question about the match
        </label>
        <div className="flex items-center gap-2">
          <input
            id="ask-match-question"
            type="text"
            className="field min-w-0 flex-1"
            placeholder="Questions are not available yet"
            disabled
          />
          <button
            type="submit"
            className="btn btn-primary shrink-0 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Ask the Match"
            disabled
          >
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>
      </form>
    </div>
  )
}
