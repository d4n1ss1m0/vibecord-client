const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const ts=require('typescript')
const vue=require('vue')
const {setupChat}=require('../electron/chat.cjs')
const code=ts.transpile(readFileSync(require.resolve('../src/gifs.ts'),'utf8'),
  {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})

function device(account,favorites,local=new Map()){
  const db={close(){},transaction(){
    const tx={objectStore:()=>({
      getAll(){
        const req={result:[...local.values()]}
        queueMicrotask(()=>req.onsuccess())
        return req
      },
      delete(key){local.delete(key);queueMicrotask(()=>tx.oncomplete())},
      put(g){local.set(g.key,g);queueMicrotask(()=>tx.oncomplete())}
    })}
    return tx
  }}
  const indexedDB={open(){const req={result:db};queueMicrotask(()=>req.onsuccess());return req}}
  let library
  const exports={}
  runInNewContext(code,{exports,URL,indexedDB,setTimeout,window:{mediaSpike:{chat:{favorites}}},
    require:()=>({...vue,provide:(_,value)=>{library=value}})})
  exports.provideGifs(()=>account.value)
  return library
}

test('GIF migration keeps unconfirmed records, deduplicates, syncs deletion and isolates accounts',async()=>{
  const href='https://example.org/cat.gif'
  const local=new Map([[href,{href,key:href,name:'cat.gif',date:1}]])
  const account=vue.ref('alice')
  let fail=true,uploads=0
  const saved=new Map()
  async function server(owner,action,value){
    if(action==='list')return {items:saved.has(owner)?[saved.get(owner)]:[]}
    if(action==='remove')return saved.delete(owner)
    if(fail)throw Error('HTTP 503')
    uploads++
    const row={id:'a'.repeat(32),date:2,href:value}
    saved.set(owner,row)
    return row
  }
  const first=device(account,server,local)
  await first.refresh()
  assert.equal(local.size,1)
  fail=false
  await first.refresh()
  assert.equal(local.size,0)
  await first.addLink(href)
  assert.equal(uploads,1)
  const second=device(account,server)
  await second.refresh()
  assert.equal(second.items.value[0].href,href)
  account.value='bob'
  assert.equal(second.items.value.length,0)
  await second.refresh()
  assert.equal(second.items.value.length,0)
  account.value='alice'
  await second.refresh()
  await second.remove(href)
  await first.refresh()
  assert.equal(first.items.value.length,0)
})

test('GIF IPC rejects untrusted frames, invalid IDs and unbounded uploads',async()=>{
  const handlers={}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'token',request:(...args)=>args})
  const favorites=handlers['chat:favorites']
  const event={senderFrame:1}
  await assert.rejects(favorites({},'alice','list'),/unauthorized/)
  await assert.rejects(favorites(event,'alice&owner=bob','list'),/invalid_owner/)
  await assert.rejects(favorites(event,'alice','remove','../files'),/invalid_file/)
  await assert.rejects(favorites(event,'alice','upload','a.gif',new Uint8Array(16777217)),/invalid_file/)
  assert.deepEqual(await favorites(event,'alice','list'),['/api/v1/chat/gifs?owner=alice',undefined,'token','GET'])
})

test('missing chat source uploads the saved bytes once and uses the private key for sending',async()=>{
  const key='c'.repeat(64)
  const blob=new Blob(['GIF89a'])
  const local=new Map([[key,{name:'cat.gif',key,blob,source:'a'.repeat(32),date:1}]])
  const calls=[]
  let saved
  const library=device(vue.ref('alice'),async(owner,action,value,bytes)=>{
    if(action==='list')return {items:saved?[saved]:[]}
    calls.push(action)
    if(action==='source')throw Error('HTTP 404 file_not_found')
    assert.equal(Buffer.from(bytes).toString(),'GIF89a')
    const id='b'.repeat(32)
    return saved={id,date:2,file:{id,name:value,sha256:key}}
  },local)
  await library.refresh()
  assert.deepEqual(calls,['source','upload'])
  assert.equal(local.size,0)
  library.sent(library.items.value[0],'d'.repeat(32))
  assert.equal(library.items.value[0].source,saved.id)
})
