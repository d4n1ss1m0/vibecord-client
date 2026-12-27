const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const { micShortcut, validShortcut } = require('../electron/mic-shortcut.cjs')
const api = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/mic-shortcut.ts'), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }), { exports: api, require })

test('physical key combinations work across layouts and reject unsafe keys', () => {
  const event = { ctrlKey:true, shiftKey:true, code:'KeyM', key:'Ь', getModifierState: () => false }
  assert.equal(api.accelerator(event), api.defaultKey)
  assert.ok(validShortcut(api.defaultKey))
  assert.equal(api.accelerator({...event, ctrlKey:false}), '')
  assert.equal(api.accelerator({...event, code:'KeyR'}), '')
  assert.equal(api.accelerator({...event, code:'F11', altKey:true, ctrlKey:false}), 'Alt+Shift+F11')
  assert.equal(api.accelerator({...event, getModifierState: () => true}), '')
  for (const key of ['M','Alt+F4','Control+W','Control+Shift+','Control+F13',null]) assert.equal(validShortcut(key), false)
})

test('global registration suppresses repeated callbacks and releases old bindings', () => {
  const keys = new Map(), events = []
  const registry = {
    register(key, fn) { if (key === 'Control+P') return false; keys.set(key,fn); return true },
    unregister(key) { keys.delete(key) }
  }
  const shortcut = micShortcut(registry, key => events.push(key))
  assert.ok(shortcut.bind(api.defaultKey))
  const old = keys.get(api.defaultKey)
  old(); old()
  assert.deepEqual(events,[api.defaultKey])
  assert.equal(shortcut.bind('Control+P'),false)
  old()
  assert.equal(events.length,1)
  assert.ok(shortcut.bind('Alt+M'))
  shortcut.clear()
  assert.equal(keys.size,0)
})

test('focused shortcut ignores key repeat, recording and disconnected state', () => {
  const handlers = {}, vue = require('vue')
  const local = {}
  const code = readFileSync(require.resolve('../src/mic-shortcut.ts'), 'utf8')
  runInNewContext(ts.transpile(code, {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}), {
    exports: local, require: () => ({...vue, onBeforeUnmount() {}}),
    localStorage: {getItem() {return null}, setItem() {}},
    window: { addEventListener(name, fn) {handlers[name] = fn},
      mediaSpike: {bindVoiceShortcut: async () => false, onVoiceShortcut() {}} }
  })
  let calls = 0
  const joined = vue.ref(true)
  const shortcut = local.useVoiceShortcuts(joined, () => calls++,()=>{}).mic
  const press = (repeat = false) => handlers.keydown({code:'KeyM', ctrlKey:true, shiftKey:true, repeat,
    preventDefault() {}, stopPropagation() {}, getModifierState: () => false})
  press(); press(true); press(true)
  assert.equal(calls,1)
  shortcut.recording.value = true
  press()
  assert.equal(shortcut.recording.value,false)
  joined.value = false
  press()
  assert.equal(calls,1)
})

test('Alt+2 works even with a silent global registration and handles both delivery orders', async () => {
  const handlers = {}, vue = require('vue'), local = {}, saved = new Map()
  let globalPress, calls = 0, time = 0
  const code = readFileSync(require.resolve('../src/mic-shortcut.ts'), 'utf8')
  runInNewContext(ts.transpile(code, {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}), {
    exports: local, require: () => ({...vue, onBeforeUnmount() {}}),
    Date: {now: () => time},
    localStorage: {getItem: k => saved.get(k), setItem: (k,v) => saved.set(k,v)},
    window: { addEventListener(name, fn) {handlers[name] = fn},
      mediaSpike: {bindVoiceShortcut: async key => key === 'Alt+2', onVoiceShortcut(fn) {globalPress = fn}} }
  })
  const shortcut = local.useVoiceShortcuts(vue.ref(true), () => calls++,()=>{}).mic
  const press = (code = 'Digit2') => handlers.keydown({code, altKey:true, repeat:false,
    preventDefault() {}, stopPropagation() {}, getModifierState: () => false})
  shortcut.background.value = true
  shortcut.recording.value = true
  press()
  await vue.nextTick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(saved.get('vibecord.micKey'), 'Alt+2')
  assert.equal(shortcut.registered.value,true)
  assert.equal(calls,0)
  press()
  assert.equal(calls,1)
  time += 500
  press('Numpad2')
  globalPress('Alt+2')
  assert.equal(calls,2)
  time += 500
  globalPress('Alt+2')
  press()
  assert.equal(calls,3)
  press('Digit3')
  assert.equal(calls,3)
})

test('single keys work outside editors and only non-printable single keys register globally',async()=>{
  const vue=require('vue'), local={}, handlers={}, registrations=[]
  let calls=0
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/mic-shortcut.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{
    exports:local,require:()=>({...vue,onBeforeUnmount(){}}),
    localStorage:{getItem(){return null},setItem(){}},
    window:{addEventListener(k,v){handlers[k]=v},mediaSpike:{
      bindVoiceShortcut:async (key,action)=>{if(action==="mic")registrations.push(key);return validShortcut(key)},
      onVoiceShortcut(fn){handlers.system=fn}
    }}
  })
  const joined=vue.ref(true), s=local.useVoiceShortcuts(joined,()=>calls++,()=>{}).mic
  function press(code,editor=false,repeat=false){
    let stopped=false
    handlers.keydown({code,repeat,getModifierState:()=>false,preventDefault(){stopped=true},stopPropagation(){},
      target:{closest:q=>editor&&q.includes('textarea')}})
    return stopped
  }
  s.background.value=true
  s.recording.value=true
  press('KeyM')
  await vue.nextTick()
  assert.equal(s.key.value,'M')
  assert.equal(registrations.at(-1),'')
  assert.equal(press('KeyM',true),false)
  handlers.system('M')
  assert.equal(calls,0)
  press('KeyM')
  press('KeyM',false,true)
  assert.equal(calls,1)
  for(const key of ['F1','F8','F12','Insert']){
    assert.ok(validShortcut(key))
    s.recording.value=true
    press(key)
    await vue.nextTick()
    assert.equal(registrations.at(-1),key)
    handlers.system(key)
    press(key,true)
  }
  assert.equal(calls,5)
  joined.value=false
  await vue.nextTick()
  assert.equal(registrations.at(-1),'')
  handlers.system('Insert')
  assert.equal(calls,5)
})

test('headphones and mic are independent in the window, PiP, recorder and background',async()=>{
  const vue=require('vue'), local={}, handlers={}, active=new Map(), calls=[]
  const saved=new Map([['vibecord.micKey','Alt+2'],['vibecord.backgroundKey','true']])
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/mic-shortcut.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{
    exports:local,require:()=>({...vue,onBeforeUnmount(){}}),
    localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
    window:{addEventListener(k,v){handlers[k]=v},mediaSpike:{
      bindVoiceShortcut:async(key,action)=>{active.set(action,key);return validShortcut(key)},
      onVoiceShortcut(fn){handlers.system=fn}
    }}
  })
  const joined=vue.ref(true)
  const shortcuts=local.useVoiceShortcuts(joined,()=>calls.push('mic'),()=>calls.push('deaf'))
  const {headphones}=shortcuts
  const key=(code,mods={})=>({code,...mods,getModifierState:()=>false,preventDefault(){},stopPropagation(){}})
  assert.equal(headphones.key.value,'Control+Shift+D')
  handlers.keydown(key('KeyD',{ctrlKey:true,shiftKey:true}))
  handlers.keydown(key('KeyD',{ctrlKey:true,shiftKey:true,repeat:true}))
  assert.deepEqual(calls,['deaf'])
  headphones.recording.value=true
  await vue.nextTick()
  assert.equal(active.get('mic'),'')
  handlers.keydown(key('Digit2',{altKey:true}))
  assert.match(headphones.hint.value,/микрофон/)
  assert.equal(headphones.recording.value,true)
  handlers.system('Alt+2')
  handlers.keydown(key('F8'))
  headphones.background.value=true
  await vue.nextTick()
  assert.equal(active.get('mic'),'Alt+2')
  assert.equal(active.get('headphones'),'F8')
  assert.equal(saved.get('vibecord.headphonesKey'),'F8')
  assert.equal(saved.get('vibecord.headphonesBackgroundKey'),'true')
  handlers.system('Alt+2')
  shortcuts.keydown(key('F8'))
  handlers.system('F8')
  assert.deepEqual(calls,['deaf','mic','deaf'])
  joined.value=false
  await vue.nextTick()
  assert.equal(active.get('mic'),'')
  assert.equal(active.get('headphones'),'')
  handlers.system('F8')
  assert.equal(calls.length,3)
})
