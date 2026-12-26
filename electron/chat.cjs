// Tickets and bearer credentials stay in the main process. Events only invalidate history.
const { memberID } = require('./presence.cjs')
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
        if (msg?.type === 'chat.typing' && msg.version === 1) {
          const data = msg.payload
          if (typeof data?.channel === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(data.channel) &&
              typeof data.user_id === 'string' && memberID.test(data.user_id) && typeof data.active === 'boolean') {
            reset()
            wc.send('chat:typing', {channel:data.channel,user_id:data.user_id,active:data.active})
          }
        }
        if (msg?.type === 'chat.sync' && msg.version === 1 && msg.payload?.channel === 'general') {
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
  function authorize(event, channel='general') {
    if (!trusted(event.senderFrame) || !token()) throw Error('unauthorized')
    if(typeof channel!=='string'|| !/^[a-zA-Z0-9_-]{1,48}$/.test(channel)) throw Error('invalid_channel')
  }
  require('./chat-files.cjs').setupFiles({ipcMain,api,wc,token,trusted},authorize)
  const videoPreview = require('./video-preview.cjs').createVideoPreview()
  ipcMain.handle('chat:video-preview', (event, links) => {
    authorize(event)
    return videoPreview(links)
  })
  ipcMain.handle('chat:open-link', async (event, href) => {
    authorize(event)
    if (typeof href !== 'string' || href.length > 8192 || !/^https?:\/\//i.test(href) ||
        /[\s\\\x00-\x1f\x7f]/.test(href)) throw Error('invalid_link')
    const url = new URL(href)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw Error('invalid_link')
    await require('electron').shell.openExternal(url.href)
  })
  const base='/api/v1/chat/channels'
  ipcMain.handle('chat:channels',async event=>{
    authorize(event)
    return request(base+'?direct=1',undefined,token(),'GET')
  })
  ipcMain.handle('chat:direct',async (event,peer)=>{
    authorize(event)
    if(typeof peer!=='string'|| !memberID.test(peer))throw Error('invalid_peer')
    return request('/api/v1/chat/direct',{peer_id:peer},token())
  })
  ipcMain.handle('chat:create',async (event,kind,name)=>{
    authorize(event)
    if (!['text','voice'].includes(kind)||typeof name!=='string'||!name.trim()||[...name].length>48) throw Error('invalid_channel')
    return request(base,{kind,name},token())
  })
  ipcMain.handle('chat:read',async (event,channel,id)=>{
    authorize(event,channel)
    if(typeof id!=='string'||!/^[1-9]\d{0,18}$/.test(id)) throw Error('invalid_cursor')
    return request(base+'/'+channel+'/read',{id},token())
  })
  let lastNotice=0
  ipcMain.handle('chat:notify',async (event,channel,mention)=>{
    authorize(event,channel)
    const { Notification,BrowserWindow }=require('electron')
    if (!Notification.isSupported() || Date.now()-lastNotice<1500) return
    lastNotice=Date.now()
    const session=token()
    const notice=new Notification({title:'VibeCord',body:mention===true?'Вас упомянули в чате':'Новое сообщение в чате',silent:true})
    notice.on('click',()=>{
      if(wc.isDestroyed()||!trusted(wc.mainFrame)||session!==token()) return
      const win=BrowserWindow.fromWebContents(wc)
      win?.show()
      win?.focus()
      wc.send('chat:open',channel)
    })
    notice.show()
  })
  function messageId(id) {
    if (typeof id!=='string' || !/^[1-9]\d{0,18}$/.test(id)) throw Error('invalid_cursor')
    return id
  }
  ipcMain.handle('chat:emojis',event=>{
    authorize(event)
    return request('/api/v1/chat/emojis',undefined,token(),'GET')
  })
  ipcMain.handle('chat:add-emoji',(event,name,image)=>{
    authorize(event)
    if(typeof name!=='string'||!/^[a-z0-9_]{2,32}$/.test(name)||typeof image!=='string'||image.length>44000)throw Error('invalid_emoji')
    return request('/api/v1/chat/emojis',{name,image},token())
  })
  ipcMain.handle('chat:reactions',(event,channel,ids)=>{
    authorize(event,channel)
    if(!Array.isArray(ids)||!ids.length||ids.length>300)throw Error('invalid_request')
    return request('/api/v1/chat/reactions/list?channel='+channel,{ids:ids.map(messageId)},token())
  })
  ipcMain.handle('chat:react',(event,channel,id,emoji,active)=>{
    authorize(event,channel)
    if(typeof emoji!=='string'||!emoji||emoji.length>34||typeof active!=='boolean')throw Error('invalid_emoji')
    return request('/api/v1/chat/messages/'+messageId(id)+'/reaction?channel='+channel,{emoji,active},token(),'PUT')
  })
  ipcMain.handle('chat:edit', (event,channel,id,text)=>{
    authorize(event,channel)
    if(typeof text!=='string'||!text.trim()||[...text].length>2000)throw Error('invalid_request')
    return request('/api/v1/chat/messages/'+messageId(id)+'?channel='+channel,{text},token(),'PATCH')
  })
  ipcMain.handle('chat:delete', (event,channel,id)=>{
    authorize(event,channel)
    return request('/api/v1/chat/messages/'+messageId(id)+'?channel='+channel,undefined,token(),'DELETE')
  })
  ipcMain.handle('chat:messages-list', (event,channel,ids)=>{
    authorize(event,channel)
    if(!Array.isArray(ids)||!ids.length||ids.length>300)throw Error('invalid_request')
    return request('/api/v1/chat/messages/list?channel='+channel,{ids:ids.map(messageId)},token())
  })
  ipcMain.handle('chat:typing', (event,channel,active)=>{
    authorize(event,channel)
    if(typeof active!=='boolean')throw Error('invalid_request')
    return request('/api/v1/chat/typing?channel='+channel,{active},token(),'PUT')
  })
  ipcMain.handle('chat:history', async (event, direction, cursor,channel='general') => {
    authorize(event,channel)
    if (!['before','after'].includes(direction) || typeof cursor !== 'string' || !/^([1-9]\d{0,18})?$/.test(cursor)) throw Error('invalid_cursor')
    const params=new URLSearchParams()
    if(cursor) params.set(direction,cursor)
    if(channel!=='general') params.set('channel',channel)
    return request('/api/v1/chat/messages'+(params.size?'?'+params:''),undefined,token(),'GET')
  })
  ipcMain.handle('chat:send', async (event, id, text,channel='general',reply) => {
    authorize(event,channel)
    if (typeof text !== 'string' || !text.trim() || [...text].length > 2000 || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('invalid_request')
    return request('/api/v1/chat/messages'+(channel==='general'?'':'?channel='+channel), {client_id:id, text,...(reply?{reply_to:messageId(reply)}:{})}, token())
  })
  wc.on('destroyed', stop)
  wc.on('render-process-gone', stop)
  wc.on('did-start-loading', stop)
  return stop
}
module.exports = { setupChat }
