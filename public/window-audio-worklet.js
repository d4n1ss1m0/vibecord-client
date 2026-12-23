class WindowAudio extends AudioWorkletProcessor {
  constructor() {
    super()
    this.queue = []
    this.offset = 0
    this.frames = 0
    this.port.onmessage = ({ data }) => {
      if (!(data instanceof Float32Array)) return
      if (this.frames > 12000) { this.queue = []; this.offset = 0; this.frames = 0 }
      this.queue.push(data)
      this.frames += data.length / 2
    }
  }
  process(_inputs, outputs) {
    const channels = outputs[0]
    for (let frame = 0; frame < channels[0].length; frame++) {
      const packet = this.queue[0]
      if (!packet) break
      for (let ch = 0; ch < channels.length; ch++) channels[ch][frame] = packet[this.offset + ch]
      this.offset += 2
      this.frames--
      if (this.offset >= packet.length) { this.queue.shift(); this.offset = 0 }
    }
    return true
  }
}
registerProcessor('window-audio', WindowAudio)
