const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

for (const sampleRate of [44100, 48000]) {
  test('mic gate suppresses pauses, preserves speech and stops at ' + sampleRate, () => {
    let gate
    runInNewContext(readFileSync(require.resolve('../public/mic-gate-worklet.js'), 'utf8'), {
      sampleRate, AudioWorkletProcessor: class { port = {} },
      registerProcessor(name, Processor) { assert.equal(name, 'mic-gate'); gate = new Processor() },
    })
    function block(level) {
      const out = new Float32Array(128)
      gate.process([[new Float32Array(128).fill(level)]], [[out]])
      return out[127]
    }
    assert.equal(block(.001), 0)
    assert.equal(block(.125), .125)
    for (let i = 0; i < 80; i++) assert.equal(block(.003), Math.fround(.003))
    for (let i = 0; i < 50; i++) assert.equal(block(.001), Math.fround(.001))
    for (let i = 0; i < 40; i++) block(.001)
    assert.equal(block(.001), 0)
    assert.equal(block(.125), .125)
    gate.port.onmessage()
    assert.equal(gate.process([], []), false)
  })
}

test('device switch and disabling the gate release only processed audio', async () => {
  const api = {}
  const code = readFileSync(require.resolve('../src/mic-processing.ts'), 'utf8')
  class Node {
    connect(node) { return node }
    disconnect() {}
    port = { postMessage() {}, close() {} }
  }
  runInNewContext(ts.transpile(code, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }), {
    exports: api, URL, document: { baseURI: 'file:///app/index.html' },
    MediaStream: class {}, AudioWorkletNode: Node,
  })
  let processor, loads = 0, stopped = 0
  const audioContext = {
    audioWorklet: { async addModule() { loads++ } },
    createMediaStreamSource: () => new Node(),
    createMediaStreamDestination: () => ({ stream: { getAudioTracks: () => [{ stop() { stopped++ } }] } }),
  }
  const track = {
    getProcessor: () => processor,
    async setProcessor(p) { processor = p; await p.init({ audioContext, track: {} }) },
    async stopProcessor() { await processor.destroy(); processor = undefined },
  }
  await api.setMicGate(track, true, assert.fail)
  await processor.restart({ audioContext, track: {} })
  assert.equal(loads, 1)
  assert.equal(stopped, 1)
  await api.setMicGate(track, false, assert.fail)
  assert.equal(stopped, 2)
  assert.equal(processor, undefined)
})

test('changing the threshold opens the live gate without restarting capture', () => {
  let gate
  runInNewContext(readFileSync(require.resolve('../public/mic-gate-worklet.js'), 'utf8'), {
    sampleRate: 48000, AudioWorkletProcessor: class { port = {} },
    registerProcessor(_, Processor) { gate = new Processor({ processorOptions: { threshold: .1 } }) },
  })
  const input = new Float32Array(128).fill(.05), out = new Float32Array(128)
  gate.process([[input]], [[out]])
  assert.equal(out[127], 0)
  gate.port.onmessage({ data: .01 })
  gate.process([[input]], [[out]])
  assert.equal(out[127], input[127])
})
