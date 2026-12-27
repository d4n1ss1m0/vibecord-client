const test=require('node:test')
const assert=require('node:assert/strict')
const {setupDeveloper}=require('../electron/developer.cjs')
const user='80beb541-7b77-4372-9dcf-97eed2a984aa'
const event={senderFrame:1}
function fixture(token='fixture'){
  const handlers={},calls=[]
  setupDeveloper({ipcMain:{handle:(k,v)=>handlers[k]=v},trusted:f=>f===1,token:()=>token,request:(...args)=>calls.push(args)})
  return {calls,overview:handlers['developer:overview'],action:handlers['developer:action']}
}
test('developer bridge requires a trusted app frame and active session',()=>{
  const {overview,action,calls}=fixture()
  assert.throws(()=>overview({}),/unauthorized/)
  assert.throws(()=>action({},{action:'unlock',user}),/unauthorized/)
  assert.throws(()=>fixture('').overview(event),/unauthorized/)
  overview(event)
  assert.deepEqual(calls,[['/api/v1/chat/developer',undefined,'fixture','GET']])
})
test('developer commands reject invalid targets and only send relevant fields',()=>{
  const {action,calls}=fixture()
  for(const input of [{action:'grant',user},{action:'revoke',user,session:'bad'},{action:'unlock',user:'../x'},{action:'suspend',user},{action:'password',user,password:'short',confirm:'abc'},{action:'announce',version:0,body:'a'.repeat(501)}])assert.throws(()=>action(event,input),/invalid_request/)
  action(event,{action:'unlock',user,confirm:'discard',role:'admin'})
  action(event,{action:'announce',version:3,body:'hello'})
  assert.deepEqual(calls.map(c=>c[1]),[{action:'unlock',user},{action:'announce',version:3,body:'hello'}])
})
