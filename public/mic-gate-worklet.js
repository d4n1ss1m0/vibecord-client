// Mono microphone only. Hysteresis and a short hold keep pauses inside words intact.
class MicGateProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.threshold = options?.processorOptions?.threshold ?? 0.004
    this.port.onmessage = ({ data } = {}) => {
      if (typeof data === 'number') this.threshold = data
      else this.stopped = true
    }
    this.hold = 0
    this.gain = 0
    this.attack = 1 / (sampleRate * 0.002)
    this.release = 1 / (sampleRate * 0.04)
  }
  process(inputs, outputs) {
    if (this.stopped) return false
    const input = inputs[0]?.[0]
    const output = outputs[0][0]
    let energy = 0
    if (input) for (let i = 0; i < input.length; i++) energy += input[i] * input[i]
    const threshold = this.hold > 0 ? this.threshold / 2 : this.threshold
    if (energy >= threshold * threshold * output.length) this.hold = sampleRate * 0.18
    const open = this.hold > 0
    this.hold = Math.max(0, this.hold - output.length)
    for (let i = 0; i < output.length; i++) {
      this.gain = open ? Math.min(1, this.gain + this.attack) : Math.max(0, this.gain - this.release)
      output[i] = (input?.[i] ?? 0) * this.gain
    }
    return true
  }
}
registerProcessor('mic-gate', MicGateProcessor)
