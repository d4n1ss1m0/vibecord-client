const {execFile} = require('node:child_process')

// Electron can construct a Tray even when no panel is displaying indicators.
function linuxTrayHost(run = execFile) {
  return new Promise(resolve => {
    run('gdbus', ['call', '--session', '--dest', 'org.kde.StatusNotifierWatcher',
      '--object-path', '/StatusNotifierWatcher', '--method', 'org.freedesktop.DBus.Properties.Get',
      'org.kde.StatusNotifierWatcher', 'IsStatusNotifierHostRegistered'],
      {timeout:1500, maxBuffer:4096}, (error, output) => resolve(!error && output.trim() === '(<true>,)'))
  })
}

function setupTray({app, Tray, Menu, nativeImage}, win, icon, checkHost) {
  let revision = 0
  let tray, quitting = false
  function restore() {
    if (quitting || win.isDestroyed()) return
    revision++
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  app.on('second-instance', restore)
  app.on('activate', restore)
  app.on('before-quit', () => { quitting = true })
  function dispose() {
    tray?.destroy()
    tray = undefined
  }
  app.on('will-quit', dispose)
  try {
    const image = nativeImage.createFromPath(icon)
    if (image.isEmpty()) return
    tray = new Tray(image)
    tray.setToolTip('VibeCord')
    tray.on('click', restore)
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'Открыть VibeCord',click:restore},
      {type:'separator'},
      {label:'Выйти из VibeCord',click:()=>app.quit()}
    ]))
  } catch {
    dispose()
    return
  }
  win.on('query-session-end', () => { quitting = true })
  function usable() {
    return !quitting && tray && !tray.isDestroyed() && !win.isDestroyed() && !win.webContents.isCrashed()
  }
  async function hideInTray(event) {
    if (!usable()) return
    event?.preventDefault()
    const current = ++revision
    const available = !checkHost || await checkHost()
    if (current !== revision || !usable()) return
    if (available) win.hide()
    else if (event) app.quit()
    // A regular minimize remains accessible from the taskbar without a host.
  }
  win.on('close', hideInTray)
  win.on('minimize', () => hideInTray())
  win.on('restore', () => { revision++ })
  if (checkHost && !win.isVisible()) {
    const current = revision
    void checkHost().then(available => {
      if (!available && current === revision && usable()) win.show()
    })
  }
  return true
}
module.exports = {setupTray, linuxTrayHost}
