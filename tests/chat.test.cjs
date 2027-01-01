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
    assert.deepEqual(form.getAll('file').map(f=>f.name),['файл.gif','two.png'])
    assert.equal(await form.get('file').text(),'GIF89a')
    return Response.json({id:'42'})
  })
  await assert.rejects(handlers['chat:file'](event,'../secret',null),/invalid_file/)
  await assert.rejects(handlers['chat:upload']({},'general',id,'',[{name:'file.gif',bytes}]),/unauthorized/)
  assert.deepEqual(await handlers['chat:upload'](event,'ch_abc',id,'',[{name:'файл.gif',bytes},{name:'two.png',bytes}]),{id:'42'})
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
test('server emoji preserve markdown code, unknown names and explicit links',()=>{
  const parts=api.formatChat('**:cat_1:** :ghost: `:cat_1:` https://example.org/:cat_1:',{cat_1:'data'})
  assert.equal(parts.filter(p=>p.kind==='emoji').length,1)
  assert.equal(parts[0].text,':cat_1:')
  assert.equal(parts.at(-1).kind,'text')
  assert.ok(parts.some(p=>p.kind==='code'&&p.text===':cat_1:'))
  assert.ok(parts.some(p=>p.kind==='text'&&p.text===':ghost:'))
  const post={author:{id:'a'},created_at:'2026-12-24T11:00:00'}
  assert.equal(api.continued(post,{...post,reply:{id:'1'}}),false)
})
test('chat IPC sends scoped replies and explicit reactions and rejects malformed IDs',async()=>{
  const handlers={}, calls=[], event={senderFrame:1}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'test',request:(...args)=>calls.push(args)})
  await handlers['chat:send'](event,'c5cd40ea-4697-4019-a1bf-da81aa09aba3','hello','ch_abc','9007199254740993')
  assert.equal(calls[0][1].reply_to,'9007199254740993')
  await handlers['chat:react'](event,'ch_abc','42','🔥',false)
  assert.deepEqual(calls[1],['/api/v1/chat/messages/42/reaction?channel=ch_abc',{emoji:'🔥',active:false},'test','PUT'])
  assert.throws(()=>handlers['chat:react'](event,'general','../42','🔥',true),/invalid_cursor/)
  assert.throws(()=>handlers['chat:add-emoji']({},'cat','abc'),/unauthorized/)
})

test('DM IPC validates peer and frame, and retains private channel on send', async()=>{
  const handlers={}, calls=[], event={senderFrame:1}, peer='c5cd40ea-4697-4019-a1bf-da81aa09aba3'
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'test',request:(...args)=>calls.push(args)})
  await assert.rejects(handlers['chat:direct']({},peer),/unauthorized/)
  await assert.rejects(handlers['chat:direct'](event,'../general'),/invalid_peer/)
  await handlers['chat:direct'](event,peer)
  await handlers['chat:channels'](event)
  await handlers['chat:send'](event,peer,'private','dm_abc')
  assert.deepEqual(calls[0],['/api/v1/chat/direct',{peer_id:peer},'test'])
  assert.equal(calls[1][0],'/api/v1/chat/channels?direct=1&servers=1')
  assert.equal(calls[2][0],'/api/v1/chat/messages?channel=dm_abc')
  const registered='_123456789-abcdefghijQ'
  await handlers['chat:direct'](event,registered)
  assert.deepEqual(calls[3],['/api/v1/chat/direct',{peer_id:registered},'test'])
})

test('direct chats retain unread counts during DND and are isolated across logins', async()=>{
  const vue=require('vue')
  const state={}, window={addEventListener(){},removeEventListener(){}}
  let quiet=true, notices=0, sync, latest='0'
  const peer='peer', id='dm_test'
  window.mediaSpike={chat:{
    direct:async()=>({id}),subscribe:fn=>{sync=fn;return ()=>{}},onOpen:()=>()=>{},
    channels:async()=>({channels:[{id:'general',kind:'text',latest:'0'},{id,kind:'dm',peer_id:peer,latest,unread:Number(latest)}]}),
    notify:async()=>{notices++}
  }}
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/channels.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
    {exports:state,require,window,document:{hasFocus:()=>false},localStorage:{getItem:()=>null},setInterval:()=>1,clearInterval(){}})
  const account=vue.ref(null), visible=vue.ref(false)
  const chats=state.useChannels(account,visible,()=>notices++,()=>quiet)
  account.value={id:'me'}
  await vue.nextTick()
  await sync()
  await chats.openDirect(peer)
  assert.equal(chats.activeChat.value.id,id)
  assert.equal(chats.textChannels.value.length,1)
  latest='1'
  await sync()
  assert.equal(notices,0)
  assert.equal(chats.directChannels.value[0].unread,1)
  quiet=false
  latest='2'
  await sync()
  assert.equal(notices,2)
  chats.drafts.value.set(id,{text:'private'})
  const old=chats.drafts.value
  account.value=null
  await vue.nextTick()
  old.set('general',{text:'late unmount'})
  assert.equal(chats.drafts.value.size,0)
  assert.equal(chats.directChannels.value.length,0)
})
test('large emoji accept combinations of server and Unicode emoji only',()=>{
  const large=text=>api.emojiOnly(api.formatChat(text,{wave:'png'}))
  for (const text of ['😀🔥','👨‍👩‍👧‍👦 👍🏿 🇧🇷','1️⃣ ❤️\n:wave:',':wave::wave:']) assert.ok(large(text),text)
  for (const text of ['','  ','#','2','привет 👋','`😀`',':unknown:', '😎!']) assert.equal(large(text),false,text)
})
test('profile mentions match exact member logins and exclude punctuation, links and code',()=>{
  const members=new Map([['bob.test','1'],['bob','2']])
  const parts=api.formatChat('@Bob.Test. **@Bob** @unknown x@bob https://example.org/@bob `@bob`',{},members)
  assert.deepEqual(Array.from(parts.filter(p=>p.username),p=>[p.text,p.username]),[['@Bob.Test','bob.test'],['@Bob','bob']])
  assert.equal(parts[1].text,'.')
})

test('a registered peer rejected by 0.11.0 opens a new private channel after upgrade',async()=>{
  const vue=require('vue')
  const peer='_123456789-abcdefghijQ', id='dm_AAAAAAAAAAAAAAAAAAAAAA'
  const handlers={}, event={senderFrame:1}, state={}
  let upgraded=false, opened=false
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'session',
    request:async(path,body)=>{
      if(path==='/api/v1/chat/direct'){
        assert.equal(body.peer_id,peer)
        if(!upgraded)throw Error('HTTP 400 invalid_peer')
        opened=true
        return {id}
      }
      assert.equal(path,'/api/v1/chat/channels?direct=1&servers=1')
      return {channels:opened?[{id,kind:'dm',peer_id:peer,latest:'0',unread:0}]:[]}
    }})
  const chat={direct:target=>handlers['chat:direct'](event,target),channels:()=>handlers['chat:channels'](event),
    subscribe:()=>()=>{},onOpen:()=>()=>{}}
  const window={mediaSpike:{chat},addEventListener(){},removeEventListener(){}}
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/channels.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
    {exports:state,require,window,localStorage:{getItem:()=>null},setInterval:()=>1,clearInterval(){}})
  const account=vue.ref(null), visible=vue.ref(false)
  const chats=state.useChannels(account,visible,()=>{},()=>true)
  account.value={id:'me'}
  await vue.nextTick()
  await chats.openDirect(peer)
  assert.match(chats.directError.value,/0\.11\.1/)
  assert.equal(visible.value,false)
  upgraded=true
  await chats.openDirect(peer)
  assert.equal(chats.directError.value,'')
  assert.equal(chats.activeChat.value.id,id)
  assert.equal(visible.value,true)
})

test('message changes and typing are authenticated, channel-scoped and strictly validated',async()=>{
  const handlers={}, calls=[], event={senderFrame:1}, channel='dm_private'
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'session',request:(...args)=>calls.push(args)})
  for (const action of ['chat:edit','chat:delete','chat:messages-list','chat:typing']) {
    assert.throws(()=>handlers[action]({},channel),/unauthorized/)
    assert.throws(()=>handlers[action](event,'general?other'),/invalid_channel/)
  }
  assert.throws(()=>handlers['chat:edit'](event,channel,'1','  '),/invalid_request/)
  assert.throws(()=>handlers['chat:delete'](event,channel,'1/other'),/invalid_cursor/)
  assert.throws(()=>handlers['chat:messages-list'](event,channel,Array(301).fill('1')),/invalid_request/)
  assert.throws(()=>handlers['chat:typing'](event,channel,'draft'),/invalid_request/)
  handlers['chat:edit'](event,channel,'1','edited')
  handlers['chat:delete'](event,channel,'1')
  handlers['chat:messages-list'](event,channel,['1','2'])
  handlers['chat:typing'](event,channel,true)
  assert.deepEqual(calls,[
    ['/api/v1/chat/messages/1?channel=dm_private',{text:'edited'},'session','PATCH'],
    ['/api/v1/chat/messages/1?channel=dm_private',undefined,'session','DELETE'],
    ['/api/v1/chat/messages/list?channel=dm_private',{ids:['1','2']},'session'],
    ['/api/v1/chat/typing?channel=dm_private',{active:true},'session','PUT']
  ])
})

test('typing indicators isolate channels, throttle input and expire even when stop is lost', async()=>{
  const vue=require('vue'),state={}, calls=[],timers=new Map()
  let receive,finish,now=10000,serial=0
  const chat={onTyping:cb=>{receive=cb;return ()=>{receive=null}},typing:async(...a)=>calls.push(a)}
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/typing.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
    {exports:state,require:()=>({...vue,onMounted:fn=>fn(),onBeforeUnmount:fn=>finish=fn}),
      window:{mediaSpike:{chat}},Date:{now:()=>now},setTimeout:(fn,ms)=>{timers.set(++serial,{fn,ms});return serial},clearTimeout:id=>timers.delete(id)})
  const props=vue.reactive({visible:true,channel:{id:'dm_a',message_version:0},user:{id:'me'},members:[{id:'p',nickname:'Боб'},{id:'me',nickname:'Я'}]})
  const typing=state.useTyping(props)
  typing.input('one')
  typing.input('two')
  now+=2600
  typing.input('three')
  assert.deepEqual(calls,[['dm_a',true],['dm_a',true]])
  receive({channel:'general',user_id:'p',active:true})
  receive({channel:'dm_a',user_id:'me',active:true})
  assert.equal(typing.label.value,'')
  receive({channel:'dm_a',user_id:'p',active:true})
  assert.equal(typing.label.value,'Боб печатает…')
  Array.from(timers.values()).find(t=>t.ms===6000).fn()
  assert.equal(typing.label.value,'')
  props.visible=false
  await vue.nextTick()
  assert.deepEqual(calls.at(-1),['dm_a',false])
  finish()
  assert.equal(receive,null)
})

test('gallery separates GIF, pictures and other attachments by detected type', () => {
  const message = {id:'8',author:{nickname:'Пётр'},text:''}
  for (const [type,kind] of [['image/png','pictures'],['image/webp','pictures'],['image/gif','gif'],['video/mp4','files'],['application/pdf','files']]) {
    const file = {type,name:'test.gif'}
    const entries = api.galleryEntries({...message,file})
    assert.equal(entries.length,1)
    assert.equal(entries[0].kind,kind)
    assert.equal(entries[0].file,file)
  }
})

test('gallery keeps captions with links, deduplicates targets and skips code and deleted messages', () => {
  const message = {id:'9',author:{username:'bob'},file:{type:'image/jpeg'},
    text:'[Сайт](https://example.org/a) https://example.org/a `https://hidden.org` https://example.org/b.gif'}
  const entries = api.galleryEntries(message)
  assert.deepEqual(Array.from(entries,e=>e.kind),['pictures','links','links'])
  assert.deepEqual(Array.from(entries.slice(1),e=>e.href),['https://example.org/a','https://example.org/b.gif'])
  assert.equal(api.galleryEntries({...message,deleted:true}).length,0)
})

test('gallery combines local calendar date with case-insensitive author, filename and caption terms', () => {
  const created_at = new Date(2026, 3, 5, 0, 1).toISOString()
  const [file, link] = api.galleryEntries({id:'1',author:{username:'test',nickname:'Борис'},created_at,
    text:'Отчёт за год [Документ](https://example.org/doc)',file:{name:'notes.pdf',type:'application/pdf'}})
  assert.ok(api.galleryFilter('  @Test ОТЧЁТ   notes БОРИС ', '2026-04-05')(file))
  assert.ok(!api.galleryFilter('notes', '2026-04-04')(file))
  assert.ok(api.galleryFilter('', '2026-04-05')(link))
  assert.ok(api.galleryFilter('документ EXAMPLE.org', '')(link))
  assert.ok(!api.galleryFilter('notes', '')(link))
  assert.ok(!api.galleryFilter('notes missing', '')(file))
})

test('gallery URL searches distinguish multiple links in one message', () => {
  const entries = api.galleryEntries({id:'2',author:{username:'alice'},created_at:new Date().toISOString(),
    text:'https://example.org/one https://example.org/two'})
  assert.equal(entries.filter(api.galleryFilter('/one','')).length,1)
})

test('desktop notifications show sender, conversation and a bounded plain preview',()=>{
  const {notificationContent}=require('../electron/chat.cjs')
  assert.deepEqual(notificationContent(true,{author:'Миша',room:'общий',text:'@я\nпривет!'}),
    {title:'Миша · #общий',body:'Вас упомянули · @я привет!'})
  const dm=notificationContent(false,{author:'Лена',room:'',text:'😀'.repeat(200)})
  assert.equal(dm.title,'Лена · Личное сообщение')
  assert.equal(dm.body,'😀'.repeat(179)+'…')
  assert.deepEqual(notificationContent(false),{title:'VibeCord',body:'Новое сообщение в чате'})
})

test('notification previews fetch the exact incoming attachment and honor privacy and logout',async()=>{
  const vue=require('vue'),state={}, notices=[],calls=[]
  let latest='0',sync,resolveMessage
  const chat={
    subscribe(fn){sync=fn;return ()=>{}},onOpen:()=>()=>{},
    channels:async()=>({channels:[{id:'general',name:'общий',kind:'text',latest,unread:Number(latest),mentions:latest==="2"?1:0}]}),
    messages:async(channel,ids)=>{
      calls.push([channel,...ids])
      if(latest==='3')return new Promise(resolve=>{resolveMessage=resolve})
      return {messages:[{channel,id:latest,author:{id:'friend',nickname:'Саша'},text:'📎',file:{type:'image/png',name:'кот.png'},mentions:[]}]}
    },
    notify:async(...args)=>notices.push(args)
  }
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/channels.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
    {exports:state,require,window:{mediaSpike:{chat},addEventListener(){},removeEventListener(){}},
      document:{hasFocus:()=>false},localStorage:{getItem:()=>null,setItem(){}},setInterval:()=>1,clearInterval(){}})
  const account=vue.ref(null)
  const chats=state.useChannels(account,vue.ref(false),()=>{},()=>false)
  account.value={id:'me'}
  await vue.nextTick()
  await sync()
  latest='1'
  await sync()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(notices[0][2].author,'Саша')
  assert.equal(notices[0][2].text,'Изображение · кот.png')
  chats.notificationPreview.value=false
  latest='2'
  await sync()
  assert.deepEqual(calls,[['general','1']])
  assert.equal(notices[1][1],true)
  assert.equal(notices[1][2],undefined)
  chats.notificationPreview.value=true
  latest='3'
  await sync()
  account.value=null
  await vue.nextTick()
  resolveMessage({messages:[]})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(notices.length,2)
})

test('gallery splits one album into independently addressable media',()=>{
  const entries=api.galleryEntries({id:'55',text:'weekend',author:{nickname:'A'},
    file:{id:'a',type:'image/png',name:'a.png'},extra_files:[{id:'b',type:'image/gif',name:'b.gif'}]})
  assert.deepEqual(Array.from(entries,e=>e.kind),['pictures','gif'])
  assert.notEqual(entries[0].key,entries[1].key)
})

test('everyone is a server-only completion and never opens a profile',()=>{
  const members=[{id:'a',username:'alice',nickname:'Алиса'}]
  assert.equal(api.suggestions(members,'eve',true)[0].username,'everyone')
  assert.equal(api.suggestions(members,'все',true)[0].username,'everyone')
  assert.equal(api.suggestions(members,'eve',false).length,0)
  assert.equal(api.suggestions(members,'',true)[0].username,'alice')
  const spans=api.formatChat('**@Everyone**! @everyone. me@everyone @everyone.ru `@everyone` https://example.com/@everyone',{},new Map([['everyone','user']]),true)
  const tags=spans.filter(s=>s.kind==='everyone')
  assert.equal(tags.length,2)
  assert.equal(tags[1].text,'@everyone')
  assert.ok(tags.every(s=>!s.username))
  assert.equal(api.formatChat('@everyone',{},new Map(),false).some(s=>s.kind==='everyone'),false)
})

test('forward sends only references and rechecks the session after opening a DM',async()=>{
  const handlers={},calls=[],event={senderFrame:1}
  const id='c5cd40ea-4697-4019-a1bf-da81aa09aba3', peer='4504b3ad-ab30-49ae-95ff-b21bb4944e00'
  let session='original',switchUser=false
  const dm='dm_'+'x'.repeat(22)
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>session,
    request:async(...args)=>{calls.push(args);if(switchUser)session='new';return {id:dm}}})
  const forward=handlers['chat:forward']
  await assert.rejects(forward({},'general','99',{peer},id),/unauthorized/)
  await assert.rejects(forward(event,'general','99',{channel:'x&y'},id),/invalid_channel/)
  await forward(event,'general','99',{peer,text:'forged'},id)
  assert.deepEqual(calls,[
    ['/api/v1/chat/direct',{peer_id:peer},'original'],
    ['/api/v1/chat/forward?channel='+dm,{source_id:'99',source_channel:'general',client_id:id},'original']
  ])
  switchUser=true
  await assert.rejects(forward(event,'general','99',{peer},id),/invalid_channel/)
  assert.equal(calls.length,3)
})
