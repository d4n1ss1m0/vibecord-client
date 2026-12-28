import { inject, provide, shallowRef, watch, type InjectionKey } from 'vue'
import type {Attachment} from './chat'

export type Gif = {favoriteID?:string,key:string,name:string,date:number,href?:string,blob?:Blob,source?:string}
export function gifLink(value:string) {
  try {
    const url=new URL(value.trim())
    if(url.protocol==='https:' && !url.username && !url.password && !url.port &&
       /\.gif$/i.test(url.pathname) && url.href.length<=2000) return url.href
  } catch {}
  return ''
}

function database(owner:string) {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('vibecord.gifs.'+owner,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('favorites',{keyPath:'key'})
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
export type SavedGif = {id:string,date:number,href?:string,file?:Attachment}

function fromServer(row:SavedGif):Gif {
  const href=gifLink(row.href??'')
  if(!row.id || (!href && !row.file))throw Error('invalid_favorite')
  return {favoriteID:row.id,date:row.date,href:href||undefined,source:row.file?.id,
    key:row.file?.sha256??href,name:row.file?.name??new URL(href).pathname.split('/').pop()!}
}

async function save(owner:string,g:Gif) {
  const api=window.mediaSpike.chat
  if(g.href)return fromServer(await api.favorites(owner,'link',g.href))
  if(g.source){
    try{return fromServer(await api.favorites(owner,'source',g.source))}
    catch(e){if(!/HTTP 404(?: file_not_found)?$/.test(String(e)))throw e}
  }
  if(!g.blob)throw Error('file')
  return fromServer(await api.favorites(owner,'upload',g.name,new Uint8Array(await g.blob.arrayBuffer())))
}

function library(account:()=>string|undefined) {
  const items=shallowRef<Gif[]>([])
  const error=shallowRef('')
  const status=shallowRef('')
  let session:ReturnType<typeof start>|undefined
  function start(owner:string){
    const local=database(owner).catch(()=>undefined)
    let chain=Promise.resolve()
    let mode:'unknown'|'local'|'account'='unknown'
    const active=()=>session===state && account()===owner
    function enqueue(task:()=>Promise<void>){
      const next=chain.then(async()=>{if(active())await task()})
      chain=next.catch(()=>{})
      return next
    }
    async function store(key:string,gif?:Gif){
      const db=await local
      if(!db || !active())throw Error('storage')
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('favorites','readwrite')
        const store=tx.objectStore('favorites')
        if(gif)store.put(gif)
        else store.delete(key)
        tx.oncomplete=()=>resolve()
        tx.onabort=()=>reject(tx.error)
      })
    }
    function replace(key:string,g?:Gif){
      if(!active())return
      items.value=[...(g?[g]:[]),...items.value.filter(i=>i.key!==key)]
    }
    async function sync(){
      const db=await local
      let unreadable=!db
      const legacy=db?await new Promise<Gif[]>((resolve,reject)=>{
        const req=db.transaction('favorites').objectStore('favorites').getAll()
        req.onsuccess=()=>resolve(req.result.sort((a:Gif,b:Gif)=>a.date-b.date))
        req.onerror=()=>reject(req.error)
      }).catch(()=>{unreadable=true;return []}):[]
      if(!active())return
      let remote:Gif[]
      try{
        remote=(await window.mediaSpike.chat.favorites(owner,'list')).items.map(fromServer)
      }catch(e){
        if(!active())return
        if(!/HTTP 40[45]$/.test(String(e))||mode==='account')throw e
        mode='local'
        items.value=legacy.reverse()
        status.value='На устройстве · обновите сервер'
        return
      }
      if(!active())return
      mode='account'
      const keys=new Set(remote.map(g=>g.key))
      items.value=[...remote,...legacy.filter(g=>!keys.has(g.key))]
      let pending=unreadable
      for(const g of legacy){
        if(!active())return
        status.value='Перенос GIF в аккаунт…'
        if(!keys.has(g.key)){
          try{
            const saved=await save(owner,g)
            if(!active())return
            replace(g.key,saved)
          }catch(e){
            // A bad legacy entry must not prevent migration of the rest.
            if(!/HTTP 4(00|13)/.test(String(e)))throw e
            pending=true
            continue
          }finally{await new Promise(resolve=>setTimeout(resolve,150))}
        }
        // Only retire a local copy once the account has confirmed it.
        await store(g.key)
      }
      if(active())status.value=pending?'В аккаунте · перенос не завершён':'В аккаунте'
    }
    const state={local,isLocal:()=>mode==='local',refresh:()=>enqueue(async()=>{
      try{await sync()}
      catch(e){if(active())status.value=String(e).includes('HTTP 409')?'Лимит 200 GIF · часть осталась на устройстве':'Синхронизация не завершена'}
    }),write:(key:string,g?:Gif)=>enqueue(async()=>{
      if(mode==='unknown')throw Error('sync')
      const old=items.value.find(i=>i.key===key)
      if(mode==='local'){await store(key,g);replace(key,g);return}
      if(g){
        if(!old?.favoriteID)replace(key,await save(owner,g))
      }else{
        if(old?.favoriteID)await window.mediaSpike.chat.favorites(owner,'remove',old.favoriteID)
        else if(old)await store(key)
        replace(key)
      }
    })}
    return state
  }
  watch(account,(owner,_,cleanup)=>{
    items.value=[]
    error.value=status.value=''
    session=undefined
    if(!owner)return
    const current=session=start(owner)
    void current.refresh()
    cleanup(()=>{session=undefined;void current.local.then(db=>db?.close())})
  },{immediate:true,flush:'sync'})

  async function write(key:string,gif?:Gif){
    if(!session)throw Error('unauthorized')
    await session.write(key,gif)
  }
  async function addLink(value:string){
    const href=gifLink(value)
    if(!href)throw Error('link')
    await write(href,{key:href,href,name:new URL(href).pathname.split('/').pop()!,date:Date.now()})
  }
  async function addFile(blob:Blob,name:string,source?:Attachment){
    const current=session
    if(!blob.size || blob.size>16*1024*1024 || !/^GIF8[79]a$/.test(await blob.slice(0,6).text()))throw Error('file')
    // Keep an independent snapshot even if the original file is moved or edited.
    if(!source)blob=new Blob([await blob.arrayBuffer()],{type:'image/gif'})
    const key=source?.sha256 || Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')
    if(current!==session)return
    const old=items.value.find(g=>g.key===key)
    await write(key,{key,name:source?.name??old?.name??name,blob,source:source?.id??old?.source,date:Date.now()})
  }
  function sent(gif:Gif,id?:string){
    if(!gif.favoriteID && items.value.includes(gif) && session?.isLocal())void write(gif.key,{...gif,source:id,date:Date.now()}).catch(()=>{error.value='Не удалось обновить избранное.'})
  }
  return {items,error,status,refresh:()=>session?.refresh(),addLink,addFile,sent,remove:(key:string)=>write(key)}
}
const key:InjectionKey<ReturnType<typeof library>>=Symbol('favorite-gifs')
export function provideGifs(account:()=>string|undefined){provide(key,library(account))}
export function useGifs(){return inject(key)!}
