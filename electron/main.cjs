const { app, powerMonitor, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, safeStorage, session, shell, protocol } = require('electron')
const { flag: autostartFlag, setupAutostart } = require('./autostart.cjs')
const { setupChat } = require('./chat.cjs')
const { micShortcut } = require('./mic-shortcut.cjs')
const path = require('node:path')
const fs = require('node:fs')
const { startWindowsAudio } = require('./windows-audio.cjs')
const { openApplicationAudio, listApps } = require('./window-audio.cjs')
const { pathToFileURL } = require('node:url')

const attachmentPlayer = require('./attachment-player.cjs')
protocol.registerSchemesAsPrivileged([{scheme:attachmentPlayer.scheme, privileges:{standard:true,secure:true,stream:true}}])
const entry = path.resolve(__dirname, '../dist/index.html')
const page = pathToFileURL(entry).href
if (process.platform === 'linux') require('./session-store.cjs').configureLinuxStorage(app.commandLine, process.env)
if (process.platform === 'linux' && process.env.WAYLAND_DISPLAY) {
  app.commandLine.appendSwitch('disable-vulkan')
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')
}
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(async () => {
  const deploymentFile = path.resolve(__dirname, '../deployment.json')
  const origin = fs.existsSync(deploymentFile)
    ? JSON.parse(fs.readFileSync(deploymentFile, 'utf8')).mediaOrigin
    : process.env.MEDIA_ORIGIN
  const api = new URL(origin)
  if (api.protocol !== 'https:' || api.href !== api.origin + '/') throw Error('MEDIA_ORIGIN must be an HTTPS origin')
  const sessionFile = path.join(app.getPath('userData'), 'session.enc')
  let sessionToken = ''
  let presenceState = { room: '', sharing: false, watching: [], microphone_muted: false, deafened: false }
  let presenceTimer
  let presenceInFlight
  const sessionStore = require('./session-store.cjs').createSessionStore(sessionFile, safeStorage)
  const clearSession = async () => {
    stopOverlay()
    stopPlayer()
    stopChat()
    if (!wc.isDestroyed()) wc.setBackgroundThrottling(true)
    clearInterval(presenceTimer)
    presenceTimer = undefined
    presenceState = { room: '', sharing: false, watching: [], microphone_muted: false, deafened: false }
    sessionToken = ''
    await sessionStore.clear()
  }
  const request = async (route, body, token = '', method = 'POST') => {
    const res = await fetch(new URL(route, api), {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(10000)
    })
    let data
    try { data = res.status === 204 ? {} : await res.json() } catch { data = {} }
    if (!res.ok) throw Error('HTTP ' + res.status + (typeof data.code === 'string' ? ' ' + data.code : ''))
    return data
  }
  const sendHeartbeat = require('./presence.cjs').createHeartbeatSender(request)
  let audioPresence = false, statusPresence = false
  const heartbeat = async () => {
    if (!sessionToken) throw Error('unauthorized')
    if (presenceInFlight) return presenceInFlight
    const flush = async () => {
      while (sessionToken) {
        const token = sessionToken
        const body = presenceState
        try {
          await sendHeartbeat(statusPresence ? {...body, idle:powerMonitor.getSystemIdleTime() >= 300} : audioPresence ? body : { room:body.room, join:body.join, sharing:body.sharing, watching:body.watching }, token)
        } catch (error) {
          if (body === presenceState && token === sessionToken) throw error
        }
        if (body === presenceState && token === sessionToken) break
      }
    }
    presenceInFlight = flush().finally(() => { presenceInFlight = undefined })
    return presenceInFlight
  }
  const startPresenceHeartbeat = () => {
    clearInterval(presenceTimer)
    void heartbeat().catch(() => {})
    presenceTimer = setInterval(() => { void heartbeat().catch(() => {}) }, 15000)
  }
  const currentUser = async token => {
    const res = await fetch(new URL('/api/v1/auth/me', api), { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(10000) })
    if (!res.ok) throw Error('HTTP ' + res.status)
    return (await res.json()).user
  }
  const portal = process.platform === 'linux' && !!(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland')
  const iconDir = app.isPackaged ? app.getAppPath() : path.join(app.getAppPath(), 'packaging')
  const icon = path.join(iconDir, 'vibecord.png')
  const trayIcon = path.join(iconDir, 'vibecord-tray.png')
  const background = process.argv.includes(autostartFlag)
  const win = new BrowserWindow({
    show: !background,
    autoHideMenuBar: true,
    icon,
    width: 980, height: 760, backgroundColor: '#171c21',
    webPreferences: { additionalArguments: portal ? ['--vibecord-wayland'] : [], preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  const {setupTray, linuxTrayHost} = require('./tray.cjs')
  const trayReady = setupTray(require('electron'), win, trayIcon, process.platform === 'linux' ? linuxTrayHost : undefined)
  if (background && !trayReady) win.show()
  const wc = win.webContents
  const trusted = frame => !win.isDestroyed() && frame && frame === wc.mainFrame && frame.url === page
  wc.on('context-menu', (event, { frame, mediaType, hasImageContents, srcURL, x, y }) => {
    if (!trusted(frame) || mediaType !== 'image' || !hasImageContents) return
    // Chat attachments use blob URLs, external previews use HTTPS.
    if (!srcURL.startsWith('blob:') && !srcURL.startsWith('https://')) return
    event.preventDefault()
    Menu.buildFromTemplate([{
      label: 'Копировать изображение',
      click: () => {
        if (!wc.isDestroyed() && trusted(frame)) wc.copyImageAt(x, y)
      }
    }]).popup({ window: win })
  })
  require('./updater.cjs').setupUpdater({app,ipcMain,api,wc,trusted,packaged:fs.existsSync(deploymentFile),
    inCall:()=>!!presenceState.room || presenceState.sharing})
  setupAutostart({ipcMain,trusted,app,shell,origin:api.origin})
  require('./developer.cjs').setupDeveloper({ipcMain,trusted,token:()=>sessionToken,request})
  const stopPlayer = attachmentPlayer.setupPlayer({protocol,ipcMain,wc,trusted,api,token:()=>sessionToken})
  const stopOverlay = require('./overlay.cjs').setupOverlay(require('electron'),win,trusted,()=>!!sessionToken)
  const stopChat = setupChat({ ipcMain, wc, trusted, api, icon, token: () => sessionToken, request })
  const shortcut = () => micShortcut(globalShortcut, key => {
    if (!wc.isDestroyed() && trusted(wc.mainFrame)) wc.send('voice:toggle', key)
  })
  const shortcuts = { mic: shortcut(), headphones: shortcut() }
  ipcMain.handle('voice:shortcut', (event, key, action) => {
    if (!trusted(event.senderFrame) || (action !== 'mic' && action !== 'headphones')) return false
    return shortcuts[action].bind(key)
  })
  const clearShortcuts = () => { for (const item of Object.values(shortcuts)) item.clear() }
  wc.on('did-start-loading', clearShortcuts)
  wc.on('render-process-gone', clearShortcuts)
  wc.on('destroyed', clearShortcuts)
  app.on('will-quit', clearShortcuts)
  require('./pip.cjs').setupPip(wc,trusted,ipcMain,icon)
  wc.on('will-navigate', event => event.preventDefault())
  const ses = session.defaultSession
  ses.webRequest.onBeforeRequest({ urls: ['https://*/*', 'wss://*/*', 'http://*/*', 'ws://*/*'] }, (details, cb) => {
    const url = new URL(details.url)
    if (details.resourceType==='image' && url.protocol==='https:' && !url.port && /\.(?:gif|png|jpe?g|webp)$/i.test(url.pathname) && !url.username && !url.password) return cb({cancel:false})
    cb({ cancel: url.host !== api.host || !['https:', 'wss:'].includes(url.protocol) })
  })
  ses.setPermissionCheckHandler((contents, perm, _origin, details) => contents === wc && wc.getURL() === page &&
    (['media','display-capture'].includes(perm) || (perm === 'fullscreen' && details.isMainFrame)))
  ses.setPermissionRequestHandler((contents, perm, cb, details) => cb(contents === wc && wc.getURL() === page &&
    details.isMainFrame && (perm === 'fullscreen' || perm === 'display-capture' || (perm === 'media' && details.mediaTypes?.every(type => type === 'audio')))))
  let requestedKind, selectedWindow, wholeApp, explicitApp, controller, windowsAudio, applicationAudio
  function clearCapture() {
    controller?.abort()
    requestedKind = selectedWindow = wholeApp = explicitApp = controller = windowsAudio = applicationAudio = undefined
  }
  wc.on('destroyed', clearCapture)
  wc.on('render-process-gone', clearCapture)
  ipcMain.handle('capture:apps', async event => {
    if (!trusted(event.senderFrame) || !portal) return []
    return listApps()
  })
  ipcMain.handle('capture:prepare', (event, kind, appAudio = false, appKey = '') => {
    if (!trusted(event.senderFrame) || !['screen', 'window'].includes(kind)) throw Error('invalid_request')
    clearCapture()
    wholeApp = appAudio === true
    explicitApp = portal && wholeApp && typeof appKey === 'string' ? appKey : ''
    requestedKind = kind
    controller = new AbortController()
  })
  ipcMain.handle('capture:application-audio', async event => {
    if (!trusted(event.senderFrame) || !selectedWindow || !controller || process.platform !== 'linux') throw Error('invalid_capture')
    const capture = controller
    const session = applicationAudio ?? await openApplicationAudio(selectedWindow, capture.signal, wholeApp, explicitApp)
    if (capture.signal.aborted) return []
    if (!session) throw Error('application_audio_not_selected')
    applicationAudio = session
    return session.sources()
  })
  ipcMain.handle('capture:windows-audio', event => {
    if (!trusted(event.senderFrame) || !selectedWindow || !controller) throw Error('invalid_capture')
    if (!windowsAudio) windowsAudio = startWindowsAudio(selectedWindow, controller.signal, wholeApp)
    return windowsAudio.read()
  })
  ipcMain.on('capture:stop', event => { if (trusted(event.senderFrame)) clearCapture() })
  ses.setDisplayMediaRequestHandler(async (req, cb) => {
    try {
      if (!trusted(req.frame) || !req.videoRequested || !req.userGesture) return cb(null)
      const kind = requestedKind
      const capture = controller
      requestedKind = undefined
      if (!kind || !capture) return cb(null)
      const sources = await desktopCapturer.getSources({ types: [kind], thumbnailSize: {width: 0, height: 0} })
      if (!sources.length) return cb(null)
      const { response } = sources.length === 1 && portal ? { response: 1 } : await dialog.showMessageBox(win, {
        title: 'Демонстрация экрана', message: 'Выберите источник для публикации',
        buttons: ['Отмена', ...sources.map(source => source.name)], defaultId: 0, cancelId: 0, noLink: true
      })
      const video = sources[response - 1]
      if (!video?.id.startsWith(kind + ':') || !trusted(req.frame) || capture.signal.aborted) return cb(null)
      const streams = { video }
      selectedWindow = kind === 'window' ? video.id : undefined
      if (kind === 'screen' && req.audioRequested && process.platform === 'win32') streams.audio = 'loopback'
      cb(streams)
    } catch { cb(null) }
  })
  ipcMain.handle('auth:register', async (event, input) => {
    if (!trusted(event.senderFrame) || !input || typeof input !== 'object' || Object.keys(input).some(k => !['invite_code','username','nickname','password'].includes(k)) ||
        typeof input.invite_code !== 'string' || typeof input.username !== 'string' || typeof input.nickname !== 'string' || typeof input.password !== 'string') throw Error('invalid_request')
    return request('/api/v1/auth/register', input)
  })
  ipcMain.handle('auth:login', async (event, input) => {
    if (!trusted(event.senderFrame) || !input || typeof input !== 'object' || Object.keys(input).some(k => !['username','password'].includes(k)) || typeof input.username !== 'string' || typeof input.password !== 'string' || input.username.length > 32 || input.password.length > 128) throw Error('invalid_request')
    const data = await request('/api/v1/auth/login', input)
    sessionToken = data.session_token
    presenceState = { room: '', sharing: false, watching: [], microphone_muted: false, deafened: false }
    startPresenceHeartbeat()
    const persistent = await sessionStore.save(sessionToken)
    return { user: data.user, persistent }
  })
  ipcMain.handle('auth:persist', async event => {
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    return sessionStore.save(sessionToken)
  })
  ipcMain.handle('auth:restore', async event => {
    if (!trusted(event.senderFrame)) return null
    const token = await sessionStore.read()
    if (!token) return null
    try {
      const user = await currentUser(token)
      sessionToken = token
      presenceState = { room: '', sharing: false, watching: [], microphone_muted: false, deafened: false }
      startPresenceHeartbeat()
      return user
    } catch (error) {
      if (error instanceof Error && error.message === 'HTTP 401') { await clearSession(); return null }
      throw error
    }
  })
  ipcMain.handle('auth:logout', async event => {
    if (!trusted(event.senderFrame)) throw Error('invalid_request')
    try { if (sessionToken) await request('/api/v1/auth/logout', {}, sessionToken) }
    finally { await clearSession() }
  })
  ipcMain.handle('auth:invite', async event => {
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    return request('/api/v1/auth/invitations', { role: 'member' }, sessionToken)
  })
  ipcMain.handle('presence:move', async (event, user, from, to) => {
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    if (typeof user !== 'string' || !require('./presence.cjs').memberID.test(user) ||
        ![from,to].every(id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(id)) || from === to) throw Error('invalid_request')
    return request('/api/v1/presence/move', {user,from,to}, sessionToken)
  })
  ipcMain.handle('presence:heartbeat', async (event, input) => {
    if (!trusted(event.senderFrame) || !sessionToken || !input || typeof input !== 'object' || Object.keys(input).some(k => !['room','join','sharing','watching','microphone_muted','deafened'].includes(k)) || typeof input.room !== 'string' || typeof input.sharing !== 'boolean' || !Array.isArray(input.watching) || input.watching.length > 6 || typeof input.microphone_muted !== 'boolean' || typeof input.deafened !== 'boolean' || input.watching.some(id => typeof id !== 'string' || id.length > 64)) throw Error('invalid_request')
    if (input.room && (typeof input.join !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.join))) throw Error('invalid_request')
    wc.setBackgroundThrottling(!input.room)
    presenceState = { room: input.room, join:input.room ? input.join : undefined, sharing: input.sharing, watching: [...input.watching], microphone_muted: input.room ? input.microphone_muted : false, deafened: input.room ? input.deafened : false }
    return heartbeat()
  })
  ipcMain.handle('profile:get', async (event,id)=>{
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    if (typeof id!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw Error('invalid_id')
    return request('/api/v1/community/profiles/'+id,undefined,sessionToken,'GET')
  })
  ipcMain.handle('profile:save', async (event,data)=>{
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    if (!data || typeof data.nickname!=='string' || !data.nickname.trim() || [...data.nickname].length>48 ||
        typeof data.signature!=='string' || [...data.signature].length>128 || !Number.isSafeInteger(data.version) ||
        [data.avatar,data.banner].some(v=>v!==undefined && (typeof v!=='string' || v.length>524288))) throw Error('invalid_profile')
    const {nickname,signature,version,avatar,banner}=data
    return request('/api/v1/community/profile',{nickname,signature,version,avatar,banner},sessionToken,'PATCH')
  })
  ipcMain.handle('presence:status', async (event,mode) => {
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    if (!['online','idle','dnd','invisible'].includes(mode)) throw Error('invalid_status')
    return request('/api/v1/community/status',{mode},sessionToken,'PUT')
  })
  ipcMain.handle('presence:list', async event => {
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    const res = await fetch(new URL('/api/v1/community/presence', api), { headers: { Authorization: 'Bearer ' + sessionToken }, redirect: 'error', signal: AbortSignal.timeout(10000) })
    let data
    try { data = await res.json() } catch { data = {} }
    if (!res.ok) throw Error('HTTP ' + res.status + (typeof data.code === 'string' ? ' ' + data.code : ''))
    statusPresence = !!data.users?.some(user => typeof user.mode === 'string')
    const supported = data.users?.some(user => typeof user.microphone_muted === 'boolean' && typeof user.deafened === 'boolean')
    if (supported && !audioPresence) {
      audioPresence = true
      void heartbeat().catch(() => {})
    }
    return data
  })
  ipcMain.handle('media:token', async (event, room) => {
    if (!trusted(event.senderFrame) || !sessionToken || typeof room !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(room)) throw Error('invalid_request')
    const {url, token} = await request('/api/v1/media/token', {room}, sessionToken)
    if (url !== 'wss://' + api.host || typeof token !== 'string' || !token) throw Error('invalid_response')
    return {url, token}
  })
  await win.loadFile(entry)
}).catch(error => {
  const detail = error instanceof Error ? error.message : String(error)
  dialog.showErrorBox('VibeCord', 'Не удалось запустить приложение.\n\n' + detail)
  app.quit()
})
app.on('window-all-closed', () => app.quit())
