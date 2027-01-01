const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { setupTray } = require('../electron/tray.cjs')
const { setupPip } = require('../electron/pip.cjs')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')

test('only closing hides to tray, minimizing stays accessible and explicit quit finishes', async()=>{
  const app = new EventEmitter(), win = new EventEmitter()
  let tray, menu, prompts=0, hidden=0, focused=0, prevented=0, destroyed=false
  app.quit=()=>{ app.emit('before-quit'); win.emit('close',event); app.emit('will-quit') }
  Object.assign(win,{webContents:{isCrashed:()=>false},hide(){hidden++},show(){},focus(){focused++},isDestroyed:()=>false,isMinimized:()=>false})
  const trayIcon={isEmpty:()=>false}
  class Tray extends EventEmitter {
    constructor(image){super();assert.equal(image,trayIcon);tray=this}
    setToolTip(){}
    setContextMenu(items){menu=items}
    isDestroyed(){return destroyed}
    destroy(){destroyed=true}
  }
  setupTray({app,Tray,Menu:{buildFromTemplate:items=>items},
    nativeImage:{createFromPath:path=>{assert.equal(path,"test.png");return trayIcon}},
    dialog:{showMessageBox:async()=>({response:prompts++ ? 0 : 2})}},win,'test.png')
  const event={preventDefault(){prevented++}}
  const close=()=>win.listeners('close')[0](event)
  await close()
  assert.equal(hidden,1)
  await close()
  tray.emit('click')
  await close()
  app.emit('second-instance')
  assert.deepEqual([prompts,hidden,focused,prevented],[0,3,2,3])
  let minimized=true
  win.isMinimized=()=>minimized
  win.restore=()=>{minimized=false}
  win.emit('minimize',event)
  assert.equal(minimized,true)
  assert.deepEqual([prompts,hidden,prevented],[0,3,3])
  menu[0].click()
  assert.equal(minimized,false)
  assert.equal(focused,3)
  assert.equal(menu.at(-1).label,'Выйти из VibeCord')
  menu.at(-1).click()
  assert.ok(destroyed)
  assert.equal(prevented,3)
})

test('inaccessible tray leaves standard close behavior intact',()=>{
  const win=new EventEmitter()
  setupTray({app:new EventEmitter(),nativeImage:{createFromPath:()=>({isEmpty:()=>true})}},win,'')
  assert.equal(win.listenerCount('close'),0)
  assert.equal(win.listenerCount('minimize'),0)
})

test('only allow the trusted local viewer to open a single blank PiP window',()=>{
  const wc = new EventEmitter()
  wc.setWindowOpenHandler=fn=>wc.open=fn
  let fullscreen, full=false
  setupPip(wc,frame=>frame==='trusted',{handle:(_,fn)=>fullscreen=fn},"app.png")
  const target={url:'about:blank',frameName:'vibecord-pip'}
  assert.equal(wc.open(target).action,'deny')
  wc.mainFrame='trusted'
  assert.equal(wc.open({...target,url:'https://example.org'}).action,'deny')
  assert.equal(wc.open({...target,frameName:'other'}).action,'deny')
  const options=wc.open(target).overrideBrowserWindowOptions
  assert.ok(options.alwaysOnTop && options.fullscreenable)
  assert.equal(options.frame,false)
  assert.equal(options.icon,"app.png")
  const child=new EventEmitter()
  let closed=false
  Object.assign(child,{isFullScreen:()=>full,setFullScreen:v=>full=v,setMenu(){},setAlwaysOnTop(){},isDestroyed:()=>closed,destroy(){closed=true},
    webContents:Object.assign(new EventEmitter(),{setWindowOpenHandler(fn){this.open=fn}})})
  wc.emit('did-create-window',child)
  const event={senderFrame:'trusted'}
  assert.throws(()=>fullscreen({},'toggle'),/pip_unavailable/)
  assert.throws(()=>fullscreen(event,'invalid'),/invalid_action/)
  assert.equal(fullscreen(event,'toggle'),true)
  assert.equal(full,true)
  assert.equal(fullscreen(event,'escape'),true)
  assert.equal(full,false)
  assert.equal(fullscreen(event,'escape'),false)
  assert.equal(wc.open(target).action,'deny')
  assert.equal(child.webContents.open(target).action,'deny')
  wc.emit('render-process-gone')
  assert.ok(closed)
})

test('PiP follows video only, switches owners and releases the window without stopping the call',()=>{
  const api={}, popup=new EventTarget()
  let video, opens=0, releases=0
  Object.assign(popup,{closed:false,focus(){},close(){this.closed=true},
    document:{createElement:()=>Object.assign(new EventTarget(),{style:{setProperty(){}},setAttribute(){},append(){}}),body:{style:{},replaceChildren(v){video=v}}}})
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/pip.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{
    exports:api,setTimeout,clearTimeout,window:{open(){opens++;return popup}},MediaStream:class{constructor(tracks){this.tracks=tracks}}
  })
  const track=()=>Object.assign(new EventTarget(),{kind:'video',readyState:'live'})
  const a=track(),b=track()
  const first=api.floatVideo(a,'A',()=>releases++,()=>{})
  const old=video
  api.floatVideo(b,'B',()=>releases++,()=>{})
  first()
  assert.equal(old.srcObject,null)
  assert.equal(opens,1)
  assert.equal(video.srcObject.tracks[0],b)
  assert.equal(video.muted,true)
  a.dispatchEvent(new Event('ended'))
  assert.equal(popup.closed,false)
  b.dispatchEvent(new Event('ended'))
  assert.equal(popup.closed,true)
  assert.equal(video.srcObject,null)
  assert.equal(releases,2)
})

test('Linux tray requires a registered panel, including at automatic startup',async()=>{
  const {linuxTrayHost}=require('../electron/tray.cjs')
  for(const [error,output,expected] of [[null,'(<true>,)\n',true],[null,'(<false>,)',false],[Error('ENOENT'),'',false]]) {
    assert.equal(await linuxTrayHost((cmd,args,opts,done)=>{
      assert.equal(cmd,'gdbus')
      assert.equal(args.at(-1),'IsStatusNotifierHostRegistered')
      done(error,output)
    }),expected)
  }
  let visible=false, quits=0, host=false
  const app=Object.assign(new EventEmitter(),{quit(){quits++}})
  const win=Object.assign(new EventEmitter(),{
    isDestroyed:()=>false, isVisible:()=>visible, isMinimized:()=>false, focus(){},
    show(){visible=true}, hide(){visible=false}, webContents:{isCrashed:()=>false}
  })
  class Tray extends EventEmitter {
    setToolTip(){} setContextMenu(){} isDestroyed(){return false}
  }
  setupTray({app,Tray,Menu:{buildFromTemplate:items=>items},
    nativeImage:{createFromPath:()=>({isEmpty:()=>false})}},win,'test.png',async()=>host)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(visible,true)
  win.emit('minimize')
  assert.equal(visible,true)
  const close=()=>win.listeners('close')[0]({preventDefault(){}})
  await close()
  assert.equal(quits,1)
  host=true
  const pendingClose=close()
  win.emit('minimize')
  await pendingClose
  assert.equal(visible,true)
  assert.equal(quits,1)
  await close()
  assert.equal(visible,false)
  app.emit('second-instance')
  const closing=close()
  app.emit('second-instance')
  await closing
  assert.equal(visible,true)
})
