const path=require('node:path')
const {detector,watchFullscreen}=require('./fullscreen.cjs')

function validState(data){
  const label=value=>typeof value==='string' && value.length<=256 && !/[\x00-\x1f]/.test(value)
  return data && ['auto','games','always','preview'].includes(data.mode) &&
    (data.mode!=='games'||(Array.isArray(data.games)&&data.games.length>0&&data.games.length<=32&&data.games.every(label))) &&
    ['tl','tr','bl','br'].includes(data.corner) && label(data.room) &&
    typeof data.mic==='boolean' && typeof data.deaf==='boolean' &&
    Array.isArray(data.names)&&data.names.length<=6&&data.names.every(label)
}

function bounds(area,corner,count){
  const width=254,height=34+count*38,margin=18
  return {width,height,
    x:area.x+(corner.endsWith('r')?area.width-width-margin:margin),
    y:area.y+(corner.startsWith('b')?area.height-height-margin:margin)}
}

function setupOverlay({BrowserWindow,ipcMain,app,screen},win,trusted,loggedIn,kind=detector(),watch=watchFullscreen){
  const wc=win.webContents
  let panel,ready=false,state,stopWatch,full=false,point,failed=false,revision=0
  function stop(){
    revision++
    stopWatch?.()
    stopWatch=undefined
    full=false
    point=undefined
    state=undefined
    ready=false
    if(panel&&!panel.isDestroyed())panel.destroy()
    panel=undefined
  }
  function status(error){
    if(failed===error)return
    failed=error
    if(!wc.isDestroyed()&&trusted(wc.mainFrame))wc.send('overlay:error',error)
  }
  function draw(){
    try {render()} catch {stop();status(true)}
  }
  function render(){
    if(!state || !loggedIn())return
    const automatic=state.mode==='auto'||state.mode==='games'
    if(automatic && (!full||win.isFocused())){
      panel?.hide()
      return
    }
    const display=point?screen.getDisplayNearestPoint(screen.screenToDipPoint(point)):
      state.mode==='preview'?screen.getDisplayMatching(win.getBounds()):screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const rect=bounds(automatic?display.bounds:display.workArea,state.corner,state.names.length)
    if(!panel){
      const current=new BrowserWindow({...rect,show:false,frame:false,transparent:true,backgroundColor:'#00000000',
        hasShadow:false,focusable:false,skipTaskbar:true,resizable:false,movable:false,fullscreenable:false,
        alwaysOnTop:true,autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
          backgroundThrottling:false,preload:path.join(__dirname,'overlay-preload.cjs')}})
      panel=current
      current.setIgnoreMouseEvents(true)
      current.setAlwaysOnTop(true,'screen-saver')
      current.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true})
      current.webContents.setWindowOpenHandler(()=>({action:'deny'}))
      current.webContents.on('will-navigate',e=>e.preventDefault())
      current.once('closed',()=>{if(panel===current){panel=undefined;ready=false}})
      current.loadFile(path.join(__dirname,'overlay.html')).then(()=>{
        if(panel===current){ready=true;draw()}
      }).catch(()=>{if(panel===current){stop();status(true)}})
      return
    }
    if(!ready)return
    panel.setBounds(rect)
    const {room,mic,deaf,names}=state
    panel.webContents.send('overlay:render',{room,mic,deaf,names})
    if(!panel.isVisible())panel.showInactive()
  }
  ipcMain.handle('overlay:kind',event=>trusted(event.senderFrame)?kind:'manual')
  ipcMain.on('overlay:state',(event,next)=>{
    if(!trusted(event.senderFrame))return
    if(!next||!loggedIn()||!validState(next)){stop();return}
    const {mode,corner,room,mic,deaf,names}=next
    next={mode,corner,room,mic,deaf,names,games:mode==='games'?next.games:undefined}
    if(next.mode!==state?.mode || JSON.stringify(next.games)!==JSON.stringify(state?.games)){
      stop()
      status(false)
    }
    state=next
    if((state.mode==='auto'||state.mode==='games')&&!stopWatch){
      if(kind==='manual'){status(true);return}
      const run=revision
      stopWatch=watch(kind,(active,center,error=false)=>{
        if(run!==revision)return
        status(error)
        const changed=full!==active||point?.x!==center?.x||point?.y!==center?.y
        full=active
        point=center
        if(changed)draw()
      },state.mode==='games'?state.games:undefined)
    }
    draw()
  })
  win.on('focus',draw)
  win.on('blur',draw)
  wc.on('did-start-loading',stop)
  wc.on('render-process-gone',stop)
  wc.on('destroyed',stop)
  app.on('before-quit',stop)
  return stop
}
module.exports={setupOverlay,validState,bounds}
