const test=require('node:test')
const assert=require('node:assert/strict')
const {soundFilter,padVolume,encodePCM,decodePCM}=require('../src/soundpad.ts')
const {setupChat}=require('../electron/chat.cjs')

test('pad ignores duplicate, stale and previous join events',()=>{
  const filter=soundFilter('games','new')
  const event={room:'games',join:'new',at:new Date(10000).toISOString(),id:'a'}
  for(const other of [{room:'other'},{join:'old'},{at:'invalid'}])assert.equal(filter({...event,...other},10000),false)
  assert.equal(filter(event,16000),false)
  assert.equal(filter(event,10000),true)
  assert.equal(filter(event,10001),false)
  assert.equal(filter({...event,id:'b'},10001),true)
})
test('pad multiplies local, sender and clip gains and respects deafen',()=>{
  const mix={master:.5,muted:false,levels:{'user:a':.5,'clip:x':.5,'user:c':0}}
  assert.equal(padVolume(mix,false,.5,'a','x'),.0625)
  assert.equal(padVolume(mix,false,1,'b','y'),.5)
  assert.equal(padVolume(mix,false,1,'c','y'),0)
  assert.equal(padVolume(mix,true,1,'b','y'),0)
  assert.equal(padVolume({...mix,muted:true},false,1,'b','y'),0)
})
test('sound PCM uses bounded signed little endian samples',()=>{
  const data=encodePCM(new Float32Array([-2,0,2]))
  assert.deepEqual([...data],[1,128,0,0,255,127])
  assert.equal(decodePCM(data)[2],32767/32768)
  for(const n of [0,1,480002])assert.throws(()=>decodePCM(new Uint8Array(n)))
})
test('soundpad IPC validates sender, scope, clip id and payload',async()=>{
  const handlers={},calls=[]
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'token',request:(...args)=>calls.push(args)})
  const pad=handlers['chat:pad'],join='a34f59df-4f69-4312-bcf1-cc4711d68dec',id='x'.repeat(22),event={senderFrame:1}
  await assert.rejects(pad({},'games',join,'list'))
  await assert.rejects(pad(event,'../games',join,'list'))
  await assert.rejects(pad(event,'games',join,'play','../test'))
  await assert.rejects(pad(event,'games',join,'upload',undefined,{name:'test',pcm:new Uint8Array(480002)}))
  await pad(event,'games',join,'play',id)
  assert.deepEqual(calls,[[`/api/v1/chat/soundpad/${id}/play?room=games&join=${join}`,undefined,'token']])
})
