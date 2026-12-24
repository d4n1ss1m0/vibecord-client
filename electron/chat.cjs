// Tickets and bearer credentials stay in the main process. Events only invalidate history.
function setupChat({ ipcMain, wc, trusted, api, token, request }) {
  let socket, retry, watchdog, generation = 0
  function stop() {
    generation++
    clearTimeout(retry)
    clearTimeout(watchdog)
    socket?.close()
    socket = undefined
  }
  async function connect(run) {
    if (!token() || generation !== run) return
    const reconnect = () => {
      if (generation !== run) return
      clearTimeout(watchdog)
      retry = setTimeout(() => connect(run), 5000)
    }
    try {
      const session = token()
      const { ticket } = await request('/api/v1/chat/ticket', {}, session)
      if (generation !== run || session !== token()) return
      if (!/^chat\.[a-f0-9]{48}$/.test(ticket)) throw Error('invalid_ticket')
      const url = new URL('/api/v1/chat/events', api)
      url.protocol = 'wss:'
      const ws = new WebSocket(url, ['vibecord.chat.v1',ticket])
      socket = ws
      const reset = () => {
        clearTimeout(watchdog)
        watchdog = setTimeout(() => ws.close(), 35000)
      }
      reset()
      ws.onclose = reconnect
      ws.onmessage = event => {
        if (generation !== run || session !== token() || wc.isDestroyed() || !trusted(wc.mainFrame)) return
        let msg
        try { msg = JSON.parse(event.data) } catch { return }
        if (msg.type === 'chat.sync' && msg.version === 1 && msg.payload?.channel === 'general') {
          reset()
          wc.send('chat:sync')
        }
      }
    } catch { reconnect() }
  }
  ipcMain.on('chat:listen', (event, listen) => {
    if (!trusted(event.senderFrame)) return
    stop()
    if (listen === true) void connect(generation)
  })
  ipcMain.handle('chat:history', async (event, direction, cursor) => {
    if (!trusted(event.senderFrame) || !token()) throw Error('unauthorized')
    if (!['before','after'].includes(direction) || typeof cursor !== 'string' || !/^([1-9]\d{0,18})?$/.test(cursor)) throw Error('invalid_cursor')
    return request('/api/v1/chat/messages' + (cursor ? '?' + direction + '=' + cursor : ''), undefined, token(), 'GET')
  })
  ipcMain.handle('chat:send', async (event, id, text) => {
    if (!trusted(event.senderFrame) || !token()) throw Error('unauthorized')
    if (typeof text !== 'string' || !text.trim() || [...text].length > 2000 || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('invalid_request')
    return request('/api/v1/chat/messages', {client_id:id, text}, token())
  })
  wc.on('destroyed', stop)
  wc.on('render-process-gone', stop)
  wc.on('did-start-loading', stop)
  return stop
}
module.exports = { setupChat }
