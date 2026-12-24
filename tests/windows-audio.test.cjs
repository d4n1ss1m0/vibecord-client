const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')

test('Windows helper defaults to window mode, accepts fragmented CRLF and stops on abort', () => {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  let args, killed = false
  child.kill = () => { killed = true }
  const module = { exports: {} }
  runInNewContext(readFileSync(require.resolve('../electron/windows-audio.cjs'), 'utf8'), {
    module, Buffer, __dirname, process: { platform: 'win32', pid: 42 },
    require: id => id === 'node:child_process' ? { spawn(_file, argv) { args = Array.from(argv); return child } } : require(id)
  })
  const { startWindowsAudio } = module.exports
  const controller = new AbortController()
  assert.throws(() => startWindowsAudio('screen:321:0', controller.signal))
  const reader = startWindowsAudio('window:321:0', controller.signal)
  assert.deepEqual(args, ['321', '42', 'window'])
  child.stderr.emit('data', 'REA')
  assert.equal(reader.read().ready, false)
  child.stderr.emit('data', 'DY\r\n')
  assert.equal(reader.read().ready, true)
  controller.abort()
  assert.equal(killed, true)
  assert.throws(() => reader.read())
  startWindowsAudio('window:321:0', new AbortController().signal, true)
  assert.equal(args[2], 'application')
})
