const { randomUUID } = require('node:crypto')
const scheme = 'vibecord-media'
const types = new Set([
  'audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/wav','audio/flac','audio/aac',
  'video/mp4','video/webm','video/ogg','video/quicktime','video/x-matroska'
])
const limit = 100 * 1024 * 1024

// A short-lived URL authorizes exactly one attachment for the current player.
function setupPlayer({protocol, ipcMain, wc, trusted, api, token}) {
  let active
  function clear() {
    active?.controller.abort()
    active = undefined
  }
  for (const event of ['destroyed','render-process-gone','did-start-loading']) wc.on(event,clear)
  ipcMain.handle('chat:play', (event,id,type) => {
    if (!trusted(event.senderFrame) || !token()) throw Error('unauthorized')
    if (typeof id !== 'string' || !/^[\w-]{32}$/.test(id) || !types.has(type)) throw Error('invalid_file')
    clear()
    const url = scheme+'://attachment/'+randomUUID()
    active = {url,id,type,session:token(),controller:new AbortController()}
    return url
  })
  ipcMain.on('chat:stop-player',(event,url)=>{
    if (trusted(event.senderFrame) && active?.url === url) clear()
  })
  protocol.handle(scheme, async request => {
    const item = active
    if (!item || request.url !== item.url || item.session !== token() || request.method !== 'GET' ||
        wc.isDestroyed() || !trusted(wc.mainFrame)) return new Response(null,{status:403})
    const range = request.headers.get('range')
    if (range && !/^bytes=(?:\d{1,12}-\d{0,12}|-\d{1,12})$/i.test(range)) return new Response(null,{status:416})
    const headers = {Authorization:'Bearer '+item.session, 'Accept-Encoding':'identity'}
    if (range) headers.Range = range
    try {
      const signal = AbortSignal.any([item.controller.signal, request.signal, AbortSignal.timeout(300000)])
      const res = await fetch(new URL('/api/v1/chat/files/'+item.id,api),{headers,signal,redirect:'error'})
      const size = Number(res.headers.get('content-length'))
      if (active !== item || item.session !== token() || ![200,206].includes(res.status) ||
          !Number.isSafeInteger(size) || size <= 0 || size > limit) {
        await res.body?.cancel()
        return new Response(null,{status:res.ok ? 502 : res.status})
      }
      const output = new Headers({'Content-Type':item.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
      for (const key of ['content-length','content-range','accept-ranges']) {
        const value = res.headers.get(key)
        if (value) output.set(key,value)
      }
      return new Response(res.body,{status:res.status,headers:output})
    } catch { return new Response(null,{status:502}) }
  })
  return clear
}
module.exports = {scheme,setupPlayer}
