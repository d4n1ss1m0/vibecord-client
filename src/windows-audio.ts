// Process-loopback PCM is 48 kHz, stereo, signed 16-bit little endian.
export async function captureWindowsAudio(active: () => boolean, onFailure: () => void) {
  const context = new AudioContext({ sampleRate: 48000 })
  let timer: ReturnType<typeof setTimeout> | undefined
  let node: AudioWorkletNode | undefined
  let stopped = false
  let track: MediaStreamTrack | undefined
  const stop = () => {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    node?.disconnect()
    track?.stop()
    void context.close()
    window.mediaSpike.stopCapture()
  }
  try {
    await context.audioWorklet.addModule(new URL('./window-audio-worklet.js', document.baseURI).href)
    node = new AudioWorkletNode(context, 'window-audio', { outputChannelCount: [2] })
    const output = context.createMediaStreamDestination()
    node.connect(output)
    track = output.stream.getAudioTracks()[0]!
    await context.resume()
    const deadline = Date.now() + 10000
    let ready = false
    async function read() {
      if (stopped || !active()) { stop(); return }
      const result = await window.mediaSpike.windowsAudio()
      if (stopped || !active()) { stop(); return }
      ready ||= result.ready
      const data = result.pcm
      if (data.byteLength % 4) throw Error('invalid_window_audio')
      if (data.byteLength) {
        const input = new DataView(data.buffer, data.byteOffset, data.byteLength)
        const samples = new Float32Array(data.byteLength / 2)
        for (let i = 0; i < samples.length; i++) samples[i] = input.getInt16(i * 2, true) / 32768
        node!.port.postMessage(samples, [samples.buffer])
      }
    }
    while (!ready) {
      await read()
      if (stopped || Date.now() > deadline) throw Error('window_audio_unavailable')
      if (!ready) await new Promise(resolve => setTimeout(resolve, 20))
    }
    const poll = async () => {
      try { await read() }
      catch { if (!stopped && active()) onFailure(); stop(); return }
      if (!stopped) timer = setTimeout(poll, 20)
    }
    void poll()
    track.addEventListener('ended', stop, { once: true })
    return { track, stop }
  } catch (error) { stop(); throw error }
}
