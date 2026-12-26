function setupTray({app, Tray, Menu, nativeImage}, win, icon) {
  let tray, quitting = false
  function restore() {
    if (win.isDestroyed()) return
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
    tray = new Tray(image.resize({width:24,height:24}))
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
  function hideInTray(event) {
    if (quitting || !tray || tray.isDestroyed() || win.webContents.isCrashed()) return
    event?.preventDefault()
    win.hide()
  }
  win.on('close', hideInTray)
  win.on('minimize', () => hideInTray())
  return true
}
module.exports = {setupTray}
