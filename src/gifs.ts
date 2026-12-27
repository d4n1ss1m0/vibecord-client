import { inject, provide, shallowRef, watch, type InjectionKey } from 'vue'
import type {Attachment} from './chat'

export type Gif = {key:string,name:string,date:number,href?:string,blob?:Blob,source?:string}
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
function library(account:()=>string|undefined) {
  const items=shallowRef<Gif[]>([])
  const error=shallowRef('')
  let session:Promise<IDBDatabase>|undefined
  watch(account,(owner,_,cleanup)=>{
    items.value=[]
    error.value=''
    session=undefined
    if(!owner)return
    const db=session=database(owner)
    cleanup(()=>{void db.then(d=>d.close()).catch(()=>{})})
    void db.then(d=>{
      const req=d.transaction('favorites').objectStore('favorites').getAll()
      req.onsuccess=()=>{if(session===db)items.value=req.result.sort((a,b)=>b.date-a.date)}
      req.onerror=()=>{if(session===db)error.value='Не удалось прочитать избранное.'}
    }).catch(()=>{if(session===db)error.value='Хранилище GIF недоступно.'})
  },{immediate:true})

  async function write(key:string,gif?:Gif){
    const current=session
    if(!current)throw Error()
    const db=await current
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('favorites','readwrite')
      const store=tx.objectStore('favorites')
      if(gif)store.put(gif)
      else store.delete(key)
      tx.oncomplete=()=>resolve()
      tx.onabort=()=>reject(tx.error)
    })
    if(current!==session)return
    const next=items.value.filter(g=>g.key!==key)
    if(gif)next.unshift(gif)
    items.value=next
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
    if(items.value.includes(gif))void write(gif.key,{...gif,source:id,date:Date.now()}).catch(()=>{error.value='Не удалось обновить избранное.'})
  }
  return {items,error,addLink,addFile,sent,remove:(key:string)=>write(key)}
}
const key:InjectionKey<ReturnType<typeof library>>=Symbol('favorite-gifs')
export function provideGifs(account:()=>string|undefined){provide(key,library(account))}
export function useGifs(){return inject(key)!}
