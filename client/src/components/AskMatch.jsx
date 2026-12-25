import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { askMatch } from '../services/matchApi.js'
import { useMatchStore } from '../stores/matchStore.js'
import { useAuthStore } from '../stores/authStore.js'
import { getApiErrorMessage } from '../utils/format.js'

export function AskMatch() {
  const matchId = useMatchStore((state) => state.activeMatchId)
  const userId = useAuthStore((state) => state.user?.id)
  return <AskComposer key={`${matchId}:${userId ?? ''}`} matchId={matchId} signedIn={Boolean(userId)} />
}

function AskComposer({ matchId, signedIn }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])

  async function submit(event) {
    event.preventDefault()
    if (!signedIn || !question.trim() || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError('')
    setAnswer('')
    try {
      const response = await askMatch(matchId, question.trim(), { signal: controller.signal })
      if (!controller.signal.aborted) setAnswer(response)
    } catch (failure) {
      if (!controller.signal.aborted) setError(getApiErrorMessage(failure))
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <div>
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Ask about the score, top scorer, wickets, run rate, last over, or chase target.
      </p>

      <div className="flex min-h-20 items-center justify-center rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted" role="status">
        {pending ? 'Checking match data…' : answer || 'Answers use recorded match data.'}
      </div>
      {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}

      <form className="mt-3" onSubmit={submit}>
        <label htmlFor="ask-match-question" className="sr-only">
          Ask a question about the match
        </label>
        <div className="flex items-center gap-2">
          <input
            id="ask-match-question"
            type="text"
            className="field min-w-0 flex-1"
            placeholder={signedIn ? 'What is the current score?' : 'Sign in to ask a question'}
            maxLength={160}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            disabled={!signedIn || pending}
          />
          <button
            type="submit"
            className="btn btn-primary shrink-0 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Ask the Match"
            disabled={!signedIn || pending || !question.trim()}
          >
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>
      </form>
    </div>
  )
}
