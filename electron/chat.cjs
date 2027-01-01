// Tickets and bearer credentials stay in the main process. Events only invalidate history.
const { memberID } = require('./presence.cjs')
function notificationContent(mention, preview) {
  function plain(value, limit) {
    if (typeof value !== 'string' || value.length > 32768) return ''
    const chars = Array.from(value.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\s]+/gu,' ').trim())
    return chars.length > limit ? chars.slice(0,limit-1).join('')+'…' : chars.join('')
  }
  const author=plain(preview?.author,48), room=plain(preview?.room,48), text=plain(preview?.text,180)
  if (!author || !text) return {title:'VibeCord', body:mention?'Вас упомянули в чате':'Новое сообщение в чате'}
  return {title:author+(room?' · #'+room:' · Личное сообщение'),body:(mention?'Вас упомянули · ':'')+text}
}

function setupChat({ ipcMain, wc, trusted, api, icon, token, request }) {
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
        if (msg?.type === 'soundpad.play' && msg.version === 1) {
          const data = msg.payload
          if (/^[a-f0-9]{32}$/.test(msg.id) && memberID.test(data?.user_id) &&
              /^[a-zA-Z0-9_-]{22}$/.test(data.clip_id) && typeof data.at === 'string') {
            reset()
            wc.send('chat:sound', {...data, id:msg.id})
          }
        }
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
  ipcMain.handle('chat:pad', async (event, room, join, action, id, upload) => {
    authorize(event, room)
    if (!room || typeof join !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(join)) throw Error('invalid_room')
    const base = '/api/v1/chat/soundpad'
    const query = '?room='+room+'&join='+join
    const session = token()
    if (action === 'list') return request(base+query, undefined, session, 'GET')
    if (action === 'upload') {
      if (typeof upload?.name !== 'string' || upload.name.length > 64 || !(upload.pcm instanceof Uint8Array) ||
          !upload.pcm.length || upload.pcm.length > 480000 || upload.pcm.length % 2) throw Error('invalid_sound')
      return request(base+query, {name:upload.name, pcm:Buffer.from(upload.pcm).toString('base64')}, session)
    }
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{22}$/.test(id)) throw Error('invalid_clip')
    const path = base+'/'+id
    if (action === 'play') return request(path+'/play'+query, undefined, session)
    if (action === 'delete') return request(path+query, undefined, session, 'DELETE')
    if (action !== 'get') throw Error('invalid_action')
    const {pcm} = await request(path+query, undefined, session, 'GET')
    if (session !== token() || typeof pcm !== 'string' || pcm.length > 640000) throw Error('invalid_sound')
    return new Uint8Array(Buffer.from(pcm,'base64'))
  })
  require('./chat-files.cjs').setupFiles({ipcMain,api,wc,token,trusted},authorize)
  ipcMain.handle('chat:forward',async (event,source,original,destination,id)=>{
    authorize(event,source)
    if(!source || typeof id!=='string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))throw Error('invalid_request')
    const body={client_id:id,source_channel:source,source_id:messageId(original)}
    const session=token(),peer=destination?.peer
    let channel=destination?.channel
    if(peer!==undefined){
      if(channel!==undefined || typeof peer!=='string'||!memberID.test(peer))throw Error('invalid_peer')
      const dm=await request('/api/v1/chat/direct',{peer_id:peer},session)
      if(typeof dm.id!=='string'||!/^dm_[A-Za-z0-9_-]{22}$/.test(dm.id))throw Error('invalid_conversation')
      channel=dm.id
    }
    if(!channel || session!==token())throw Error('invalid_channel')
    authorize(event,channel)
    return request('/api/v1/chat/forward?channel='+channel,body,session)
  })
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
  const servers='/api/v1/chat/servers'
  function serverID(id){
    if(typeof id!=='string'|| !/^(home|s_[a-zA-Z0-9_-]{22})$/.test(id))throw Error('invalid_server')
    return id
  }
  function scope(id='home'){return '?server='+serverID(id)}
  function serverName(name){
    if(typeof name!=='string'||!name.trim()||[...name.trim()].length>48)throw Error('invalid_name')
    return name.trim()
  }
  ipcMain.handle('servers:create',(event,name)=>{
    authorize(event)
    return request(servers,{name:serverName(name)},token())
  })
  ipcMain.handle('servers:join',(event,code)=>{
    authorize(event)
    if(typeof code!=='string'|| !/^[a-zA-Z0-9_-]{32}$/.test(code))throw Error('invalid_invite')
    return request(servers+'/join',{code},token())
  })
  ipcMain.handle('servers:invite',(event,id)=>{
    authorize(event)
    return request(servers+'/'+serverID(id)+'/invites',{},token())
  })
  ipcMain.handle('servers:art',(event,id)=>{
    authorize(event)
    return request(servers+'/'+serverID(id)+'/art',undefined,token(),'GET')
  })
  ipcMain.handle('servers:admin',(event,id,user,admin)=>{
    authorize(event)
    if(typeof user!=='string'||!memberID.test(user)||typeof admin!=='boolean')throw Error('invalid_member')
    return request(servers+'/'+serverID(id)+'/members/'+user,{admin},token(),'PUT')
  })
  ipcMain.handle('servers:update',(event,id,{name,icon,banner,version})=>{
    authorize(event)
    if(!Number.isSafeInteger(version)||version<1||[icon,banner].some(v=>v!==undefined&&(typeof v!=='string'||v.length>524288)))throw Error('invalid_server')
    return request(servers+'/'+serverID(id),{name:serverName(name),icon,banner,version},token(),'PATCH')
  })
  const base='/api/v1/chat/channels'
  ipcMain.handle('chat:channels',async event=>{
    authorize(event)
    return request(base+'?direct=1&servers=1',undefined,token(),'GET')
  })
  ipcMain.handle('chat:voice-invite',async (event,peer,room,join,clientID)=>{
    authorize(event,room)
    const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
    if(typeof peer!=='string'||!memberID.test(peer)||!room||typeof join!=='string'||!uuid.test(join)||
       typeof clientID!=='string'||!uuid.test(clientID)) throw Error('invalid_invite')
    const session=token()
    const {id}=await request('/api/v1/chat/direct',{peer_id:peer},session)
    if(session!==token()||typeof id!=='string'||!/^dm_[A-Za-z0-9_-]{22}$/.test(id))throw Error('invalid_conversation')
    return request('/api/v1/chat/voice-invites?channel='+id,{client_id:clientID,room,join},session)
  })
  ipcMain.handle('chat:direct',async (event,peer)=>{
    authorize(event)
    if(typeof peer!=='string'|| !memberID.test(peer))throw Error('invalid_peer')
    return request('/api/v1/chat/direct',{peer_id:peer},token())
  })
  ipcMain.handle('chat:create',async (event,kind,name,server,category='')=>{
    authorize(event)
    if (!['text','voice'].includes(kind)||typeof name!=='string'||!name.trim()||[...name].length>48) throw Error('invalid_channel')
    if(typeof category!=='string'||[...category].length>32)throw Error('invalid_category')
    return request(base+scope(server),{kind,name,category:category||undefined},token())
  })
  ipcMain.handle('chat:read',async (event,channel,id)=>{
    authorize(event,channel)
    if(typeof id!=='string'||!/^[1-9]\d{0,18}$/.test(id)) throw Error('invalid_cursor')
    return request(base+'/'+channel+'/read',{id},token())
  })
  let lastNotice=0
  ipcMain.handle('chat:notify',async (event,channel,mention,preview)=>{
    authorize(event,channel)
    const { Notification,BrowserWindow }=require('electron')
    if (!Notification.isSupported() || Date.now()-lastNotice<1500) return
    lastNotice=Date.now()
    const session=token()
    const notice=new Notification({icon,...notificationContent(mention===true,preview),silent:true})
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
  ipcMain.handle('chat:emojis',(event,server)=>{
    authorize(event)
    return request('/api/v1/chat/emojis'+scope(server)+'&animated=1',undefined,token(),'GET')
  })
  ipcMain.handle('chat:add-emoji',(event,name,image,server,delays)=>{
    authorize(event)
    if(typeof name!=='string'||!/^[a-z0-9_]{2,32}$/.test(name))throw Error('invalid_emoji')
    if(delays!==undefined){
      if(!Array.isArray(delays)||delays.length<2||delays.length>24||delays.some(d=>!Number.isInteger(d)||d<20)||
        delays.reduce((a,b)=>a+b,0)>10000||!(image instanceof Uint8Array)||image.length!==delays.length*16384)throw Error('invalid_emoji')
      return request('/api/v1/chat/emojis'+scope(server),{name,image:Buffer.from(image).toString('base64'),delays_ms:delays},token())
    }
    if(typeof image!=='string'||image.length>44000)throw Error('invalid_emoji')
    return request('/api/v1/chat/emojis'+scope(server),{name,image},token())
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
  ipcMain.handle('chat:search', (event, input) => {
    authorize(event)
    if (!input || typeof input!=='object' || Array.isArray(input) ||
        !!input.channel===!!input.server || typeof input.query!=='string' || [...input.query].length>200 ||
        (input.before!==undefined && !/^[1-9]\d{0,18}$/.test(input.before)) ||
        (input.kind && !['pictures','gif','links','files'].includes(input.kind)) ||
        Object.keys(input).some(k=>!['server','channel','before','author','query','from','until','kind','gallery'].includes(k)
          || (input[k]!==undefined && (k==='gallery'?typeof input[k]!=='boolean':typeof input[k]!=='string'||input[k].length>400)))) {
      throw Error('invalid_request')
    }
    if (input.channel) authorize(event,input.channel)
    if (input.server) serverID(input.server)
    return request('/api/v1/chat/search',input,token())
  })
  ipcMain.handle('chat:history', async (event, direction, cursor,channel='general') => {
    authorize(event,channel)
    if (!['before','after'].includes(direction) || typeof cursor !== 'string' || !/^([1-9]\d{0,18})?$/.test(cursor)) throw Error('invalid_cursor')
    const params=new URLSearchParams()
    if(cursor) params.set(direction,cursor)
    if(channel!=='general') params.set('channel',channel)
    return request('/api/v1/chat/messages'+(params.size?'?'+params:''),undefined,token(),'GET')
  })
  ipcMain.handle('chat:favorites', async (event,owner,action,value,bytes)=>{
    authorize(event)
    if(typeof owner!=='string'|| !/^[a-zA-Z0-9_-]{1,64}$/.test(owner))throw Error('invalid_owner')
    const base='/api/v1/chat/gifs'
    const query='?owner='+owner
    const session=token()
    if(action==='list')return request(base+query,undefined,session,'GET')
    if(typeof value!=='string')throw Error('invalid_favorite')
    if(action==='upload' && bytes instanceof Uint8Array && bytes.length && bytes.length<=16*1024*1024){
      const res=await fetch(new URL(base+query+'&name='+encodeURIComponent(value.slice(0,240)),api),{
        method:'POST',headers:{Authorization:'Bearer '+session,'Content-Type':'image/gif'},
        body:bytes,redirect:'error',signal:AbortSignal.timeout(300000)})
      if(!res.ok)throw Error('HTTP '+res.status)
      return res.json()
    }
    if(action==='link' && value.length<=2000)return request(base+query,{href:value},session)
    if(!/^[a-zA-Z0-9_-]{32}$/.test(value))throw Error('invalid_file')
    if(action==='source')return request(base+query,{source:value},session)
    if(action==='remove')return request(base+'/'+value+query,undefined,session,'DELETE')
    throw Error('invalid_favorite')
  })
  ipcMain.handle('chat:reuse-gif', (event,channel,id,source,reply)=>{
    authorize(event,channel)
    if(typeof source!=='string'|| !/^[\w-]{32}$/.test(source) ||
       typeof id!=='string'|| !/^[a-f0-9-]{36}$/.test(id))throw Error('invalid_file')
    return request('/api/v1/chat/files/'+source+'/gif?channel='+channel,
      {client_id:id,text:'',...(reply?{reply_to:messageId(reply)}:{})},token())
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
module.exports = { setupChat, notificationContent }
