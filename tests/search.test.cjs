const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')
const {setupChat} = require('../electron/chat.cjs')
const api = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/search.ts'),'utf8'),
  {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{exports:api})
const channel={id:'general',name:'общий',kind:'text',server_id:'s_private'}
const channels=[channel,{id:'ch_b',name:'общий чат',kind:'text'}]
const filters={channel:'',author:'',kind:'',from:'',through:''}
const parse=(text,current=channel)=>api.searchRequest(text,current,channels,filters)

test('search resolves quoted channels and inclusive local dates alongside text',()=>{
  const result=parse('в:"Общий чат" новый от:@bob текст с:25.12.2026 до:26.12.2026 есть:картинка')
  assert.equal(result.channel,'ch_b')
  assert.equal(result.server,undefined)
  assert.equal(result.author,'@bob')
  assert.equal(result.kind,'pictures')
  assert.equal(result.query.trim().split(/\s+/).join(' '),'новый текст')
  assert.equal(result.from,new Date(2026,11,25).toISOString())
  assert.equal(result.until,new Date(2026,11,27).toISOString())
})
test('server search never expands the scope of a DM',()=>{
  assert.equal(parse('hello').server,'s_private')
  const dm={id:'dm_a',kind:'dm'}
  assert.equal(parse('hello',dm).channel,'dm_a')
  assert.equal(parse('hello',dm).server,undefined)
  assert.throws(()=>parse('в:общий hello',dm))
  for (const text of ['','в:unknown test','есть:foo','с:31.02.2026','с:26.12.2026 до:25.12.2026']) assert.throws(()=>parse(text))
})
test('IPC search keeps the query out of URLs and rejects malformed scopes',()=>{
  const handlers={}, calls=[],event={senderFrame:1}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'token',request:(...args)=>calls.push(args)})
  const search=handlers['chat:search']
  const input={channel:'general',query:'test',before:'82'}
  search(event,input)
  assert.deepEqual(calls,[['/api/v1/chat/search',input,'token']])
  assert.throws(()=>search({},input))
  for(const patch of [{channel:'../x'},{before:'0'},{server:'home'},{kind:'other'},{token:'x'},{query:'a'.repeat(201)}])assert.throws(()=>search(event,{...input,...patch}))
})
