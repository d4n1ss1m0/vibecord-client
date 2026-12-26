const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const api = {}
require('node:vm').runInNewContext(ts.transpile(readFileSync(require.resolve('../src/metrics.ts'), 'utf8'),
  { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }), { exports: api })

function report(time, bytes, id = 'a') {
  return new Map([
    ['t', { type: 'transport', selectedCandidatePairId: id }],
    [id, { type: 'candidate-pair', id, currentRoundTripTime: .042, timestamp: time,
      bytesSent: bytes, bytesReceived: bytes * 2, localCandidateId: 'c' }],
    ['c', { candidateType: 'relay', relayProtocol: 'udp' }],
    ['voice', { type: 'inbound-rtp', packetsLost: 2, packetsReceived: 98, jitter: .012 }],
    ['video', { type: 'inbound-rtp', packetsLost: -1, packetsReceived: 100, jitter: .002 }],
    ['feedback', { type: 'remote-inbound-rtp', fractionLost: .025 }],
  ])
}
test('network stats use selected pairs and aggregate packet counts, not percentages', () => {
  const first = api.summarize([report(100, 100)])
  assert.equal(first.incoming, undefined)
  const next = api.summarize([report(1100, 10100)], first.counters)
  assert.equal(next.ping, 42)
  assert.equal(next.jitter, 12)
  assert.equal(next.loss, 1)
  assert.equal(next.remoteLoss, 2.5)
  assert.equal(next.outgoing, 80)
  assert.equal(next.incoming, 160)
  assert.equal(next.route, 'TURN UDP')
  assert.equal(api.summarize([report(2100, 20000, 'b')], next.counters).incoming, undefined)
})
test('unavailable transport does not hide other reports or invent zero loss', async () => {
  const pcManager = { publisher: { getStats: async () => { throw Error('closed') } } }
  const room = { engine: { pcManager } }
  const empty = await api.sample(room)
  assert.equal(empty.loss, undefined)
  assert.equal(empty.ping, undefined)
  pcManager.subscriber = { getStats: async () => report(100, 200) }
  assert.equal((await api.sample(room)).ping, 42)
})
