// The viewer copies a video track into a same-origin blank document. No URL from chat is allowed.
function setupPip(wc, trusted) {
  let child
  function close() {
    if (child && !child.isDestroyed()) child.destroy()
    child = undefined
  }
  wc.setWindowOpenHandler(({url,frameName}) => {
    if (!trusted(wc.mainFrame) || url !== 'about:blank' || frameName !== 'vibecord-pip' || child) return {action:'deny'}
    return {action:'allow',overrideBrowserWindowOptions:{
      title:'VibeCord',width:480,height:270,useContentSize:true,minWidth:240,minHeight:135,
      alwaysOnTop:true,autoHideMenuBar:true,fullscreenable:false,backgroundColor:'#08090c'
    }}
  })
  wc.on('did-create-window', window => {
    child = window
    window.setMenu(null)
    window.setAlwaysOnTop(true,'floating')
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    window.webContents.on('will-navigate',event=>event.preventDefault())
    window.once('closed',()=>{if(child===window)child=undefined})
  })
  for(const name of ['did-start-loading','render-process-gone','destroyed'])wc.on(name,close)
}
module.exports = {setupPip}
