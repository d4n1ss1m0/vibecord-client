const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, safeStorage, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { startWindowsAudio } = require('./windows-audio.cjs')
const { openWindowAudio, openApplicationAudio } = require('./window-audio.cjs')
const { pathToFileURL } = require('node:url')

const entry = path.resolve(__dirname, '../dist/index.html')
const page = pathToFileURL(entry).href
if (process.platform === 'linux' && process.env.WAYLAND_DISPLAY) {
  app.commandLine.appendSwitch('disable-vulkan')
}
app.whenReady().then(async () => {
  const deploymentFile = path.resolve(__dirname, '../deployment.json')
  const origin = fs.existsSync(deploymentFile)
    ? JSON.parse(fs.readFileSync(deploymentFile, 'utf8')).mediaOrigin
    : process.env.MEDIA_ORIGIN
  const api = new URL(origin)
  if (api.protocol !== 'https:' || api.href !== api.origin + '/') throw Error('MEDIA_ORIGIN must be an HTTPS origin')
  const sessionFile = path.join(app.getPath('userData'), 'session.enc')
  let sessionToken = ''
  let presenceState = { room: '', sharing: false, watching: [] }
  let presenceTimer
  let presenceInFlight
  const sessionStorageAvailable = async () => {
    if (!await safeStorage.isAsyncEncryptionAvailable()) return false
    return safeStorage.getSelectedStorageBackend() !== 'basic_text'
  }
  const persistSession = async token => {
    if (!await sessionStorageAvailable()) return false
    const encrypted = await safeStorage.encryptStringAsync(token)
    const pending = sessionFile + '.tmp'
    await fs.promises.writeFile(pending, encrypted, { mode: 0o600 })
    await fs.promises.chmod(pending, 0o600)
    await fs.promises.rename(pending, sessionFile)
    return true
  }
  const clearSession = async () => {
    clearInterval(presenceTimer)
    presenceTimer = undefined
    presenceState = { room: '', sharing: false, watching: [] }
    sessionToken = ''
    await fs.promises.rm(sessionFile, { force: true })
    await fs.promises.rm(sessionFile + '.tmp', { force: true })
  }
  const request = async (route, body, token = '') => {
    const res = await fetch(new URL(route, api), {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(10000)
    })
    let data
    try { data = res.status === 204 ? {} : await res.json() } catch { data = {} }
    if (!res.ok) throw Error('HTTP ' + res.status + (typeof data.code === 'string' ? ' ' + data.code : ''))
    return data
  }
  const heartbeat = async () => {
    if (!sessionToken) throw Error('unauthorized')
    if (presenceInFlight) return presenceInFlight
    const flush = async () => {
      while (sessionToken) {
        const token = sessionToken
        const body = presenceState
        try {
          await request('/api/v1/presence/heartbeat', body, token)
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
  const win = new BrowserWindow({
    ...(app.isPackaged ? { icon: path.join(app.getAppPath(), 'vibecord.png') } : {}),
    width: 980, height: 760, backgroundColor: '#171c21',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  const wc = win.webContents
  const trusted = frame => !win.isDestroyed() && frame && frame === wc.mainFrame && frame.url === page
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', event => event.preventDefault())
  const ses = session.defaultSession
  ses.webRequest.onBeforeRequest({ urls: ['https://*/*', 'wss://*/*', 'http://*/*', 'ws://*/*'] }, (details, cb) => {
    const url = new URL(details.url)
    cb({ cancel: url.host !== api.host || !['https:', 'wss:'].includes(url.protocol) })
  })
  ses.setPermissionCheckHandler((contents, perm, _origin, details) => contents === wc && wc.getURL() === page &&
    (['media','display-capture'].includes(perm) || (perm === 'fullscreen' && details.isMainFrame)))
  ses.setPermissionRequestHandler((contents, perm, cb, details) => cb(contents === wc && wc.getURL() === page &&
    details.isMainFrame && (perm === 'fullscreen' || perm === 'display-capture' || (perm === 'media' && details.mediaTypes?.every(type => type === 'audio')))))
  let requestedKind, selectedWindow, windowAudio, controller, windowsAudio, applicationAudio
  function clearCapture() {
    controller?.abort()
    requestedKind = selectedWindow = windowAudio = controller = windowsAudio = applicationAudio = undefined
  }
  wc.on('destroyed', clearCapture)
  wc.on('render-process-gone', clearCapture)
  ipcMain.handle('capture:prepare', (event, kind) => {
    if (!trusted(event.senderFrame) || !['screen', 'window'].includes(kind)) throw Error('invalid_request')
    clearCapture()
    requestedKind = kind
    controller = new AbortController()
  })
  async function pickAudioStream(nodes) {
    if (!nodes.length) return
    const labels = nodes.map(({ info: { props: p } }) => {
      const app = p['application.name'] || p['node.name'] || 'Приложение'
      const media = p['media.name'] || 'Воспроизведение'
      return String(app).slice(0, 60) + ' · ' + String(media).slice(0, 80) + ' (#' + p['object.serial'] + ')'
    })
    const { response } = await dialog.showMessageBox(win, {
      title: 'Звук трансляции', message: 'Выберите поток, который воспроизводит нужное окно',
      detail: 'Для Linux будут включены все звуковые потоки того же приложения. Выберите любой его звучащий поток.',
      buttons: ['Без звука', ...labels], defaultId: 0, cancelId: 0, noLink: true
    })
    return nodes[response - 1]
  }
  ipcMain.handle('capture:window-audio', async (event, mode) => {
    if (!trusted(event.senderFrame) || !selectedWindow || !controller || !['window', 'stream'].includes(mode)) return null
    const capture = controller
    try {
      const route = await openWindowAudio(selectedWindow, capture.signal, mode === 'stream' ? pickAudioStream : undefined)
      if (capture.signal.aborted) return null
      windowAudio = route
      return route?.name ?? null
    } catch { return null }
  })
  ipcMain.handle('capture:application-audio', async event => {
    if (!trusted(event.senderFrame) || !selectedWindow || !controller || process.platform !== 'linux') throw Error('invalid_capture')
    const capture = controller
    if (!applicationAudio) applicationAudio = await openApplicationAudio(selectedWindow, capture.signal)
    if (capture.signal.aborted) return []
    if (!applicationAudio) throw Error('application_audio_not_selected')
    return applicationAudio.sources()
  })
  ipcMain.handle('capture:windows-audio', event => {
    if (!trusted(event.senderFrame) || !selectedWindow || !controller) throw Error('invalid_capture')
    if (!windowsAudio) windowsAudio = startWindowsAudio(selectedWindow, controller.signal)
    return windowsAudio.read()
  })
  ipcMain.handle('capture:verify', async event => {
    if (!trusted(event.senderFrame)) return false
    try { return Boolean(await windowAudio?.verified()) } catch { return false }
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
      const { response } = await dialog.showMessageBox(win, {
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
    presenceState = { room: '', sharing: false, watching: [] }
    startPresenceHeartbeat()
    let persistent = false
    try { persistent = await persistSession(sessionToken) } catch { persistent = false }
    if (!persistent) {
      await fs.promises.rm(sessionFile, { force: true })
      await fs.promises.rm(sessionFile + '.tmp', { force: true })
    }
    return { user: data.user, persistent }
  })
  ipcMain.handle('auth:restore', async event => {
    if (!trusted(event.senderFrame) || !await sessionStorageAvailable()) return null
    let token = ''
    try {
      const encrypted = await fs.promises.readFile(sessionFile)
      const decrypted = await safeStorage.decryptStringAsync(encrypted)
      token = decrypted.result
      if (typeof token !== 'string' || token.length < 40 || token.length > 64) throw Error('invalid_session')
    } catch { await clearSession(); return null }
    try {
      const user = await currentUser(token)
      sessionToken = token
      presenceState = { room: '', sharing: false, watching: [] }
      startPresenceHeartbeat()
      return user
    } catch (error) {
      if (error instanceof Error && error.message.includes('401')) { await clearSession(); return null }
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
  ipcMain.handle('presence:heartbeat', async (event, input) => {
    if (!trusted(event.senderFrame) || !sessionToken || !input || typeof input !== 'object' || Object.keys(input).some(k => !['room','sharing','watching'].includes(k)) || typeof input.room !== 'string' || typeof input.sharing !== 'boolean' || !Array.isArray(input.watching) || input.watching.length > 6 || input.watching.some(id => typeof id !== 'string' || id.length > 64)) throw Error('invalid_request')
    presenceState = { room: input.room, sharing: input.sharing, watching: [...input.watching] }
    return heartbeat()
  })
  ipcMain.handle('presence:list', async event => {
    if (!trusted(event.senderFrame) || !sessionToken) throw Error('unauthorized')
    const res = await fetch(new URL('/api/v1/community/presence', api), { headers: { Authorization: 'Bearer ' + sessionToken }, redirect: 'error', signal: AbortSignal.timeout(10000) })
    let data
    try { data = await res.json() } catch { data = {} }
    if (!res.ok) throw Error('HTTP ' + res.status + (typeof data.code === 'string' ? ' ' + data.code : ''))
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
