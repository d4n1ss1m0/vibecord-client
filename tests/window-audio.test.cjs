const test = require('node:test')
const assert = require('node:assert/strict')
const { playbackStreams, findPlayback, hasIsolatedLinks } = require('../electron/window-audio.cjs')

function node(id, mediaClass, props) {
  return { id, type: 'PipeWire:Interface:Node', info: { props: {
    'object.serial': id + 100, 'media.class': mediaClass, ...props
  } } }
}

const selected = node(1, 'Stream/Output/Audio', { 'window.x11.xid': '123', 'window.x11.display': ':0' })
const other = node(2, 'Stream/Output/Audio', { 'window.x11.xid': '124', 'window.x11.display': ':0' })
const monitor = node(3, 'Audio/Sink', {})
const microphone = node(4, 'Audio/Source', {})
const capture = node(5, 'Stream/Input/Audio', { 'node.name': 'trial-input' })
const nodes = [selected, other, monitor, microphone, capture]
const link = output => ({ type: 'PipeWire:Interface:Link', info: { 'input-node-id': 5, 'output-node-id': output } })

test('the manual picker only includes playback streams', () => {
  assert.deepEqual(playbackStreams(nodes), [selected, other])
})

test('automatic selection requires a unique window on the same display', () => {
  assert.equal(findPlayback(nodes, 'window:123:0', ':0'), selected)
  for (const id of ['screen:123:0', 'window:0:0', 'window:99:0'])
    assert.equal(findPlayback(nodes, id, ':0'), undefined)
  assert.equal(findPlayback(nodes, 'window:123:0', ':1'), undefined)
  assert.equal(findPlayback([...nodes, selected], 'window:123:0', ':0'), undefined)
})

test('verify every incoming link and require the original playback serial', () => {
  assert.equal(hasIsolatedLinks([...nodes, link(1)], '101', 'trial-input'), true)
  assert.equal(hasIsolatedLinks(nodes, '101', 'trial-input'), false)
  assert.equal(hasIsolatedLinks([...nodes, link(1), link(3)], '101', 'trial-input'), false)
  assert.equal(hasIsolatedLinks([...nodes.slice(1), link(1)], '101', 'trial-input'), false)
})
