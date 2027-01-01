const test=require('node:test')
const assert=require('node:assert/strict')
const {setupChat}=require('../electron/chat.cjs')
const {inviteDestination}=require('../src/chat.ts')

test('a voice invite only resolves an accessible voice room on its own server',()=>{
  const invite={room_id:'games',server_id:'home'}
  const games={id:'games',kind:'voice',name:'Игры'}
  assert.equal(inviteDestination(invite,[games]),games)
  for(const list of [[],[{...games,kind:'text'}],[{...games,server_id:'private'}],[{...games,id:'other'}]]){
    assert.equal(inviteDestination(invite,list),undefined)
  }
})

test('voice invitations use the selected peer DM and current session only', async()=>{
  const handlers={},calls=[],event={senderFrame:1}, peer='a'.repeat(22),dm='dm_'+'b'.repeat(22)
  const join='5ef194dc-aa0b-4625-820b-9a9f91fcd61c',id='c457079b-8570-4396-a22f-b3ab5c03a87a'
  let target=dm,session='test'
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>session,
    request:async(...args)=>{calls.push(args);return {id:target}}})
  const send=handlers['chat:voice-invite']
  await assert.rejects(send({},peer,'games',join,id),/unauthorized/)
  await assert.rejects(send(event,peer,'../games',join,id),/invalid_channel/)
  await assert.rejects(send(event,peer,'games','bad',id),/invalid_invite/)
  await send(event,peer,'games',join,id)
  assert.deepEqual(calls,[
    ['/api/v1/chat/direct',{peer_id:peer},session],
    ['/api/v1/chat/voice-invites?channel='+dm,{client_id:id,room:'games',join},session]
  ])
  target='general'
  await assert.rejects(send(event,peer,'games',join,id),/invalid_conversation/)
  target=dm
  const pending=send(event,peer,'games',join,id)
  session='another'
  await assert.rejects(pending,/invalid_conversation/)
  assert.equal(calls.length,4)
})
