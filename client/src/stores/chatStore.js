import { create } from 'zustand'
import { fetchChatHistory, postChatMessage } from '../services/chatApi.js'
import { useAuthStore } from './authStore.js'

export const CHAT_MAX_LENGTH = 280
export const MAX_LIVE_MESSAGES = 100
const PAGE_SIZE = 50

function compareMessages(a, b) {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id)
}

function mergeMessages(current, incoming, matchId, limit = MAX_LIVE_MESSAGES) {
  const byId = new Map(current.map((message) => [message.id, message]))
  for (const message of incoming) {
    if (message?.matchId === matchId && /^[a-f0-9]{24}$/.test(message.id) &&
        typeof message.text === 'string' && Number.isFinite(Date.parse(message.createdAt)) &&
        !byId.has(message.id)) byId.set(message.id, message)
  }
  return [...byId.values()].sort(compareMessages).slice(-limit)
}

function retryDeadline(headers, now) {
  const value = headers?.['retry-after']
  if (value == null) return now + 10_000
  const deadline = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value)
  return Number.isFinite(deadline) ? Math.max(now, deadline) : now + 10_000
}

const composer = { draft: '', sending: false, sendError: '', retryAt: 0 }
const emptyChat = {
  messages: [],
  hasOlder: false,
  olderMessages: null,
  olderCursor: null,
  fetchingOlder: false,
  historyStatus: 'idle',
  historyError: '',
}

export function createChatStore({
  fetchHistory = fetchChatHistory,
  postMessage = postChatMessage,
  getSession = () => useAuthStore.getState().token,
  now = Date.now,
} = {}) {
  let refreshRequest
  let olderRequest
  let lastHistoryHead
  let sendVersion = 0
  return create((set, get) => ({
    matchId: null,
    ...emptyChat,
    ...composer,

    activate(matchId) {
      if (get().matchId === matchId) return
      refreshRequest?.abort()
      olderRequest?.abort()
      refreshRequest = undefined
      lastHistoryHead = undefined
      sendVersion += 1
      set({ matchId, ...emptyChat, ...composer, retryAt: get().retryAt })
    },

    resetComposer() {
      sendVersion += 1
      set(composer)
    },

    setDraft(draft) {
      set({ draft: draft.slice(0, CHAT_MAX_LENGTH), sendError: '' })
    },

    receive(matchId, message) {
      const state = get()
      if (state.matchId !== matchId || state.messages.some(({ id }) => id === message?.id)) return
      const messages = mergeMessages(state.messages, [message], matchId)
      set({
        messages,
        hasOlder: state.hasOlder || (state.messages.length === MAX_LIVE_MESSAGES && messages[0] !== state.messages[0]),
      })
    },

    async refresh(matchId) {
      if (get().matchId !== matchId) return
      const initialRefresh = !refreshRequest
      refreshRequest?.abort()
      const request = new AbortController()
      refreshRequest = request
      const baseline = lastHistoryHead
      set({ historyStatus: 'loading', historyError: '' })
      try {
        let before
        let head
        let incoming = []
        // Fetch through the previous REST watermark, or through the retained live window.
        // A newer socket event is not a watermark: it cannot prove the gap was filled.
        for (let index = 0; index < Math.ceil(MAX_LIVE_MESSAGES / PAGE_SIZE); index += 1) {
          const page = await fetchHistory(matchId, { before, signal: request.signal })
          if (request.signal.aborted) return
          const batch = mergeMessages([], page.messages, matchId)
          head ??= batch.at(-1)
          incoming = mergeMessages(incoming, batch, matchId)
          before = page.nextCursor
          if (!before || initialRefresh || batch.length === 0 ||
              (baseline && compareMessages(batch[0], baseline) <= 0)) break
        }

        const state = get()
        const messages = mergeMessages(state.messages, incoming, matchId)
        if (head && (!baseline || compareMessages(head, baseline) > 0)) lastHistoryHead = head
        else if (baseline === undefined) lastHistoryHead = null
        const evicted = messages.length === MAX_LIVE_MESSAGES &&
          [state.messages[0], incoming[0]].some((message) => message && compareMessages(message, messages[0]) < 0)
        set({ messages, hasOlder: state.hasOlder || Boolean(before) || evicted, historyStatus: 'ready' })
      } catch {
        if (!request.signal.aborted) set({ historyStatus: 'error', historyError: 'Chat history could not be loaded.' })
      }
    },

    async loadOlder() {
      const state = get()
      const oldest = state.messages[0]
      const before = state.olderMessages
        ? state.olderCursor
        : state.hasOlder && oldest && `${Date.parse(oldest.createdAt)}.${oldest.id}`
      if (!before || state.fetchingOlder) return
      const request = new AbortController()
      olderRequest = request
      set({ fetchingOlder: true, historyError: '' })
      try {
        const page = await fetchHistory(state.matchId, { before, signal: request.signal })
        if (request.signal.aborted) return
        const olderMessages = mergeMessages([], page.messages, state.matchId, PAGE_SIZE)
        if (olderMessages.length > 0) {
          set({ olderMessages, olderCursor: page.nextCursor })
        } else if (state.olderMessages) {
          set({ olderCursor: null })
        } else {
          set({ hasOlder: false })
        }
      } catch {
        if (!request.signal.aborted) set({ historyError: 'Older messages could not be loaded.' })
      } finally {
        if (!request.signal.aborted) set({ fetchingOlder: false })
      }
    },

    showLive() {
      olderRequest?.abort()
      set({ olderMessages: null, olderCursor: null, fetchingOlder: false, historyError: '' })
    },

    async send() {
      const { matchId, draft, sending, retryAt } = get()
      const text = draft.trim()
      const session = getSession()
      if (!matchId || !session || !text || sending || now() < retryAt) return
      const version = ++sendVersion
      const stillCurrent = () => version === sendVersion && getSession() === session
      set({ sending: true, sendError: '', retryAt: 0 })
      try {
        const message = await postMessage(matchId, text)
        if (!stillCurrent()) return
        get().receive(matchId, message)
        if (get().draft === draft) set({ draft: '' })
      } catch (error) {
        if (!stillCurrent()) return
        const status = error.response?.status
        if (status === 429) {
          set({ retryAt: retryDeadline(error.response.headers, now()) })
        } else {
          const sendError = {
            401: 'Your session expired. Sign in to send messages.',
            422: 'This message was rejected by moderation. Edit it before trying again.',
            503: 'Chat moderation is temporarily unavailable. Your draft is saved here.',
          }[status] ?? 'Could not confirm the message was sent. Check the chat before trying again.'
          set({ sendError })
        }
      } finally {
        if (stillCurrent()) set({ sending: false })
      }
    },
  }))
}

export const useChatStore = createChatStore()
useAuthStore.subscribe((state, previous) => {
  if (state.token !== previous.token) useChatStore.getState().resetComposer()
})
