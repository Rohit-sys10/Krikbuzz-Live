export function createMatchWebSocket({
  url,
  onOpen,
  onSync,
  onBall,
  onClose,
  onError,
}) {
  let socket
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

  socket.addEventListener('open', () => onOpen?.())
  socket.addEventListener('message', (message) => {
    try {
      const event = JSON.parse(message.data)
      if (event.type === 'sync') onSync?.(event)
      else if (event.type === 'ball') onBall?.(event)
    } catch (error) {
      onError?.(error)
    }
  })
  socket.addEventListener('error', (event) => onError?.(event))
  socket.addEventListener('close', (event) => onClose?.(event))

  return {
    close(code = 1000, reason = 'Match subscription disposed') {
      if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
        socket.close(code, reason)
      }
    },
    get readyState() {
      return socket.readyState
    },
  }
}
