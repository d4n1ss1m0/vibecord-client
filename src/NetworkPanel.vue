<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { RoomEvent, type Room } from 'livekit-client'
import VoiceIcon from './VoiceIcon.vue'
import { sample, type Snapshot } from './metrics'

const props = defineProps<{ room: Room, reconnecting: boolean }>()
const quality = ref(props.room.localParticipant.connectionQuality)
const labels = { excellent: 'Отличное', good: 'Хорошее', poor: 'Слабое', lost: 'Связь потеряна', unknown: 'Нет оценки' }
function refreshQuality() { quality.value = props.room.localParticipant.connectionQuality }
props.room.on(RoomEvent.ConnectionQualityChanged, refreshQuality)
const opened = ref(false)
const stats = shallowRef<Snapshot>()
const history = ref<number[]>([])
watch([opened, () => props.reconnecting], ([open, reconnecting], _, cleanup) => {
  stats.value = undefined
  history.value = []
  if (!open || reconnecting) return
  let stopped = false, timer: ReturnType<typeof setTimeout>
  async function poll() {
    const next = await sample(props.room, stats.value)
    if (stopped) return
    refreshQuality()
    stats.value = next
    history.value = [...history.value.slice(-29), next.ping ?? -1]
    timer = setTimeout(poll, 1000)
  }
  cleanup(() => { stopped = true; clearTimeout(timer) })
  void poll()
})
onBeforeUnmount(() => props.room.off(RoomEvent.ConnectionQualityChanged, refreshQuality))
function metric(value?: number, suffix = ' мс', digits = 0) {
  return value == null ? '—' : value.toFixed(digits) + suffix
}
function speed(value?: number) {
  return value != null && value >= 1000 ? metric(value / 1000, ' Мбит/с', 2) : metric(value, ' кбит/с', 1)
}
</script>
<template>
  <button class="net-trigger" popovertarget="network-info" title="Статистика соединения" aria-label="Статистика соединения" :data-quality="reconnecting ? 'lost' : quality"><VoiceIcon name="signal"/></button>
  <div id="network-info" popover="auto" @toggle="opened = ($event.target as HTMLElement).matches(':popover-open')">
    <header>Соединение <strong :data-quality="reconnecting ? 'lost' : quality">{{ reconnecting ? 'Переподключение' : labels[quality] }}</strong></header>
    <div class="latency"><div>Пинг до сервера<b>{{ metric(stats?.ping) }}</b></div>
      <div class="history" aria-hidden="true"><i v-for="(ms,index) in history" :key="index" :style="{height:ms < 0 ? '0' : Math.max(3, Math.min(100, ms/2))+'%',background:ms>150?'#ff8088':ms>80?'#ffc376':'#83deb0'}"/></div>
    </div>
    <dl>
      <dt>Джиттер</dt><dd>{{ metric(stats?.jitter) }}</dd>
      <dt>Потери на приёме</dt><dd>{{ stats?.loss == null ? '—' : stats.lost+' пак. · '+metric(stats.loss,'%',2) }}</dd>
      <dt>Потери на отправке</dt><dd>{{ metric(stats?.remoteLoss,'%',2) }}</dd>
      <dt>↓ Приём</dt><dd>{{ speed(stats?.incoming) }}</dd>
      <dt>↑ Отправка</dt><dd>{{ speed(stats?.outgoing) }}</dd>
      <dt>Транспорт</dt><dd>{{ stats?.route || '—' }}</dd>
      <template v-for="(video,index) in stats?.videos" :key="index"><dt>Видео</dt><dd>{{ video }}</dd></template>
    </dl>
    <p>Потери на приёме за время активных потоков, на отправке — худший из последних отчётов. Прочерк означает, что данных пока нет.</p>
  </div>
</template>
<style scoped>
.net-trigger { display:grid;place-items:center;background:transparent;border-radius:7px;padding:6px;margin:-6px }
.net-trigger:hover,.net-trigger:focus-visible { background:#ffffff14 }
[data-quality] { color:#83deb0 }
[data-quality=unknown] { color:#aab1bf }
[data-quality=poor] { color:#ffc376 }
[data-quality=lost] { color:#ff8088 }
#network-info { position:fixed;inset:auto auto 148px 10px;margin:0;width:306px;max-height:calc(100vh - 166px);overflow:auto;padding:16px;border:1px solid #3b3e46;border-radius:14px;background:#202127;color:#edf0f6;box-shadow:0 12px 34px #0008;font-size:13px;font-variant-numeric:tabular-nums }
header,.latency { display:flex;align-items:center;justify-content:space-between;font-weight:650 }
header strong { font-size:12px }
.latency { background:#17181e;border-radius:9px;padding:12px;margin:14px 0;color:#b8bdc9;font-size:11px;font-weight:500 }
b { display:block;font-size:22px;color:white }
.history { display:flex;gap:2px;align-items:end;justify-content:end;height:40px;width:120px;border-bottom:1px solid #373b44 }
i { width:2px;border-radius:2px }
dl { display:grid;grid-template-columns:1fr auto;gap:9px;color:#b8bdc9 }
dd { text-align:right;margin:0;color:#f0f3f8 }
p { border-top:1px solid #393b42;padding-top:10px;margin:0;font-size:11px;line-height:1.45;color:#a6abba }
</style>
