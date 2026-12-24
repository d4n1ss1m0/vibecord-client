const test = require('node:test')
const assert = require('node:assert/strict')
const { playbackStreams, windowStreams, playbackApps, hasIsolatedLinks } = require('../electron/window-audio.cjs')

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

test('capture only considers playback streams', () => {
  assert.deepEqual(playbackStreams(nodes), [selected, other])
})

test('match all tracks of the requested X11 window without widening to the application', () => {
  const app = { 'application.name': 'Firefox', 'application.process.binary': 'firefox' }
  const track = (id, xid) => node(id, 'Stream/Output/Audio', {
    ...app, 'window.x11.display': ':0', 'window.x11.xid': xid
  })
  const a = track(7, 123), b = track(8, '123')
  const graph = [a, b, track(9, 124), track(10, undefined), microphone, monitor]
  assert.deepEqual(windowStreams(graph, 'window:123:0', ':0'), [a, b])
  for (const id of ['screen:123:0', 'window:0:0', 'window:99:0'])
    assert.deepEqual(windowStreams(graph, id, ':0'), [])
  assert.deepEqual(windowStreams(graph, 'window:123:0', ':1'), [])
  assert.deepEqual(windowStreams(graph, 'window:123:0', undefined), [])
})

test('portal lists a single app for multiple playback streams, excluding VibeCord and inputs', () => {
  const app = { 'application.name': 'Firefox', 'application.process.binary': 'firefox' }
  const graph = [node(1, 'Stream/Output/Audio', app), node(2, 'Stream/Output/Audio', app),
    node(3, 'Stream/Output/Audio', {...app, 'application.name':'VibeCord'}),
    node(4, 'Audio/Source', {...app, 'application.name':'Microphone'}), monitor]
  assert.deepEqual(playbackApps(graph).map(a => a.name), ['Firefox · firefox'])
})

test('verify every incoming link and require the original playback serial', () => {
  assert.equal(hasIsolatedLinks([...nodes, link(1)], '101', 'trial-input'), true)
  assert.equal(hasIsolatedLinks(nodes, '101', 'trial-input'), false)
  assert.equal(hasIsolatedLinks([...nodes, link(1), link(3)], '101', 'trial-input'), false)
  assert.equal(hasIsolatedLinks([...nodes.slice(1), link(1)], '101', 'trial-input'), false)
})
