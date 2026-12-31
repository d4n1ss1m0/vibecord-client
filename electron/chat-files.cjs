const { createWriteStream } = require('node:fs')
const { rm } = require('node:fs/promises')
const { pipeline } = require('node:stream/promises')
const limit = 100 * 1024 * 1024

function setupFiles({ipcMain, api, wc, token, trusted}, authorize) {
  function progress(id, value) {
    if (!wc.isDestroyed() && trusted(wc.mainFrame)) wc.send('chat:progress', id, value)
  }
  ipcMain.handle('chat:upload', async (event, channel, id, text, files, reply) => {
    authorize(event, channel)
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || typeof text !== 'string' || [...text].length>2000 ||
        !Array.isArray(files) || !files.length || files.length>10) throw Error('invalid_file')
    let total=0
    for (const file of files) {
      if (!file || typeof file.name !== 'string' || !file.name || file.name.length>240 ||
          !(file.bytes instanceof Uint8Array) || !file.bytes.length) throw Error('invalid_file')
      total+=file.bytes.length
      if (total>limit) throw Error('invalid_file')
    }
    if(reply!==undefined && (typeof reply!=='string'||!/^[1-9]\d{0,18}$/.test(reply))) throw Error('invalid_cursor')
    const form = new FormData()
    form.append('message', JSON.stringify({client_id:id,text,reply_to:reply}))
    for (const {name,bytes} of files) form.append('file', new Blob([bytes]), name)
    const req = new Request(new URL('/api/v1/chat/files?channel='+channel,api), {method:'POST',body:form})
    let sent=0, last=0
    const body=req.body.pipeThrough(new TransformStream({
      transform(chunk,controller) {
        controller.enqueue(chunk)
        sent+=chunk.length
        const percent=Math.min(99,Math.floor(sent*100/total))
        if (percent>last) progress(id,last=percent)
      }
    }))
    req.headers.set('Authorization','Bearer '+token())
    const res=await fetch(req.url,{method:'POST',headers:req.headers,body,duplex:'half',redirect:'error',signal:AbortSignal.timeout(300000)})
    if (!res.ok) throw Error('HTTP '+res.status)
    return res.json()
  })
  ipcMain.handle('chat:file', async (event,id,save) => {
    authorize(event)
    if (typeof id!=='string'|| !/^[\w-]{32}$/.test(id) || (save!==null && typeof save!=='string')) throw Error('invalid_file')
    const session=token()
    let target
    if (save!==null) {
      const {dialog,BrowserWindow}=require('electron')
      const result=await dialog.showSaveDialog(BrowserWindow.fromWebContents(wc),{
        defaultPath:save.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+/,'_').slice(0,200)
      })
      if (result.canceled || !result.filePath || token()!==session) return
      target=result.filePath
    }
    const res=await fetch(new URL('/api/v1/chat/files/'+id,api),{headers:{Authorization:'Bearer '+session},redirect:'error',signal:AbortSignal.timeout(300000)})
    if (!res.ok) throw Error('HTTP '+res.status)
    const size=Number(res.headers.get('content-length'))
    if (!Number.isSafeInteger(size)||size<=0||size>(target?limit:16*1024*1024)) {await res.body.cancel();throw Error('invalid_size')}
    let total=0,last=0
    async function* chunks(){
      for await (const chunk of res.body) {
        total+=chunk.length
        if(total>size || session!==token()) throw Error('invalid_file')
        const pct=Math.floor(total*100/size)
        if(target && pct>last) progress(id,last=pct)
        yield chunk
      }
      if(total!==size) throw Error('incomplete')
    }
    if(!target) {
      const result=new Uint8Array(size)
      for await(const chunk of chunks()) result.set(chunk,total-chunk.length)
      return result
    }
    const output=createWriteStream(target,{flags:'wx',mode:0o600})
    let created=false
    output.once('open',()=>{created=true})
    try {await pipeline(chunks(),output)}
    catch(e){if(created) await rm(target,{force:true});throw e}
  })
}
module.exports={setupFiles}
