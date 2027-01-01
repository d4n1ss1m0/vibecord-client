const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const ts=require('typescript')
const {setupChat}=require('../electron/chat.cjs')
const api={}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/emojiImage.ts'),'utf8'),
  {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{exports:api,Blob,TextDecoder,DataView})

test('emoji sampling retains short GIFs and preserves total playback time when reducing frames',()=>{
  for(const n of [2,24,25,48,97]){
    const frames=Array.from({length:n},(_,i)=>i), delays=frames.map(i=>20+i)
    const result=api.sampleFrames(frames,delays)
    assert.equal(result.frames.length,Math.min(n,24))
    assert.equal(result.delays.length,result.frames.length)
    assert.equal(result.frames[0],0)
    assert.equal(result.delays.reduce((a,b)=>a+b),delays.reduce((a,b)=>a+b))
    if(n<=24)assert.deepEqual([...result.frames],frames)
  }
})
test('emoji file validation rejects invalid GIFs before decoding',async()=>{
  await assert.rejects(api.prepareEmoji(new Blob(['not a gif file'],{type:'image/gif'})),/format/)
  await assert.rejects(api.prepareEmoji(new Blob([Buffer.from('474946383961ffffffff000000','hex')],{type:'image/gif'})),/limit/)
})
test('animated emoji IPC enforces frame sizes, timing and server scope',()=>{
  const handlers={},calls=[],event={senderFrame:1}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'session',request:(...args)=>calls.push(args)})
  const add=handlers['chat:add-emoji'],pixels=new Uint8Array(32768)
  for(const delays of [[],[10,100],[20,20,20],[10000,20],[50.5,50],['100',50]]){
    assert.throws(()=>add(event,'wave',pixels,'home',delays),/invalid_emoji/)
  }
  assert.throws(()=>add(event,'wave',pixels,'../x',[20,20]),/invalid_server/)
  add(event,'wave',pixels,'home',[80,120])
  assert.deepEqual(calls[0],['/api/v1/chat/emojis?server=home',{name:'wave',image:Buffer.from(pixels).toString('base64'),delays_ms:[80,120]},'session'])
  add(event,'cat','png','home')
  assert.deepEqual(calls[1][1],{name:'cat',image:'png'})
})

test('same emoji name can target different servers for uploads and lookups',()=>{
  const handlers={},calls=[],event={senderFrame:1}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'session',request:(...args)=>calls.push(args)})
  for(const server of ['home','s_'+'a'.repeat(22)]){
    handlers['chat:add-emoji'](event,'cat','png',server)
    handlers['chat:emojis'](event,server)
    const route='/api/v1/chat/emojis?server='+server
    assert.deepEqual(calls.splice(0).map(args=>args[0]),[route,route+'&animated=1'])
  }
})
