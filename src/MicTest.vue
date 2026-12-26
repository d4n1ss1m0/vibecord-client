<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { MicGate } from './mic-processing'

const props = defineProps<{
  gate: boolean, input: string, output: string, processing: MediaTrackConstraints,
  deaf: boolean, live: boolean, volume: number, joined: boolean
}>()
const threshold = defineModel<number>('threshold', { required: true })
const active = ref(false), listening = ref(false), level = ref(-80), error = ref('')
let generation = 0, stream: MediaStream | undefined, context: AudioContext | undefined
let previewGate: MicGate | undefined, player: HTMLAudioElement | undefined, timer: ReturnType<typeof setInterval>
function stop() {
  generation++
  clearInterval(timer)
  if (player) { player.pause(); player.srcObject = null; player = undefined }
  void previewGate?.destroy()
  previewGate = undefined
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  void context?.close()
  context = undefined
  active.value = listening.value = false
  level.value = -80
}
function fail() {
  stop()
  error.value = 'Не удалось проверить микрофон. Проверь устройство и разрешения.'
}
async function start() {
  error.value = ''
  active.value = true
  const id = ++generation
  try {
    const ctx = context = new AudioContext()
    await ctx.resume()
    if (id !== generation) return
    const capture = await navigator.mediaDevices.getUserMedia({ audio: {
      ...props.processing, channelCount: 1, deviceId: props.input ? { exact: props.input } : undefined,
    } })
    if (id !== generation) { capture.getTracks().forEach(t => t.stop()); return }
    stream = capture
    const track = capture.getAudioTracks()[0]
    track.onended = () => { if (id === generation) fail() }
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    ctx.createMediaStreamSource(capture).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      const energy = samples.reduce((sum, v) => sum + v * v, 0) / samples.length
      level.value = Math.max(-80, Math.round(10 * Math.log10(energy)))
    }, 50)
    let preview = capture
    if (props.gate) {
      const filter = previewGate = new MicGate(() => { if (id === generation) fail() }, threshold.value)
      await filter.init({ track, audioContext: ctx })
      if (id !== generation) { await filter.destroy(); return }
      filter.setThreshold(threshold.value)
      preview = new MediaStream([filter.processedTrack!])
    }
    const audio = player = new Audio()
    audio.srcObject = preview
    audio.volume = props.volume
    if (props.output) await audio.setSinkId(props.output)
    if (id !== generation) return
    listening.value = true
    await audio.play()
  } catch { if (id === generation) fail() }
}
watch(threshold, db => previewGate?.setThreshold(db))
watch(() => props.volume, v => { if (player) player.volume = v })
watch(() => [props.input, props.output, props.gate, props.deaf, props.live, props.joined, JSON.stringify(props.processing)].join('|'), stop)
function stopWhenHidden() { if (document.hidden) stop() }
document.addEventListener('visibilitychange', stopWhenHidden)
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', stopWhenHidden)
  stop()
})
</script>
<template>
  <div class="mic-test">
    <div class="test-line"><strong>Уровень входа</strong><output>{{ listening ? (level <= -80 ? 'Тишина' : level+' дБ') : '—' }}</output></div>
    <div class="level" aria-hidden="true">
      <div :style="{width: Math.max(0, Math.min(100, (level+70)*100/58))+'%'}" :class="{low: gate && level < threshold, loud: level > -6}"></div>
      <i v-if="gate" :style="{left:(threshold+70)*100/58+'%'}"/>
    </div>
    <template v-if="gate">
      <label class="test-line">Порог срабатывания <output>{{ threshold }} дБ</output>
        <input v-model.number="threshold" type="range" min="-70" max="-12" step="1" aria-label="Порог срабатывания">
      </label>
      <div class="test-line hint"><span>Чувствительнее</span><button @click="threshold = -48">Сбросить</button><span>Меньше шума</span></div>
    </template>
    <div class="test-actions">
      <button :disabled="deaf" :class="{active}" @click="active ? stop() : start()">{{ active ? 'Остановить' : 'Проверить микрофон' }}</button>
      <span>{{ deaf ? 'Включи наушники для проверки.' : live ? 'Микрофон в звонке включён. Собеседники слышат тебя.' : 'Услышишь себя только ты. Используй наушники.' }}</span>
    </div>
    <p v-if="gate">Поставь порог выше фонового шума, но ниже тихой речи.</p>
    <p v-if="error" role="alert" class="error-message">{{ error }}</p>
  </div>
</template>
<style scoped>
.mic-test { background:#191a20;border:1px solid #34363f;border-radius:12px;padding:15px;margin-bottom:22px;font-size:13px }
.test-line,.test-actions { display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap }
output { color:#91e6c1;font-variant-numeric:tabular-nums }
.level { height:9px;border-radius:5px;background:#363942;position:relative;margin:12px 0 18px }
.level div { height:100%;border-radius:5px;background:#7de3b4;transition:width 50ms linear }
.level .low { background:#788599 }
.level .loud { background:#ff986e }
.level i { position:absolute;top:-4px;height:17px;width:2px;background:white;box-shadow:0 0 3px #000 }
input { width:100%;accent-color:#91e6c1;margin:0 }
.hint,.test-actions span,.mic-test p { font-size:11px;color:#aeb4c2;line-height:1.45 }
.hint button { background:none;padding:4px;color:#91e6c1 }
.test-actions { margin-top:14px;gap:12px }
.test-actions span { flex:1;min-width:120px }
.test-actions button { background:#96e7c7;color:#122b22;border-radius:8px;font-size:12px;font-weight:650;padding:9px 12px }
.test-actions .active { background:#583038;color:#ffb6bc }
.mic-test p { margin:10px 0 0 }
.mic-test .error-message { color:#ff989f }
</style>
