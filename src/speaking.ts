type Voice = { id: string, track?: MediaStreamTrack, fallback: boolean }
type Meter = {
  source: MediaStreamAudioSourceNode
  analyser: AnalyserNode
  samples: Float32Array<ArrayBuffer>
  until: number
}

// One analysis graph per room. No destination, playback or extra capture.
export function monitorSpeakers(voices: () => Voice[], publish: (ids: Set<string>) => void) {
  let context: AudioContext | undefined
  try {
    context = new AudioContext({ latencyHint: 'interactive' })
    if (context.state === 'suspended') void context.resume().catch(() => {})
  } catch { /* LiveKit still supplies speaker activity. */ }
  const meters = new Map<MediaStreamTrack, Meter | null>()
  let previous = new Set<string>()

  function attach(track: MediaStreamTrack, ctx: AudioContext): Meter | null {
    try {
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      const source = ctx.createMediaStreamSource(new MediaStream([track]))
      source.connect(analyser)
      return { source, analyser, samples: new Float32Array(analyser.fftSize), until: 0 }
    } catch { return null }
  }

  function tick() {
    const now = performance.now()
    const active = new Set<string>()
    const live = new Set<MediaStreamTrack>()
    for (const { id, track, fallback } of voices()) {
      if (track && (!track.enabled || track.muted || track.readyState !== 'live')) continue
      if (!track || !context || context.state !== 'running') {
        if (fallback) active.add(id)
        continue
      }
      live.add(track)
      if (!meters.has(track)) meters.set(track, attach(track, context))
      const meter = meters.get(track)
      if (!meter) {
        if (fallback) active.add(id)
        continue
      }
      const { samples, analyser } = meter
      analyser.getFloatTimeDomainData(samples)
      let energy = 0
      for (const sample of samples) energy += sample * sample
      // Higher onset threshold than release, with a short hold between syllables.
      const threshold = now < meter.until ? 0.008 : 0.016
      if (energy > samples.length * threshold ** 2) meter.until = now + 160
      if (now < meter.until) active.add(id)
    }
    for (const [track, meter] of meters) {
      if (live.has(track)) continue
      meter?.source.disconnect()
      meters.delete(track)
    }
    if (active.size !== previous.size || [...active].some(id => !previous.has(id))) {
      previous = active
      publish(active)
    }
  }

  const timer = setInterval(tick, 25)
  return () => {
    clearInterval(timer)
    for (const meter of meters.values()) meter?.source.disconnect()
    meters.clear()
    void context?.close().catch(() => {})
    publish(new Set())
  }
}
