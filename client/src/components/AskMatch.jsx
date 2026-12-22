import { useState } from 'react'
import { Send } from 'lucide-react'
import { demoMatch } from '../data/demoMatch.js'
import { StatusBadge } from './StatusBadge.jsx'

function SampleAnswer({ badge, tone, sample, label }) {
  return (
    <div className="surface-tile p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">{label}</p>
        <StatusBadge tone={tone} dot={tone === 'warning'}>
          {badge}
        </StatusBadge>
      </div>
      <p className="mt-2 text-sm font-semibold leading-snug">{sample.question}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{sample.answer}</p>
      <p className="mt-2 text-[11px] text-muted">{sample.source}</p>
    </div>
  )
}

export function AskMatch() {
  const { askPreview } = demoMatch
  const [question, setQuestion] = useState('')
  const [notice, setNotice] = useState('')

  function handleSubmit(event) {
    event.preventDefault()
    setNotice(
      "Ask the Match isn't connected yet. No question was sent — the examples on this panel are static preview states.",
    )
  }

  return (
    <div>
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Static example states. AI question answering is not connected in this phase.
      </p>

      <div className="space-y-2.5">
        <SampleAnswer
          label="Answered example"
          badge="Sample answer"
          tone="primary"
          sample={askPreview.verified}
        />
        <SampleAnswer
          label="Unsupported question example"
          badge="Not in match data"
          tone="warning"
          sample={askPreview.unsupported}
        />
      </div>

      <div className="mt-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted">
          Suggested questions
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested questions">
          {askPreview.suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => {
                setQuestion(suggestion)
                setNotice('')
              }}
              className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-left text-xs text-foreground transition-colors hover:border-primary/50 hover:text-primary"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-3">
        <label htmlFor="ask-match-question" className="sr-only">
          Ask a question about the match
        </label>
        <div className="flex items-center gap-2">
          <input
            id="ask-match-question"
            type="text"
            className="field min-w-0 flex-1"
            placeholder="Ask about the demo match"
            value={question}
            maxLength={200}
            onChange={(event) => {
              setQuestion(event.target.value)
              if (notice) setNotice('')
            }}
          />
          <button type="submit" className="btn btn-primary shrink-0 px-4" aria-label="Ask the Match">
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>

        <div className="mt-2" aria-live="polite">
          {notice && (
            <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-warning">
              {notice}
            </p>
          )}
        </div>
      </form>
    </div>
  )
}
