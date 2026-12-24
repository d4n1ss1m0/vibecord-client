const { spawn } = require('node:child_process')
const path = require('node:path')
function startWindowsAudio(sourceId, signal, wholeApp = false) {
  const match = /^window:([1-9]\d*):[01]$/.exec(sourceId)
  if (process.platform !== 'win32' || !match || signal.aborted) throw Error('window_audio_unavailable')
  const child = spawn(path.join(__dirname, 'bin/vibecord-window-audio.exe'), [match[1], String(process.pid), wholeApp ? 'application' : 'window'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let ready = false, ended = false, chunks = [], bytes = 0
  let diagnostics = ''
  const stop = () => { ended = true; chunks = []; bytes = 0; child.kill() }
  signal.addEventListener('abort', stop, { once: true })
  child.stdout.on('data', data => {
    if (ended) return
    chunks.push(data); bytes += data.length
    // Bound latency and memory even if the renderer stalls.
    if (bytes > 192000 / 4) { chunks = [data]; bytes = data.length }
  })
  child.stderr.on('data', data => { diagnostics = (diagnostics + data.toString()).slice(-2048); ready ||= /READY\r?\n/.test(diagnostics) })
  child.on('error', () => { ended = true })
  child.on('close', () => { ended = true; signal.removeEventListener('abort', stop) })
  return {
    read() {
      if (ended) throw Error('window_audio_ended')
      const pcm = Buffer.concat(chunks); chunks = []; bytes = 0
      return { ready, pcm }
    }
  }
}
module.exports = { startWindowsAudio }
