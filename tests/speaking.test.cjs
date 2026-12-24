const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')

test('local and remote speech light immediately, bridge pauses, and clear on mute or replacement', () => {
  let tick, now = 0, closed = false, detached = 0
  class AudioContext {
    state = 'running'
    createAnalyser() {
      return { getFloatTimeDomainData(samples) { samples.fill(this.track.level) } }
    }
    createMediaStreamSource(stream) {
      return { connect(node) { node.track = stream.track }, disconnect() { detached++ } }
    }
    async close() { closed = true }
  }
  const api = {}
  const code = readFileSync(require.resolve('../src/speaking.ts'), 'utf8')
  runInNewContext(ts.transpile(code, {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}), {
    exports: api, AudioContext, MediaStream: class { constructor([track]) { this.track = track } },
    performance: { now: () => now },
    setInterval(fn, ms) { tick = fn; assert.equal(ms, 25); return 42 },
    clearInterval(id) { assert.equal(id, 42) }
  })
  const track = level => ({ enabled: true, readyState: 'live', level })
  const local = track(.03), remote = track(.001)
  const voices = [{ id:'me', track:local }, { id:'peer', track:remote, fallback:true }]
  const events = []
  const stop = api.monitorSpeakers(() => voices, ids => events.push([...ids]))
  tick()
  assert.deepEqual(events.at(-1), ['me'])
  local.level = 0
  remote.level = .04
  now = 100
  tick()
  assert.deepEqual(events.at(-1), ['me', 'peer'])
  now = 175
  tick()
  assert.deepEqual(events.at(-1), ['peer'])
  remote.muted = true
  tick()
  assert.deepEqual(events.at(-1), [])
  assert.equal(detached, 1)
  voices[0].track = track(.04)
  voices.push({ id:'fallback', fallback:true })
  tick()
  assert.deepEqual(events.at(-1), ['me', 'fallback'])
  stop()
  assert.equal(detached, 3)
  assert.equal(closed, true)
  assert.deepEqual(events.at(-1), [])
})
