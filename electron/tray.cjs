function setupTray({app, Tray, Menu, nativeImage, dialog}, win, icon) {
  let tray, quitting = false, confirming = false, confirmed = false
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
  win.on('close', async event => {
    if (quitting || !tray || tray.isDestroyed() || win.webContents.isCrashed()) return
    event.preventDefault()
    if (confirming) return
    if (!confirmed) {
      confirming = true
      try {
        const {response} = await dialog.showMessageBox(win, {
          type:'question', title:'VibeCord', message:'Свернуть VibeCord в трей?',
          detail:'Звонок, микрофон и показ экрана продолжат работать. До перезапуска крестик будет сворачивать окно. Чтобы вернуться, нажмите значок в трее или снова запустите VibeCord.',
          buttons:['Свернуть в трей','Выйти','Отмена'], defaultId:0, cancelId:2
        })
        if (quitting || win.isDestroyed()) return
        if (response === 1) return app.quit()
        if (response !== 0) return
        confirmed = true
      } catch {
        dispose()
        return restore()
      } finally { confirming = false }
    }
    win.hide()
  })
}
module.exports = {setupTray}
