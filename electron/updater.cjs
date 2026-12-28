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

// Start outside the temporary AppImage mount. The pipe closes on process exit,
// after Electron releases its single-instance lock.
async function restartLinux(target) {
  const {spawn}=require('node:child_process')
  const {once}=require('node:events')
  const env={...process.env}
  for(const key of ['APPIMAGE','APPDIR','ARGV0','OWD','APPIMAGE_MOUNT_DIR'])delete env[key]
  const child=spawn('/bin/sh',['-c','read -r unused || exec "$1"','vibecord-restart',target],{
    detached:true,env,cwd:path.dirname(target),stdio:['pipe','ignore','ignore']
  })
  await once(child,'spawn')
  child.stdin.unref()
  child.unref()
}

async function replaceAppImage(app,file,m,inCall,origin,restart=restartLinux) {
  const current=await fs.realpath(process.env.APPIMAGE)
  if(!path.isAbsolute(process.env.APPIMAGE) || !current.endsWith('.AppImage'))throw Error('install')
  // Keep custom filenames and migrate the old distribution name only once.
  const migrate=/^VibeCord-\d+\.\d+\.\d+-x86_64\.AppImage$/.test(path.basename(current))
  const target=migrate ? path.join(path.dirname(current),'VibeCord.AppImage') : current
  const original=await fs.open(current,'r')
  try {
    const header=Buffer.alloc(11)
    await original.read(header)
    if(header.toString('hex',0,4)!=='7f454c46' || header.toString('hex',8)!=='414902')throw Error('install')
  } finally {await original.close()}
  const temp=target+'.'+randomUUID()+'.part'
  const backup=current+'.previous-'+app.getVersion()
  const {createAutostart}=require('./autostart.cjs')
  const startup=image=>createAutostart({app,origin,env:{...process.env,APPIMAGE:image}})
  const alias=temp+'.link'
  let installed=false, changedStartup=false, linked=false
  try {
    await fs.copyFile(file,temp,constants.COPYFILE_EXCL)
    if(!await verified(temp,m))throw Error('integrity')
    await fs.chmod(temp,((await fs.stat(current)).mode & 0o777) | 0o100)
    if(inCall())return false
    await fs.link(current,backup)
    linked=true
    if(migrate){
      // Exclusive creation protects another installation in this directory.
      await fs.link(temp,target)
      installed=true
      await fs.symlink(path.basename(target),alias)
      const enabled=await startup(current)().catch(error=>{
        if(error.message==='external_autostart')return false
        throw error
      })
      if(enabled){
        await startup(target)(true)
        changedStartup=true
      }
      // Old desktop shortcuts still resolve to the current release.
      await fs.rename(alias,current)
    }else{
      await fs.rename(temp,current)
      installed=true
    }
    await restart(target)
    return true
  } catch(error) {
    if(changedStartup)await startup(current)(true)
    if(linked){
      if(installed && (!migrate || (await fs.lstat(current)).isSymbolicLink()))await fs.rename(backup,current)
      else await fs.unlink(backup)
    }
    if(migrate && installed)await fs.unlink(target)
    throw error
  } finally {
    await fs.rm(temp,{force:true})
    await fs.rm(alias,{force:true})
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
module.exports={setupUpdater,replaceAppImage,restartLinux}
