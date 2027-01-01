const {execFile,spawn}=require('node:child_process')
const {promisify}=require('node:util')
const {createInterface}=require('node:readline')
const path=require('node:path')
const exec=promisify(execFile)

function detector(platform=process.platform,env=process.env) {
  if(platform==='win32')return 'windows'
  if(platform!=='linux')return 'manual'
  if(env.HYPRLAND_INSTANCE_SIGNATURE)return 'hyprland'
  return env.DISPLAY && !env.WAYLAND_DISPLAY && env.XDG_SESSION_TYPE!=='wayland'?'x11':'manual'
}
function matches(games,name){
  return !!name && games.some(game=>game.toLowerCase()===name.toLowerCase())
}
async function linuxFullscreen(kind,games,run=exec){
  const read=async(cmd,args)=>(await run(cmd,args,{timeout:1000,maxBuffer:16384,env:{...process.env,LC_ALL:'C'}})).stdout
  if(kind==='hyprland'){
    const w=JSON.parse(await read('hyprctl',['-j','activewindow']))
    if(!w.pid||w.pid===process.pid)return false
    return games?matches(games,w.class):w.fullscreen===true||w.fullscreen===2||w.fullscreen===3
  }
  if(kind!=='x11')return false
  const root=await read('xprop',['-root','_NET_ACTIVE_WINDOW'])
  const id=root.match(/0x[0-9a-f]+/i)?.[0]
  if(!id || id==='0x0')return false
  const state=await read('xprop',['-id',id,'_NET_WM_PID',games?'WM_CLASS':'_NET_WM_STATE'])
  if(Number(state.match(/_NET_WM_PID[^=]*=\s*(\d+)/)?.[1])===process.pid)return false
  if(games)return Array.from(state.matchAll(/"([^"]+)"/g)).some(m=>matches(games,m[1]))
  return /\b_NET_WM_STATE_FULLSCREEN\b/.test(state)
}
function windowsTarget(line,games){
  const match=/^(-?\d+) (-?\d+)(?: (.+))?$/.exec(line)
  if(match && (!games||matches(games,match[3])))return {x:Number(match[1]),y:Number(match[2])}
}
function watchFullscreen(kind,change,games){
  if(kind==='windows'){
    const child=spawn(path.join(__dirname,'bin','vibecord-fullscreen.exe'),[String(process.pid),games?'games':'full'],{windowsHide:true,stdio:['ignore','pipe','ignore']})
    const lines=createInterface({input:child.stdout})
    lines.on('line',line=>{
      const point=windowsTarget(line,games)
      change(!!point,point)
    })
    let stopped=false
    const failed=()=>{if(!stopped) change(false,undefined,true)}
    child.on('error',failed)
    child.on('exit',failed)
    return ()=>{stopped=true;lines.close();child.kill()}
  }
  let stopped=false,timer
  async function check(){
    try{
      const full=await linuxFullscreen(kind,games)
      if(!stopped)change(full)
    }catch{if(!stopped)change(false,undefined,true)}
    if(!stopped)timer=setTimeout(check,900)
  }
  void check()
  return ()=>{stopped=true;clearTimeout(timer)}
}
module.exports={watchFullscreen,linuxFullscreen,detector,windowsTarget}
