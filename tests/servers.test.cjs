const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const vue = require('vue')
const { setupChat } = require('../electron/chat.cjs')
const sid = 's_'+'a'.repeat(22)
const peer = 'b'.repeat(22)

test('server IPC authenticates the frame, validates path components and separates invites from registration',async()=>{
  const handlers={}, calls=[],event={senderFrame:1}
  setupChat({ipcMain:{handle:(k,v)=>handlers[k]=v,on(){}},wc:{on(){}},trusted:f=>f===1,token:()=>'session',request:(...args)=>calls.push(args)})
  assert.throws(()=>handlers['servers:create']({},'a'),/unauthorized/)
  assert.throws(()=>handlers['servers:join'](event,'short'),/invalid_invite/)
  assert.throws(()=>handlers['servers:admin'](event,sid,'../member',true),/invalid_member/)
  assert.throws(()=>handlers['servers:invite'](event,'../auth'),/invalid_server/)
  assert.throws(()=>handlers['chat:emojis'](event,'home&server=abc'),/invalid_server/)
  await assert.rejects(handlers['chat:create'](event,'text','test','../bad'),/invalid_server/)
  handlers['servers:create'](event,'  Ночь ')
  handlers['servers:join'](event,'x'.repeat(32))
  handlers['servers:admin'](event,sid,peer,true)
  handlers['servers:invite'](event,sid)
  await handlers['chat:create'](event,'text','советы',sid,'Игры')
  handlers['chat:emojis'](event,sid)
  assert.deepEqual(calls.map(c=>c[0]),['servers','servers/join','servers/'+sid+'/members/'+peer,'servers/'+sid+'/invites','channels?server='+sid,'emojis?server='+sid+'&animated=1'].map(path=>'/api/v1/chat/'+path))
  assert.equal(calls[0][1].name,'Ночь')
  assert.deepEqual(calls[2].slice(1),[{admin:true},'session','PUT'])
  assert.equal(calls[4][1].category,'Игры')
})

test('server switch scopes channels and permissions, keeps DMs and restores last text channel',async()=>{
  const state={}, window={addEventListener(){},removeEventListener(){}}
  const storage=new Map()
  const make=(id,kind,server_id)=>({id,kind,server_id,latest:'0',unread:0})
  const list={servers:[{id:'home',role:'owner'},{id:sid,role:'member'}],
    channels:[make('general','text','home'),make('games','voice','home'),make('ch_t','text',sid),make('ch_other','text',sid),make('ch_v','voice',sid),make('dm_peer','dm')]}
  const noop=()=>()=>{}
  window.mediaSpike={chat:{channels:async()=>structuredClone(list),subscribe:noop,onOpen:noop}}
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/channels.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
    {exports:state,require,window,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setInterval:()=>1,clearInterval(){}})
  const account=vue.ref(null), visible=vue.ref(false)
  const chats=state.useChannels(account,visible,()=>{},()=>true)
  account.value={id:'me',role:'admin'}
  await vue.nextTick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(chats.currentServer.value.id,'home')
  chats.selectServer(sid)
  assert.equal(chats.canManage.value,false)
  assert.equal(chats.activeChat.value.id,'ch_t')
  assert.equal(chats.availableScreens.value[0].id,'ch_v')
  assert.equal(chats.allVoice.value.length,2)
  chats.openChannel('ch_other')
  chats.muteServer(sid)
  chats.selectServer('home')
  assert.equal(chats.currentServer.value.id,'home')
  assert.equal(chats.activeChat.value.id,'general')
  assert.equal(chats.directChannels.value[0].id,'dm_peer')
  chats.selectServer(sid)
  assert.equal(chats.activeChat.value.id,'ch_other')
  chats.openChannel('general')
  assert.equal(chats.serverID.value,'home')
  account.value=null
  await vue.nextTick()
  assert.equal(chats.servers.value.length,0)
  assert.equal(chats.mutedServers.value.length,0)
})
