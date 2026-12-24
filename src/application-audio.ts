export async function captureApplicationAudio(active: () => boolean, report: (connected: boolean) => void) {
  const context = new AudioContext()
  const output = context.createMediaStreamDestination()
  const sources = new Map<string, { stream: MediaStream, node: MediaStreamAudioSourceNode }>()
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    for (const { stream, node } of sources.values()) { node.disconnect(); stream.getTracks().forEach(t => t.stop()) }
    sources.clear()
    output.stream.getTracks().forEach(t => t.stop())
    void context.close()
    window.mediaSpike.stopCapture()
  }
  async function refresh() {
    const labels = await window.mediaSpike.applicationAudio()
    if (stopped || !active()) { stop(); return }
    for (const [label, source] of sources) {
      if (!labels.includes(label) || source.stream.getAudioTracks()[0]?.readyState === 'ended') {
        source.node.disconnect(); source.stream.getTracks().forEach(t => t.stop()); sources.delete(label)
      }
    }
    if (!sources.size) report(false)
    if (!labels.length) return
    const devices = await navigator.mediaDevices.enumerateDevices()
    for (const label of labels) {
      if (stopped || !active()) return
      if (sources.has(label)) continue
      const device = devices.find(d => d.kind === 'audioinput' && d.label === label && !['default', 'communications', ''].includes(d.deviceId))
      if (!device) continue
      let stream: MediaStream | undefined
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: device.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
        if (stopped || !active() || stream.getAudioTracks()[0]?.getSettings().deviceId !== device.deviceId) {
          stream.getTracks().forEach(t => t.stop()); continue
        }
        const node = context.createMediaStreamSource(stream)
        node.connect(output)
        sources.set(label, { stream, node })
      } catch { stream?.getTracks().forEach(t => t.stop()) }
    }
    if (!stopped && active()) report(sources.size > 0)
  }
  try {
    await context.resume()
    await refresh()
    if (stopped) throw Error('capture_ended')
    const poll = async () => {
      try { await refresh() } catch { if (!stopped && active()) report(false); stop(); return }
      if (!stopped) timer = setTimeout(poll, 1000)
    }
    timer = setTimeout(poll, 250)
    return { track: output.stream.getAudioTracks()[0]!, stop }
  } catch (error) { stop(); throw error }
}
