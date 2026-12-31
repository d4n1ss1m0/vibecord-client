<script setup lang="ts">
import { ref, watch } from 'vue'
import { formatDuration } from './call-duration'

const props = defineProps<{ start?:number, count:number }>()
const label = ref('')
const firstSeen = performance.now()
watch(() => props.start, (start = firstSeen, _, cleanup) => {
  let timer: ReturnType<typeof setTimeout>
  function tick() {
    const elapsed = Math.max(0, performance.now() - start)
    label.value = formatDuration(elapsed)
    timer = setTimeout(tick, Math.ceil(1000 - elapsed % 1000))
  }
  tick()
  cleanup(() => clearTimeout(timer))
}, { immediate:true })
</script>
<template>
  <span class="call-duration" role="timer" :aria-label="'Длительность звонка ' + label"
    :title="'Длительность звонка · ' + label + ' · Участников: ' + count">{{ label }}</span>
</template>
<style scoped>
.call-duration { margin-left:auto; flex:none; color:#65da99; font:500 12px/1.2 ui-monospace,monospace; font-variant-numeric:tabular-nums }
</style>
