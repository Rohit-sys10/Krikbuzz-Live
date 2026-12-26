import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { askMatch } from '../services/matchApi.js'
import { useMatchStore } from '../stores/matchStore.js'
import { useAuthStore } from '../stores/authStore.js'
import { askRetryDeadline, describeAskAnswer } from '../utils/askMatch.js'
import { getApiErrorMessage } from '../utils/format.js'

const SUGGESTIONS = [
  ['Current score', 'What is the current score?'],
  ['Top scorer', 'Who is the top scorer?'],
  ['Last over', 'How many runs were scored in the last completed over?'],
  ['Chase', 'How many runs are needed to win the chase?'],
]

export function AskMatch() {
  const matchId = useMatchStore((state) => state.activeMatchId)
  const cycle = useMatchStore((state) => state.currentMatch?.cycle)
  const token = useAuthStore((state) => state.token)
  return <AskSession key={token ?? ''} token={token} matchId={matchId} cycle={cycle} />
}

function AskSession({ token, matchId, cycle }) {
  const [retryAt, setRetryAt] = useState(0)
  return (
    <AskComposer key={`${matchId}:${cycle}`} matchId={matchId} cycle={cycle}
      token={token} retryAt={retryAt} setRetryAt={setRetryAt} />
  )
}

function AskComposer({ matchId, cycle, token, retryAt, setRetryAt }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState(null)
  const [exchanges, setExchanges] = useState([])
  const conversationId = useRef(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [now, setNow] = useState(Date.now)
  const request = useRef(null)
  const input = useRef(null)
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000))
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (retryAt <= Date.now()) return
    const timer = setInterval(() => {
      const currentTime = Date.now()
      setNow(currentTime)
      if (currentTime >= retryAt) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [retryAt])

  async function submit(event) {
    event.preventDefault()
    if (!token || cycle == null || !question.trim() || request.current || Date.now() < retryAt) return
    const controller = new AbortController()
    request.current = controller
    const isCurrent = () => {
      const match = useMatchStore.getState().currentMatch
      return !controller.signal.aborted && match?.matchId === matchId && match.cycle === cycle &&
        useAuthStore.getState().token === token
    }
    setPending(true)
    setError('')
    setAnswer(null)
    try {
      const submitted = question.trim()
      const response = await askMatch(matchId, submitted, {
        signal: controller.signal, conversationId: conversationId.current, withMetadata: true,
      })
      if (!isCurrent()) return
      const next = describeAskAnswer(response.answer, cycle, response.status)
      if (response.status === 'reset') {
        conversationId.current = null
        setExchanges([])
      } else {
        if (response.conversationId) conversationId.current = response.conversationId
        setExchanges((previous) => [...previous, { question: submitted, ...next }].slice(-5))
        setQuestion('')
      }
      setAnswer(next)
    } catch (failure) {
      if (!isCurrent()) return
      const { status, headers, data } = failure.response ?? {}
      if (status === 429) {
        const time = Date.now()
        setNow(time)
        setRetryAt(askRetryDeadline(headers, time))
        setError('Too many questions.')
      } else if (status === 401 || status === 403) {
        setError(status === 401 ? 'Sign in again to ask a question.' : 'Your account cannot ask questions.')
      } else if (status === 422 && data?.error?.code === 'ASK_QUESTION_REJECTED') {
        setAnswer({ label: 'Question declined', text: 'The question did not pass moderation.' })
      } else if (status === 503) {
        setError('Ask the Match is temporarily unavailable. Try again shortly.')
      } else {
        setError(getApiErrorMessage(failure))
      }
    } finally {
      request.current = null
      if (isCurrent()) setPending(false)
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2" aria-label="Suggested questions">
        {SUGGESTIONS.map(([label, suggestion]) => (
          <button key={label} type="button" className="btn btn-secondary px-2 py-1 text-xs"
            disabled={!token || pending}
            onClick={() => { setQuestion(suggestion); input.current?.focus() }}>
            {label}
          </button>
        ))}
      </div>

      {exchanges.length > 1 && (
        <details className="mb-3 text-xs text-muted">
          <summary className="cursor-pointer">Earlier questions</summary>
          <ol className="mt-2 max-h-36 space-y-2 overflow-auto">
            {exchanges.slice(0, answer ? -1 : exchanges.length).map((entry, index) => (
              <li key={index} className="break-words">
                <p className="font-semibold text-foreground">{entry.question}</p>
                <p>{entry.text}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
      <div className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-muted" role="status">
        {answer && <span className="text-xs font-semibold">{answer.label}</span>}
        <span className="max-w-full break-words">{pending ? 'Checking match data…' : answer?.text ?? 'Answers use recorded match data.'}</span>
      </div>
      {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
      {retrySeconds > 0 && <p id="ask-retry" className="mt-2 text-xs text-muted">Try again in {retrySeconds}s.</p>}

      <form className="mt-3" onSubmit={submit}>
        <label htmlFor="ask-match-question" className="sr-only">Ask a question about the match</label>
        <div className="flex items-center gap-2">
          <input
            ref={input}
            id="ask-match-question"
            type="text"
            className="field min-w-0 flex-1"
            placeholder={token
              ? exchanges.length ? 'Ask a follow-up' : 'What is the current score?'
              : 'Sign in to ask a question'}
            maxLength={160}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            disabled={!token}
            readOnly={pending}
            aria-describedby={retrySeconds > 0 ? 'ask-retry' : undefined}
          />
          <button
            type="submit"
            className="btn btn-primary shrink-0 px-4 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Ask the Match"
            disabled={!token || cycle == null || pending || retrySeconds > 0 || !question.trim()}
          >
            <Send size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>
      </form>
    </div>
  )
}
