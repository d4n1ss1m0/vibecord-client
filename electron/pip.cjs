// The viewer copies a video track into a same-origin blank document. No URL from chat is allowed.
function setupPip(wc, trusted, ipcMain, icon) {
  let child
  function close() {
    if (child && !child.isDestroyed()) child.destroy()
    child = undefined
  }
  ipcMain.handle('pip:fullscreen', (event, action) => {
    if (!trusted(event.senderFrame) || !child || child.isDestroyed()) throw Error('pip_unavailable')
    const full = child.isFullScreen()
    if (action === 'escape' && !full) return false
    if (action !== 'escape' && action !== 'toggle') throw Error('invalid_action')
    child.setFullScreen(!full)
    return true
  })
  wc.setWindowOpenHandler(({url,frameName}) => {
    if (!trusted(wc.mainFrame) || url !== 'about:blank' || frameName !== 'vibecord-pip' || child) return {action:'deny'}
    return {action:'allow',overrideBrowserWindowOptions:{
      icon,title:'VibeCord',width:480,height:270,useContentSize:true,minWidth:240,minHeight:135,
      alwaysOnTop:true,autoHideMenuBar:true,frame:false,fullscreenable:true,backgroundColor:'#08090c'
    }}
  })
  wc.on('did-create-window', window => {
    child = window
    window.setMenu(null)
    window.setAlwaysOnTop(true,process.platform==='win32'?'pop-up-menu':'floating')
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    window.webContents.on('will-navigate',event=>event.preventDefault())
    window.once('closed',()=>{if(child===window)child=undefined})
  })
  for(const name of ['did-start-loading','render-process-gone','destroyed'])wc.on(name,close)
}
module.exports = {setupPip}
