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
