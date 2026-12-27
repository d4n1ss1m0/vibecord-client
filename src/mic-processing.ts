import type { LocalAudioTrack } from 'livekit-client'

type Input = { track: MediaStreamTrack, audioContext: AudioContext }
const modules = new WeakMap<AudioContext, Promise<void>>()

export function clampThreshold(db: number) {
  return Number.isFinite(db) ? Math.min(-12, Math.max(-70, db)) : -48
}

export class MicGate {
  name = 'mic-gate'
  processedTrack?: MediaStreamTrack
  private source?: MediaStreamAudioSourceNode
  private gate?: AudioWorkletNode

  constructor(private onFailure: () => void, private db = -48) {}

  setThreshold(db: number) {
    this.db = clampThreshold(db)
    this.gate?.port.postMessage(10 ** (this.db / 20))
  }

  async init({ track, audioContext: ctx }: Input) {
    let ready = modules.get(ctx)
    if (!ready) {
      ready = ctx.audioWorklet.addModule(new URL('./mic-gate-worklet.js', document.baseURI).href)
      modules.set(ctx, ready)
      ready.catch(() => modules.delete(ctx))
    }
    await ready
    const source = ctx.createMediaStreamSource(new MediaStream([track]))
    const gate = new AudioWorkletNode(ctx, this.name, {
      processorOptions: { threshold: 10 ** (this.db / 20) },
      channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
    })
    const output = ctx.createMediaStreamDestination()
    output.channelCount = 1
    this.processedTrack = output.stream.getAudioTracks()[0]
    this.source = source
    this.gate = gate
    gate.onprocessorerror = () => {
      source.disconnect()
      gate.disconnect()
      source.connect(output)
      this.onFailure()
    }
    source.connect(gate).connect(output)
  }

  async restart(input: Input) {
    await this.destroy()
    await this.init(input)
  }

  async destroy() {
    if (this.gate) {
      this.gate.onprocessorerror = null
      this.gate.port.postMessage('stop')
      this.gate.port.close()
    }
    this.source?.disconnect()
    this.gate?.disconnect()
    this.processedTrack?.stop()
    this.processedTrack = undefined
    this.source = undefined
    this.gate = undefined
  }
}

export async function setMicGate(track: LocalAudioTrack, enabled: boolean, onFailure: () => void, db = -48) {
  const current = track.getProcessor()
  if (track.isStopped) return
  if (enabled && !current) await track.setProcessor(new MicGate(onFailure, db))
  if (!enabled && current instanceof MicGate) await track.stopProcessor()
}

export function setGateThreshold(track: LocalAudioTrack | undefined, db: number) {
  const processor = track?.getProcessor()
  if (processor instanceof MicGate) processor.setThreshold(db)
}
