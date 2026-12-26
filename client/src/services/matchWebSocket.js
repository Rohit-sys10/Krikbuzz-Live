export function createMatchWebSocket({
  url,
  onOpen,
  onSync,
  onBall,
  onSimulator,
  onLeaderboard,
  onPredictionWindow,
  onChat,
  onCommentary,
  onClose,
  onError,
}) {
  let socket
  let disposed = false
  let deliberatelyClosed = false
  try {
    socket = new WebSocket(url)
  } catch (error) {
    onError?.(error)
    return {
      close() {},
      get readyState() {
        return WebSocket.CLOSED
      },
    }
  }

  socket.addEventListener('open', () => {
    if (!disposed) onOpen?.()
  })
  socket.addEventListener('message', (message) => {
    if (disposed) return
    try {
      const event = JSON.parse(message.data)
      if (event.type === 'sync') onSync?.(event)
      else if (event.type === 'ball') onBall?.(event)
      else if (event.type === 'simulator') onSimulator?.(event)
      else if (event.type === 'leaderboard') onLeaderboard?.(event)
      else if (event.type === 'prediction-window') onPredictionWindow?.(event)
      else if (event.type === 'chat') onChat?.(event)
      else if (event.type === 'commentary' || event.type === 'commentary-batch') onCommentary?.(event)
    } catch (error) {
      onError?.(error)
    }
  })
  socket.addEventListener('error', (event) => {
    if (!disposed) onError?.(event)
  })
  socket.addEventListener('close', (event) => {
    if (!disposed && !deliberatelyClosed) onClose?.(event)
  })

  return {
    close(code = 1000, reason = 'Match subscription disposed') {
      deliberatelyClosed = true
      disposed = true
      if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
        socket.close(code, reason)
      }
    },
    get readyState() {
      return socket.readyState
    },
  }
}
