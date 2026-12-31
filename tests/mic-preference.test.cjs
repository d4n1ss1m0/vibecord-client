const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

const app = readFileSync(require.resolve('../src/App.vue'), 'utf8')
const source = app.slice(app.indexOf('async function connectToRoom('), app.indexOf('async function switchRoom(')) +
  app.slice(app.indexOf('function rememberMicrophone('), app.indexOf('async function share('))
const code = ts.transpile(source, { target: ts.ScriptTarget.ES2022 })

function launch(storage, id = 'alice', denied = false) {
  const ctx = {
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    crypto:require('node:crypto'), voiceJoin:'', authUser: { value: { id } }, room: null, mic: {}, deaf: {}, restoreMic: false, error: {},
    activeRoom: {}, state: {}, joined: {}, relay: {}, selectedInput: {}, selectedOutput: {},
    RoomEvent: {}, cue() {}, startSpeakers() {},
    Room: class {
      localParticipant = { isMicrophoneEnabled: false }
      on() { return this }
      async connect() {}
      async startAudio() {}
      async disconnect() { throw Error('Unexpected disconnect') }
    },
    sync() { ctx.mic.value = ctx.room.localParticipant.isMicrophoneEnabled },
    async setMicrophone(enabled) {
      if (enabled && denied) throw Error('Permission denied')
      ctx.room.localParticipant.isMicrophoneEnabled = enabled
      ctx.sync()
    },
  }
  runInNewContext(code, ctx)
  ctx.join = () => ctx.connectToRoom('voice', {})
  return ctx
}

test('voice join restores both microphone choices across launches for this account only', async () => {
  const storage = new Map()
  const first = launch(storage)
  await first.join()
  assert.equal(first.mic.value, false)
  await first.toggleMicrophone()
  const other = launch(storage, 'bob')
  await other.join()
  assert.equal(other.mic.value, false)
  const second = launch(storage)
  assert.equal(second.room, null)
  await second.join()
  assert.equal(second.mic.value, true)
  await second.toggleMicrophone()
  const third = launch(storage)
  await third.join()
  assert.equal(third.mic.value, false)
})

test('leaving deafened keeps mic off, undeafening restores the previous choice', async () => {
  const storage = new Map()
  const first = launch(storage)
  await first.join()
  await first.toggleMicrophone()
  await first.toggleDeaf()
  const second = launch(storage)
  await second.join()
  assert.equal(second.mic.value, false)
  await first.toggleDeaf()
  const third = launch(storage)
  await third.join()
  assert.equal(third.mic.value, true)
})

test('failed automatic capture keeps the listener connected and reports the error', async () => {
  const ctx = launch(new Map([['vibecord.micEnabled.alice', 'true']]), 'alice', true)
  await ctx.join()
  assert.equal(ctx.joined.value, true)
  assert.equal(ctx.mic.value, false)
  assert.match(ctx.error.value, /микрофон/)
})

test('admin moves never start the saved microphone or undo deafen', async () => {
  for (const deaf of [false,true]) {
    const ctx = launch(new Map([['vibecord.micEnabled.alice','true']]))
    await ctx.connectToRoom('other',{},deaf)
    assert.equal(ctx.mic.value,false)
    assert.equal(ctx.deaf.value,deaf)
  }
})
