import { createStore } from 'zustand/vanilla'
import { askMatch } from '../services/matchApi.js'
import { askRetryDeadline, presentAskReply } from '../utils/askMatch.js'

export const ASK_HISTORY_LIMIT = 8
export const ASK_QUESTION_LIMIT = 160

export function createAskConversation({
  matchId, cycle, isCurrent, cooldown, sendQuestion = askMatch, now = Date.now,
}) {
  let activeRequest
  let conversationId
  let nextId = 0

  return createStore((set, get) => {
    async function send(question, retryId) {
      const text = question.trim()
      if (!isCurrent() || activeRequest || now() < cooldown.until ||
          !text || text.length > ASK_QUESTION_LIMIT) return

      const last = get().turns.at(-1)
      if (retryId !== undefined && (last?.id !== retryId || !last.retryable)) return

      const id = retryId ?? ++nextId
      const pending = { id, question: text, status: 'pending' }
      const controller = new AbortController()
      activeRequest = controller
      set((state) => ({
        pending: true,
        turns: [...(retryId === undefined ? state.turns : state.turns.slice(0, -1)), pending].slice(-ASK_HISTORY_LIMIT),
      }))
      const acceptsResponse = () => activeRequest === controller && !controller.signal.aborted && isCurrent()
      const finish = (reply) => set((state) => ({
        turns: state.turns.map((turn) => turn.id === id ? { ...turn, ...reply } : turn),
      }))

      try {
        const data = await sendQuestion(matchId, text, {
          conversationId, signal: controller.signal, withMetadata: true,
        })
        if (!acceptsResponse()) return
        const reply = presentAskReply(data, cycle)
        if (reply.status === 'reset') conversationId = undefined
        else if (typeof data.conversationId === 'string' && data.conversationId) conversationId = data.conversationId
        finish({ ...reply, retryable: reply.status === 'reset' || reply.status === 'unavailable' })
      } catch (error) {
        if (!acceptsResponse()) return
        const code = error.response?.status
        const moderation = code === 422 && error.response?.data?.error?.code === 'ASK_QUESTION_REJECTED'
        if (code === 429) {
          cooldown.until = askRetryDeadline(error.response.headers, now())
          set({ retryAt: cooldown.until })
          finish({ status: 'error', label: 'Question limit reached', text: 'Too many questions. You can retry after the cooldown.', retryable: true })
        } else if (moderation) {
          finish({ status: 'refusal', label: 'Question declined', text: 'The question did not pass moderation.' })
        } else if (code === 401 || code === 403) {
          finish({ status: 'error', label: 'Access unavailable', text: 'Sign in with an authorized account to ask a question.' })
        } else if (!code || code >= 500) {
          finish({
            status: 'error',
            label: 'Answer unavailable',
            text: error.code === 'ECONNABORTED' ? 'The request timed out. Try again.'
              : !code ? 'The answer could not be loaded. Check your connection and try again.'
                : 'Ask the Match is temporarily unavailable. Try again shortly.',
            retryable: true,
          })
        } else {
          finish({ status: 'error', label: 'Question could not be sent', text: 'Try rephrasing the question.' })
        }
      } finally {
        if (activeRequest === controller) {
          activeRequest = undefined
          if (isCurrent()) set({ pending: false })
        }
      }
    }

    return {
      turns: [],
      pending: false,
      retryAt: cooldown.until,
      send,
      retry(id) {
        const last = get().turns.at(-1)
        if (last?.id === id && last.retryable) return send(last.question, id)
      },
      cancel() {
        activeRequest?.abort()
        activeRequest = undefined
      },
      clear() {
        get().cancel()
        conversationId = undefined
        set({ turns: [], pending: false })
      },
    }
  })
}
