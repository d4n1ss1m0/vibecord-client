const { execFile, spawn } = require('node:child_process')
const { promisify } = require('node:util')
const { randomUUID } = require('node:crypto')
const exec = promisify(execFile)

async function graph() {
  const { stdout } = await exec('pw-dump', ['-N'], { timeout: 2000, maxBuffer: 8 * 1024 * 1024 })
  return JSON.parse(stdout)
}

function playbackStreams(nodes) {
  return nodes.filter(node => {
    const p = node.info?.props
    const serial = Number(p?.['object.serial'])
    return node.type === 'PipeWire:Interface:Node' && p?.['media.class'] === 'Stream/Output/Audio' &&
      Number.isSafeInteger(serial) && serial > 0
  })
}

function findPlayback(nodes, sourceId, display) {
  const xid = /^window:([1-9]\d*):[01]$/.exec(sourceId)?.[1]
  if (!xid || !display) return
  const matching = playbackStreams(nodes).filter(node => {
    const p = node.info?.props
    return String(p['window.x11.xid']) === xid && p['window.x11.display'] === display
  })
  if (matching.length === 1) return matching[0]
}

function hasIsolatedLinks(nodes, serial, name) {
  const playback = nodes.find(n => n.type === 'PipeWire:Interface:Node' &&
    String(n.info?.props?.['object.serial']) === serial)
  const capture = nodes.find(n => n.type === 'PipeWire:Interface:Node' &&
    n.info?.props?.['node.name'] === name)
  if (!playback || !capture) return false
  const links = nodes.filter(n => n.type === 'PipeWire:Interface:Link' && n.info?.['input-node-id'] === capture.id)
  return links.length > 0 && links.every(n => n.info['output-node-id'] === playback.id)
}

// The portal's opaque source handle is not an X11 window ID.
async function openWindowAudio(sourceId, signal, chooseStream) {
  if (process.platform !== 'linux') return
  const exactWindow = !chooseStream
  if (exactWindow && (process.env.XDG_SESSION_TYPE !== 'x11' || process.env.WAYLAND_DISPLAY)) return
  const nodes = await graph()
  if (signal.aborted) return
  const match = chooseStream ? await chooseStream(playbackStreams(nodes)) : findPlayback(nodes, sourceId, process.env.DISPLAY)
  if (!match || signal.aborted) return
  const serial = String(match.info.props['object.serial'])
  const name = 'VibeCord-' + randomUUID()
  const capture = name + '-input'
  const child = spawn('pw-loopback', ['-n', name, '-C', serial,
    '-i', JSON.stringify({ 'node.name': capture, 'node.dont-fallback': true, 'node.dont-reconnect': true, 'node.dont-move': true }),
    '-o', JSON.stringify({ 'node.name': name, 'node.description': name, 'media.class': 'Audio/Source', 'priority.session': 0 })
  ], { stdio: 'ignore' })
  const stop = () => child.kill()
  signal.addEventListener('abort', stop, { once: true })
  child.once('close', () => signal.removeEventListener('abort', stop))
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', reject)
  })
  return {
    name,
    async verified() {
      if (signal.aborted || child.exitCode !== null || child.signalCode !== null) return false
      const nodes = await graph()
      const current = exactWindow ? findPlayback(nodes, sourceId, process.env.DISPLAY) :
        playbackStreams(nodes).find(n => String(n.info.props['object.serial']) === serial)
      return !signal.aborted && current && String(current.info.props['object.serial']) === serial &&
        hasIsolatedLinks(nodes, serial, capture)
    }
  }
}

module.exports = { playbackStreams, findPlayback, hasIsolatedLinks, openWindowAudio }
