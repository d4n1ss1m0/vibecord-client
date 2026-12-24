const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')
const { setupChat } = require('../electron/chat.cjs')
const api = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/chat.ts'),'utf8'),
  { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 }), { exports:api })
test('mention completion supports Cyrillic names, dotted logins and ignores email', () => {
  const members=[{nickname:'Борис',username:'bob.test'}]
  assert.equal(api.suggestions(members,api.completion('эй @Бо',6).query)[0].username,'bob.test')
  assert.equal(api.completion('x@example.org',13),undefined)
  assert.equal(api.parts('x@example.org, @bob.test!')[1],'@bob.test')
  assert.equal(api.completion('@bob',4).start,0)
})
test('overlapping pages and retries preserve exact 64-bit cursors', () => {
  const result=api.mergeMessages([{id:'9007199254740993'}],[{id:'9007199254740992'},{id:'9007199254740993'},{id:'10'}])
  assert.deepEqual(Array.from(result,m=>m.id),['10','9007199254740992','9007199254740993'])
})
test('chat IPC only permits trusted authenticated requests and validated cursors',async()=>{
  const handlers={}, calls=[]
  let session='test'
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>session,request:(...args)=>calls.push(args)})
  const history=handlers['chat:history']
  await assert.rejects(history({},'before',''),/unauthorized/)
  await assert.rejects(history({senderFrame:1},'after','1&before=2'),/invalid_cursor/)
  await history({senderFrame:1},'after','12')
  assert.deepEqual(calls,[['/api/v1/chat/messages?after=12',undefined,'test','GET']])
  session=''
  await assert.rejects(history({senderFrame:1},'before',''),/unauthorized/)
})
