const { execFile, spawn } = require('node:child_process')
const { promisify } = require('node:util')
const fs = require('node:fs/promises')
const path = require('node:path')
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

// A browser may publish a separate playback node for each tab.
function applicationKey(node) {
  const p = node.info?.props || {}
  const binary = p['application.process.binary']
  const app = p['application.name']
  return typeof binary === 'string' && binary && typeof app === 'string' && app
    ? JSON.stringify([binary, app]) : null
}
async function openApplicationAudio(sourceId, signal) {
  const nodes = await graph()
  const streams = playbackStreams(nodes)
  const xid = /^window:([1-9]\d*):[01]$/.exec(sourceId)?.[1]
  const exactStreams = process.env.XDG_SESSION_TYPE === 'x11' && !process.env.WAYLAND_DISPLAY && xid
    ? streams.filter(node => String(node.info.props['window.x11.xid']) === xid && node.info.props['window.x11.display'] === process.env.DISPLAY)
    : []
  const exactKeys = new Set(exactStreams.map(applicationKey).filter(Boolean))
  const exact = exactKeys.size === 1 ? exactStreams.find(node => applicationKey(node)) : undefined
  let selected = exact
  if (!selected && process.env.XDG_SESSION_TYPE === 'x11' && !process.env.WAYLAND_DISPLAY && xid) {
    try {
      const { stdout } = await exec('xprop', ['-id', xid, '_NET_WM_PID'], { timeout: 2000, maxBuffer: 4096 })
      const pid = /^_NET_WM_PID\(CARDINAL\) = ([1-9]\d*)\s*$/.exec(stdout)?.[1]
      if (pid) {
        const executable = path.basename(await fs.readlink('/proc/' + pid + '/exe'))
        const matches = streams.filter(node => node.info.props['application.process.binary'] === executable)
        const keys = new Set(matches.map(applicationKey).filter(Boolean))
        if (keys.size === 1) selected = matches.find(node => applicationKey(node))
      }
    } catch { /* Window attribution is optional and must never guess another app. */ }
  }
  const key = selected && applicationKey(selected)
  if (!key || signal.aborted) return
  const routes = new Map()
  return {
    async sources() {
      if (signal.aborted) return []
      const nodes = playbackStreams(await graph()).filter(node => applicationKey(node) === key)
      const live = new Set(nodes.map(node => String(node.info.props['object.serial'])))
      for (const [serial, entry] of routes) {
        if (!live.has(serial)) { entry.controller.abort(); routes.delete(serial) }
      }
      for (const node of nodes) {
        const serial = String(node.info.props['object.serial'])
        if (routes.has(serial)) continue
        const controller = new AbortController()
        const abort = () => controller.abort()
        signal.addEventListener('abort', abort, { once: true })
        controller.signal.addEventListener('abort', () => signal.removeEventListener('abort', abort), { once: true })
        if (signal.aborted) controller.abort()
        const route = await openWindowAudio('', controller.signal, streams => streams.find(n => String(n.info.props['object.serial']) === serial))
        if (route) routes.set(serial, { route, controller })
        else controller.abort()
      }
      const labels = []
      for (const { route } of routes.values()) {
        if (await route.verified()) labels.push(route.name)
      }
      return labels
    }
  }
}
module.exports.openApplicationAudio = openApplicationAudio
module.exports.applicationKey = applicationKey
