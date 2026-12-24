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

function windowStreams(nodes, sourceId, display) {
  const xid = /^window:([1-9]\d*):[01]$/.exec(sourceId)?.[1]
  if (!xid || !display) return []
  return playbackStreams(nodes).filter(({ info: { props } }) =>
    String(props['window.x11.xid']) === xid && props['window.x11.display'] === display)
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
async function openWindowAudio(serial, signal, matches) {
  if (signal.aborted) return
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
      const current = matches(nodes).some(n => String(n.info.props['object.serial']) === serial)
      return !signal.aborted && current &&
        hasIsolatedLinks(nodes, serial, capture)
    }
  }
}

module.exports = { playbackStreams, windowStreams, hasIsolatedLinks }

function applicationKey(node) {
  const p = node.info?.props || {}
  const binary = p['application.process.binary']
  const app = p['application.name']
  return typeof binary === 'string' && binary && typeof app === 'string' && app
    ? JSON.stringify([binary, app]) : null
}
async function applicationMatcher(sourceId) {
  const streams = playbackStreams(await graph())
  const xid = /^window:([1-9]\d*):[01]$/.exec(sourceId)?.[1]
  const exactStreams = windowStreams(streams, sourceId, process.env.DISPLAY)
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
  if (key) return nodes => playbackStreams(nodes).filter(node => applicationKey(node) === key)
}

function playbackApps(nodes) {
  const apps = new Map()
  for (const node of playbackStreams(nodes)) {
    const key = applicationKey(node)
    if (!key) continue
    const name = node.info.props['application.name']
    const binary = node.info.props['application.process.binary']
    if (/vibecord|electron/i.test(name + ' ' + binary)) continue
    apps.set(key, { key, name: name === binary ? name : name + ' · ' + binary })
  }
  return [...apps.values()].sort((a, b) => a.name.localeCompare(b.name))
}
module.exports.playbackApps = playbackApps
module.exports.listApps = async () => playbackApps(await graph())

async function openApplicationAudio(sourceId, signal, wholeApp = false, explicitApp = '') {
  let matches
  if (wholeApp && explicitApp) {
    if (!playbackApps(await graph()).some(app => app.key === explicitApp)) return
    matches = nodes => playbackStreams(nodes).filter(node => applicationKey(node) === explicitApp)
  } else {
    if (process.env.XDG_SESSION_TYPE !== 'x11' || process.env.WAYLAND_DISPLAY ||
        !process.env.DISPLAY || !/^window:[1-9]\d*:[01]$/.test(sourceId)) return
    matches = wholeApp ? await applicationMatcher(sourceId)
      : nodes => windowStreams(nodes, sourceId, process.env.DISPLAY)
  }
  if (!matches || signal.aborted) return
  const routes = new Map()
  return {
    async sources() {
      if (signal.aborted) return []
      const nodes = matches(await graph())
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
        const route = await openWindowAudio(serial, controller.signal, matches)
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
