const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')
const { setupChat } = require('../electron/chat.cjs')
const api = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/chat.ts'),'utf8'),
  { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 }), { exports:api })
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/chatFormat.ts'),'utf8'),
  { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 }), { exports:api, URL })
test('mention completion supports Cyrillic names, dotted logins and ignores email', () => {
  const members=[{nickname:'Борис',username:'bob.test'}]
  assert.equal(api.suggestions(members,api.completion('эй @Бо',6).query)[0].username,'bob.test')
  assert.equal(api.completion('x@example.org',13),undefined)
  assert.equal(api.formatChat('x@example.org, @bob.test!')[1].text,'@bob.test')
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
test('channel selection scopes sends, pagination and read receipts',async()=>{
  const handlers={}, calls=[], event={senderFrame:1}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'test',request:(...args)=>calls.push(args)})
  await handlers['chat:history'](event,'before','123','ch_abc')
  await handlers['chat:send'](event,'c5cd40ea-4697-4019-a1bf-da81aa09aba3','hello','ch_abc')
  await handlers['chat:read'](event,'ch_abc','123')
  assert.deepEqual(calls.map(c=>c[0]),['/api/v1/chat/messages?before=123&channel=ch_abc','/api/v1/chat/messages?channel=ch_abc','/api/v1/chat/channels/ch_abc/read'])
  await assert.rejects(handlers['chat:read'](event,'../general','123'),/invalid_channel/)
  await assert.rejects(handlers['chat:read'](event,'ch_abc','0'),/invalid_cursor/)
  await assert.rejects(handlers['chat:create'](event,'admin','name'),/invalid_channel/)
})
test('attachments use authenticated multipart and reject forged file paths',async t=>{
  const handlers={}, event={senderFrame:1}, id='c5cd40ea-4697-4019-a1bf-da81aa09aba3'
  const bytes=new TextEncoder().encode('GIF89a')
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){},isDestroyed:()=>false,mainFrame:1,send(){}},trusted:f=>f===1,api:'https://example.invalid',token:()=>'test'})
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const req=new Request(url,options)
    assert.equal(req.headers.get('authorization'),'Bearer test')
    assert.equal(req.redirect,'error')
    if(req.method==='GET')return new Response(bytes,{headers:{'content-length':String(bytes.length)}})
    assert.equal(req.url,'https://example.invalid/api/v1/chat/files?channel=ch_abc')
    const form=await req.formData()
    assert.deepEqual(JSON.parse(form.get('message')),{client_id:id,text:''})
    assert.equal(form.get('file').name,'файл.gif')
    assert.equal(await form.get('file').text(),'GIF89a')
    return Response.json({id:'42'})
  })
  await assert.rejects(handlers['chat:file'](event,'../secret',null),/invalid_file/)
  await assert.rejects(handlers['chat:upload']({},'general',id,'','file.gif',bytes),/unauthorized/)
  assert.deepEqual(await handlers['chat:upload'](event,'ch_abc',id,'','файл.gif',bytes),{id:'42'})
  assert.deepEqual(await handlers['chat:file'](event,'a'.repeat(32),null),bytes)
})
test('adjacent posts share one heading within five minutes on the same local day',()=>{
  const post=(time,id='a',channel='general')=>({created_at:'2026-12-'+time,author:{id},channel})
  const history=[post('24T10:32:00'),post('24T22:34:01'),post('24T22:34:40')]
  assert.deepEqual(history.map((m,i)=>api.continued(history[i-1],m)),[false,false,true])
  assert.equal(api.continued(history[1],post('24T22:39:01')),true)
  assert.equal(api.continued(history[1],post('24T22:39:02')),false)
  assert.equal(api.continued(history[1],post('24T22:34:02','b')),false)
  assert.equal(api.continued(history[1],post('24T22:34:02','a','other')),false)
  assert.equal(api.continued(post('24T23:59:59'),post('25T00:00:01')),false)
})
test('links preserve balanced parentheses, strip punctuation and show the actual destination',()=>{
  const spans=api.formatChat('(https://example.org/a_(b)), www.site.test! [кот](https://img.test/p.GIF?q=1)')
  const links=spans.filter(s=>s.href)
  assert.deepEqual(Array.from(links,s=>s.href),['https://example.org/a_(b)','https://www.site.test/','https://img.test/p.GIF?q=1'])
  assert.equal(links[2].text,'кот (img.test)')
  assert.equal(links[2].preview,true)
  assert.equal(api.formatChat('http://example.org/x.png')[0].preview,false)
  assert.equal(api.formatChat('https://user:pass@bad.test/ javascript:alert(1) file:///tmp/a').some(s=>s.href),false)
})
test('markdown keeps code, HTML and mentions separate',()=>{
  const spans=api.formatChat('**@alice** *да* ~~нет~~ __тест__ `https://test.com`\n```js\n<b>test</b>\n```')
  assert.deepEqual(Array.from(spans.filter(s=>s.style),s=>s.style),['bold','italic','strike','underline'])
  assert.equal(spans[0].kind,'mention')
  assert.equal(spans.find(s=>s.kind==='code').text,'https://test.com')
  assert.equal(spans.at(-1).kind,'pre')
  assert.equal(spans.at(-1).text,'<b>test</b>\n')
  assert.equal(spans.some(s=>s.href),false)
})
test('external links require a trusted frame and only allow web protocols', async()=>{
  const handlers={}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'test'})
  const open=handlers['chat:open-link']
  await assert.rejects(open({},'https://example.org'),/unauthorized/)
  for(const url of ['file:///tmp/file','javascript:alert(1)','steam://test','https://test@example.org','https://example.org\n']) {
    await assert.rejects(open({senderFrame:1},url),/invalid_link/)
  }
})
