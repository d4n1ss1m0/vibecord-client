const path = require('node:path')
const fs = require('node:fs/promises')
const { constants, createWriteStream } = require('node:fs')
const { randomUUID, createPublicKey } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { newer, readManifest, digest } = require('./update-format.cjs')

async function fetchManifest(url) {
  const res = await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
  if(res.status===404){await res.body?.cancel(); return null}
  if(!res.ok)throw Error('network')
  const parts=[]
  let size=0
  for await(const part of res.body){
    size+=part.length
    if(size>8192)throw Error('manifest')
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

async function verified(file,m) {
  const info=await fs.lstat(file)
  return info.isFile() && info.size===m.size && await digest(file)===m.sha256
}

async function download(url,file,m,progress) {
  try { if(await verified(file,m))return } catch(e){if(e.code!=='ENOENT')throw e}
  const temp=file+'.'+randomUUID()+'.part'
  try {
    const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(900000)})
    if(res.status!==200)throw Error('network')
    let total=0,last=0
    async function* chunks(){
      for await(const chunk of res.body){
        total+=chunk.length
        if(total>m.size)throw Error('integrity')
        const value=Math.floor(total*100/m.size)
        if(value!==last)progress(last=value)
        yield chunk
      }
    }
    await pipeline(chunks(),createWriteStream(temp,{flags:'wx',mode:0o600}))
    if(!await verified(temp,m))throw Error('integrity')
    await fs.rename(temp,file)
  } finally {await fs.rm(temp,{force:true})}
}

async function replaceAppImage(app,file,m,inCall,origin) {
  const current=await fs.realpath(process.env.APPIMAGE)
  if(!path.isAbsolute(process.env.APPIMAGE) || !current.endsWith('.AppImage'))throw Error('install')
  const target=path.join(path.dirname(current),path.basename(file))
  if(path.dirname(target)!==path.dirname(current) || !path.basename(target).endsWith('.AppImage'))throw Error('install')
  if(target===current)throw Error('install')
  const original=await fs.open(current,'r')
  try {
    const header=Buffer.alloc(11)
    await original.read(header)
    if(header.toString('hex',0,4)!=='7f454c46' || header.toString('hex',8)!=='414902')throw Error('install')
  } finally {await original.close()}
  const temp=target+'.'+randomUUID()+'.part'
  const backup=current+'.previous-'+app.getVersion()
  const oldAutostart=require('./autostart.cjs').createAutostart({app,origin,env:{...process.env,APPIMAGE:current}})
  const newAutostart=require('./autostart.cjs').createAutostart({app,origin,env:{...process.env,APPIMAGE:target}})
  let createdBackup=false
  try {
    let targetExists=false
    try {
      targetExists=true
      if(!await verified(target,m))throw Error('target_exists')
    } catch(e) {if(e.code==='ENOENT')targetExists=false; else throw e}
    if(!targetExists){
      await fs.copyFile(file,temp,constants.COPYFILE_EXCL)
      if(!await verified(temp,m))throw Error('integrity')
      await fs.chmod(temp,(await fs.stat(current)).mode & 0o777)
    }
    if(inCall())return false
    try {await fs.link(current,backup); createdBackup=true}
    catch(e){
      if(e.code!=='EEXIST' || await digest(backup)!==await digest(current))throw e
    }
    try {
      if(!targetExists)await fs.rename(temp,target)
    } catch(e){await fs.unlink(backup); throw e}
    let autostartUpdated=false
    try {
      if(await oldAutostart()){
        await newAutostart(true)
        autostartUpdated=true
      }
      app.relaunch({execPath:target,args:[]})
      // The old image is retained under the rollback name created above.
      // Remove its original versioned name so future launches use the new one.
      await fs.unlink(current).catch(()=>{})
    } catch(e){
      if(autostartUpdated)await oldAutostart(true).catch(()=>{})
      if(!targetExists)await fs.rm(target,{force:true})
      if(createdBackup)await fs.rm(backup,{force:true})
      throw e
    }
    return true
  } finally {
    await fs.rm(temp,{force:true})
  }
}

function setupUpdater({app,ipcMain,api,wc,trusted,inCall,packaged}) {
  const platform=process.platform+'-'+process.arch
  // AppRun keeps the upstream electron executable name. Use our package marker.
  const supported=packaged && ((platform==='win32-x64' && app.isPackaged) ||
    (platform==='linux-x64' && !!process.env.APPIMAGE?.endsWith('.AppImage') &&
     path.isAbsolute(process.env.APPIMAGE)))
  const current=app.getVersion()
  const directory=path.join(app.getPath('userData'),'desktop-updates')
  const base=new URL('/updates/',api)
  let state={current,phase:supported?'idle':'unsupported'}
  let ready
  function report(phase,extra={}){
    state={current,phase,...extra}
    if(!wc.isDestroyed() && trusted(wc.mainFrame))wc.send('updates:state',state)
  }
  async function check(){
    if(!supported || ['checking','downloading','installing','ready'].includes(state.phase))return
    report('checking')
    try {
      const json=await fetchManifest(new URL(platform+'.json',base))
      if(!json)return report('unpublished')
      const key=createPublicKey(await fs.readFile(path.join(__dirname,'update-public.pem')))
      let m
      try {m=readManifest(json,key,platform,api.origin)}
      catch {return report('invalid')}
      if(!newer(m.version,current))return report('current')
      const file=path.join(directory,m.file)
      await fs.mkdir(directory,{recursive:true,mode:0o700})
      const progress=percent=>report('downloading',{version:m.version,percent})
      progress(0)
      await download(new URL(m.file,base),file,m,progress)
      ready={file,m}
      report('ready',{version:m.version})
    } catch(e){report(e.message==='integrity'?'invalid':'failed')}
  }
  async function install(){
    if(!ready || state.phase!=='ready' || inCall())return
    const {file,m}=ready
    report('installing',{version:m.version})
    try {
      if(!await verified(file,m))throw Error('integrity')
      if(inCall())return report('ready',{version:m.version})
      if(process.platform==='linux'){
        if(!await replaceAppImage(app,file,m,inCall,api.origin))return report('ready',{version:m.version})
      }
      else app.relaunch({execPath:file,args:['/S','/VibeUpdate']})
      app.quit()
    } catch(e){
      ready=undefined
      report(e.message==='integrity'?'invalid':'installFailed')
    }
  }
  ipcMain.handle('updates:command',async(event,command)=>{
    if(!trusted(event.senderFrame))throw Error('unauthorized')
    if(command==='check')void check()
    else if(command==='install')await install()
    else if(command!=='status')throw Error('invalid_request')
    return state
  })
  if(supported){
    // Only remove completed releases already installed and interrupted downloads.
    void fs.readdir(directory).then(async files=>{
      for(const name of files){
        const match=/^VibeCord-(\d+\.\d+\.\d+)-(?:Setup-x64\.exe|x86_64\.AppImage)(\.[a-f0-9-]{36}\.part)?$/.exec(name)
        if(match && (match[2] || !newer(match[1],current)))await fs.unlink(path.join(directory,name))
      }
    }).catch(()=>{})
    setTimeout(check,12000).unref()
    setInterval(check,6*60*60*1000).unref()
  }
}
module.exports={setupUpdater,replaceAppImage}
