const test = require('node:test')
const assert = require('node:assert/strict')
const fsSync = require('node:fs')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const {createAutostart, setupAutostart, flag} = require('../electron/autostart.cjs')

async function linux(t, opts={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'vc-login-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const file=path.join(root,'autostart','vibecord.desktop')
  const update=createAutostart({platform:'linux',app:{isPackaged:true},exe:'/opt/VibeCord/usr/lib/vibecord/electron',
    ...opts,env:{XDG_CONFIG_HOME:root,APPIMAGE:opts.image}})
  return {file,update}
}

test('Linux registers the original AppImage then disables it without touching other entries',async t=>{
  const {file,update}=await linux(t,{image:'/home/тест/Мои файлы/VibeCord 100%.AppImage'})
  assert.equal(await update(),false)
  await assert.rejects(fs.access(file),{code:'ENOENT'})
  assert.equal(await update(true),true)
  const entry=await fs.readFile(file,'utf8')
  assert.ok(entry.includes('Exec="/usr/bin/env" "/home/тест/Мои файлы/VibeCord 100%%.AppImage" "'+flag+'"'))
  assert.equal(await update(),true)
  await fs.appendFile(file,'Hidden=true\n')
  assert.equal(await update(),false)
  await update(true)
  assert.equal(await update(),true)
  assert.equal(await update(false),false)
  assert.equal(await update(false),false)
  await assert.rejects(fs.access(file),{code:'ENOENT'})
})

test('extracted Linux client uses AppRun and respects manually managed entries',async t=>{
  const {file,update}=await linux(t)
  await update(true)
  assert.match(await fs.readFile(file,'utf8'),/Exec="\/usr\/bin\/env" "\/opt\/VibeCord\/AppRun"/)
  await fs.writeFile(file,'[Desktop Entry]\nExec=custom\n')
  for(const value of [true,false,undefined])await assert.rejects(update(value),/external_autostart/)
  assert.match(await fs.readFile(file,'utf8'),/Exec=custom/)
})

test('Linux development launch retains the configured origin and rejects control characters',async t=>{
  const {file,update}=await linux(t,{app:{isPackaged:false,getAppPath:()=>'/home/user/Мой проект'},origin:'https://example.test'})
  await update(true)
  const entry=await fs.readFile(file,'utf8')
  assert.ok(entry.includes('"/usr/bin/env" "MEDIA_ORIGIN=https://example.test"'))
  assert.ok(entry.includes('"/home/user/Мой проект"'))
  const bad=await linux(t,{image:'/tmp/app\nExec=other'})
  await assert.rejects(bad.update(true),/invalid_startup_path/)
})

test('Windows uses the same executable and arguments for registration and readback',async()=>{
  let state=false, allowed=true
  const exe='C:\\Program Files\\VibeCord\\VibeCord.exe'
  const app={isPackaged:true,
    setLoginItemSettings(options){
      assert.deepEqual(options,{path:exe,args:[flag],name:'VibeCord',openAtLogin:options.enabled,enabled:options.enabled})
      state=options.openAtLogin
    },
    getLoginItemSettings(options){
      assert.deepEqual(options,{path:exe,args:[flag]})
      return {openAtLogin:state,executableWillLaunchAtLogin:allowed}
    }}
  const update=createAutostart({platform:'win32',app,exe})
  assert.equal(await update(),false)
  assert.equal(await update(true),true)
  allowed=false
  assert.equal(await update(),false)
  await update(false)
  assert.equal(state,false)
})

async function windows(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'vc-win-user-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const exe='C:\Users\Test\AppData\Local\Programs\VibeCord\VibeCord.exe'
  const file=path.join(root,'Microsoft','Windows','Start Menu','Programs','Startup','VibeCord-autostart.lnk')
  const shell={
    readShortcutLink(file){
      if(!fsSync.existsSync(file))throw Error('Failed to read shortcut link')
      return JSON.parse(fsSync.readFileSync(file,'utf8'))
    },
    writeShortcutLink(file,operation,details){
      fsSync.writeFileSync(file,JSON.stringify(details))
      return true
    }
  }
  const app={isPackaged:true,getPath:()=>root,
    setLoginItemSettings(){throw Error('registry denied')},
    getLoginItemSettings:()=>({openAtLogin:false,executableWillLaunchAtLogin:false,launchItems:[]})}
  return {update:createAutostart({platform:'win32',app,shell,exe}),file,app,exe,shell}
}

test('Windows fallback works with no shortcut and denied registry writes in both directions',async t=>{
  const {update,file,exe,shell}=await windows(t)
  assert.equal(await update(),false)
  assert.equal(await update(true),true)
  assert.equal(shell.readShortcutLink(file).target,exe)
  assert.equal(shell.readShortcutLink(file).args,flag)
  assert.equal(await update(),true)
  assert.equal(await update(false),false)
  await assert.rejects(fs.access(file),{code:'ENOENT'})
  assert.equal(await update(),false)
})

test('Windows reads the named user entry and respects disabled startup',async t=>{
  const {update,file,exe,app}=await windows(t)
  const item={name:'VibeCord',scope:'user',path:exe,args:[flag],enabled:true}
  app.getLoginItemSettings=()=>({openAtLogin:false,executableWillLaunchAtLogin:true,launchItems:[item]})
  assert.equal(await update(),true)
  item.enabled=false
  assert.equal(await update(true),false)
  await assert.rejects(fs.access(file),{code:'ENOENT'})
})

test('Windows removes the fallback when registry registration succeeds later',async t=>{
  const {update,file,app}=await windows(t)
  assert.equal(await update(true),true)
  app.getLoginItemSettings=()=>({openAtLogin:true,executableWillLaunchAtLogin:true})
  assert.equal(await update(true),true)
  await assert.rejects(fs.access(file),{code:'ENOENT'})
  assert.equal(await update(false),true)
})

test('Windows keeps unrelated shortcuts intact',async t=>{
  const {update,file}=await windows(t)
  await fs.mkdir(path.dirname(file),{recursive:true})
  const other=JSON.stringify({target:'other.exe',args:flag})
  await fs.writeFile(file,other)
  await assert.rejects(update(true),/external_autostart/)
  assert.equal(await fs.readFile(file,'utf8'),other)
})

test('autostart IPC refuses other frames and arbitrary commands',()=>{
  let handle
  setupAutostart({ipcMain:{handle:(_,fn)=>handle=fn},trusted:f=>f===1,platform:'win32',app:{isPackaged:true}})
  assert.throws(()=>handle({senderFrame:2},true),/unauthorized/)
  assert.throws(()=>handle({senderFrame:1},'cmd.exe'),/invalid_request/)
})
