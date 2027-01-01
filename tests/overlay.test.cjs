const test=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {detector,linuxFullscreen,windowsTarget}=require('../electron/fullscreen.cjs')
const {setupOverlay,validState,bounds}=require('../electron/overlay.cjs')

test('foreground checks distinguish fullscreen video from exact game matches',async()=>{
  assert.equal(detector('linux',{DISPLAY:':0',WAYLAND_DISPLAY:'wayland-0'}),'manual')
  assert.equal(detector('linux',{HYPRLAND_INSTANCE_SIGNATURE:'yes'}),'hyprland')
  assert.equal(detector('linux',{DISPLAY:':0'}),'x11')
  assert.deepEqual(windowsTarget('-960 540 Game Name.exe',['game name.EXE']),{x:-960,y:540})
  assert.equal(windowsTarget('10 20 notgame.exe',['game.exe']),undefined)
  assert.equal(windowsTarget('-',undefined),undefined)
  const hypr=async()=>({stdout:JSON.stringify({pid:process.pid+1,class:'Steam_App_42',fullscreen:1})})
  assert.equal(await linuxFullscreen('hyprland',undefined,hypr),false)
  assert.equal(await linuxFullscreen('hyprland',['steam_app_42'],hypr),true)
  const xprop=async(_,args)=>({stdout:args[0]==='-root'?'window id # 0xa2':args.includes('WM_CLASS')?'WM_CLASS(STRING) = "browser", "Browser"':'_NET_WM_STATE(ATOM) = _NET_WM_STATE_FULLSCREEN'})
  assert.equal(await linuxFullscreen('x11',undefined,xprop),true)
  assert.equal(await linuxFullscreen('x11',['game'],xprop),false)
})
test('overlay is click-through, ignores stale detections and stops on renderer loss',async()=>{
  const area={x:0,y:0,width:1920,height:1080}
  const ipcMain=Object.assign(new EventEmitter(),{handle(){}})
  const win=Object.assign(new EventEmitter(),{webContents:new EventEmitter(),isFocused:()=>false})
  const screen={getDisplayNearestPoint:()=>({bounds:area,workArea:area}),getCursorScreenPoint:()=>({x:1,y:1})}
  let panel,detect,stops=0
  class Panel extends EventEmitter{
    constructor(opts){
      super()
      panel=this
      assert.equal(opts.focusable,false)
      assert.equal(opts.webPreferences.sandbox,true)
      this.webContents=Object.assign(new EventEmitter(),{setWindowOpenHandler(){},send:(key,data)=>this.data=data})
    }
    setIgnoreMouseEvents(value){this.ignore=value}
    setAlwaysOnTop(value){this.top=value}
    setVisibleOnAllWorkspaces(){}
    async loadFile(){}
    isVisible(){return this.visible}
    showInactive(){this.visible=true}
    hide(){this.visible=false}
    setBounds(rect){this.rect=rect}
    isDestroyed(){return this.closed}
    destroy(){this.closed=true}
  }
  setupOverlay({BrowserWindow:Panel,ipcMain,app:new EventEmitter(),screen},win,f=>f===1,()=>true,'x11',(_,cb)=>{detect=cb;return ()=>stops++})
  const state={mode:'games',games:['foo'],corner:'br',mic:true,deaf:false,room:'Games',names:['A']}
  assert.equal(validState({...state,names:['bad\nname']}),false)
  ipcMain.emit('overlay:state',{senderFrame:2},state)
  assert.equal(detect,undefined)
  ipcMain.emit('overlay:state',{senderFrame:1},state)
  assert.equal(panel,undefined)
  detect(true)
  await Promise.resolve()
  assert.ok(panel.ignore&&panel.top&&panel.visible)
  assert.deepEqual(panel.rect,bounds(area,'br',1))
  assert.equal(panel.data.games,undefined)
  detect(false)
  assert.equal(panel.visible,false)
  win.webContents.emit('render-process-gone')
  detect(true)
  assert.ok(panel.closed&&!panel.visible)
  assert.equal(stops,1)
})
