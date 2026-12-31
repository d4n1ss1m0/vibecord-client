const test = require('node:test')
const assert = require('node:assert/strict')
const { createHeartbeatSender } = require('../electron/presence.cjs')
const body = {room:'games', sharing:true, microphone_muted:true, deafened:false, idle:false,
  watching:['_123456789-abcdefghijQ','80beb541-7b77-4372-9dcf-97eed2a984aa']}

test('rejected viewer IDs do not interrupt presence and full reporting resumes after upgrade',async()=>{
  let now=0
  const calls=[]
  const send=createHeartbeatSender(async(path,data,token)=>{
    assert.equal(path,'/api/v1/presence/heartbeat')
    assert.equal(token,'session')
    calls.push(data)
    if(data.watching.length && now<60000)throw Error('HTTP 400 invalid_request')
  },()=>now)
  for(now=0;now<=60000;now+=15000)await send(body,'session')
  const voice={...body,watching:[]}
  assert.deepEqual(calls,[body,voice,voice,voice,voice,body])
  assert.equal(body.watching.length,2)
})
test('heartbeat never masks auth, transport, or persistent validation errors',async()=>{
  for(const [msg,count] of [['HTTP 401 unauthorized',1],['offline',1],['HTTP 400 invalid_request',2]]){
    let calls=0
    const send=createHeartbeatSender(async()=>{calls++;throw Error(msg)})
    await assert.rejects(send(body,'session'),{message:msg})
    assert.equal(calls,count)
  }
})

test('voice join identifier travels outside the backwards-compatible heartbeat body',async()=>{
  const join='5ef194dc-aa0b-4625-820b-9a9f91fcd61c'
  await createHeartbeatSender(async (path,data)=>{
    assert.equal(path,'/api/v1/presence/heartbeat?join='+join)
    assert.deepEqual(data,body)
  })({...body,join},'session')
})

test('move requires this specific join and two voice channels on the same server',()=>{
  const {moveDestination}=require('../src/voice-move.ts')
  const move={join:'j',from:'games',to:'target'}
  const source={id:'games',kind:'voice'}
  const target={id:'target',kind:'voice',server_id:'home'}
  assert.equal(moveDestination(move,'j','games',[source,target]),target)
  assert.equal(moveDestination(move,'other','games',[source,target]),undefined)
  assert.equal(moveDestination(move,'j','elsewhere',[source,target]),undefined)
  for(const other of [{...target,kind:'text'},{...target,server_id:'other'},{...target,id:'missing'}]){
    assert.equal(moveDestination(move,'j','games',[source,other]),undefined)
  }
})
