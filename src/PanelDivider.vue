<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = defineProps<{side:'left'|'right'}>()
const handle = ref<HTMLElement>()
const storage = 'vibecord.panel.' + props.side
const direction = props.side === 'left' ? 1 : -1
let drag: {id:number, x:number, width:number} | undefined

function resize(width?:number) {
  const panel = handle.value!.parentElement!
  const shell = panel.parentElement!
  const property = '--' + props.side + '-size'
  if (width === undefined) shell.style.removeProperty(property)
  else shell.style.setProperty(property, Math.round(Math.max(190, Math.min(440, width))) + 'px')
}
onMounted(() => {
  const saved = Number(localStorage.getItem(storage))
  if (saved >= 190 && saved <= 440) resize(saved)
})
function start(event:PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  const el = handle.value!
  el.setPointerCapture(event.pointerId)
  drag = {id:event.pointerId,x:event.clientX,width:el.parentElement!.offsetWidth}
}
function move(event:PointerEvent) {
  if (drag?.id === event.pointerId) resize(drag.width + direction * (event.clientX - drag.x))
}
function save() {
  localStorage.setItem(storage, String(handle.value!.parentElement!.offsetWidth))
}
function end(event:PointerEvent) {
  if (drag?.id !== event.pointerId) return
  if (event.clientX !== drag.x) save()
  drag = undefined
}
function reset() {
  localStorage.removeItem(storage)
  resize()
}
function step(delta:number) {
  resize(handle.value!.parentElement!.offsetWidth + direction * delta)
  save()
}
</script>
<template>
  <div ref="handle" class="divider" :class="side" role="separator" aria-orientation="vertical" tabindex="0"
    :aria-label="side==='left'?'Ширина навигации':'Ширина списка участников'"
    title="Перетащите для изменения ширины · Двойной щелчок для сброса"
    @pointerdown="start" @pointermove="move" @pointerup="end" @lostpointercapture="drag=undefined"
    @dblclick="reset" @keydown.left.prevent="step(-12)" @keydown.right.prevent="step(12)" @keydown.enter.prevent="reset"/>
</template>
<style scoped>
.divider { position:absolute; inset-block:0; width:8px; z-index:4; cursor:col-resize; touch-action:none; user-select:none }
.left { right:-4px }
.right { left:-4px }
.divider::after { content:''; position:absolute; inset:0 3px; background:#83e5bb; opacity:0; transition:opacity .15s }
.divider:is(:hover,:active,:focus-visible)::after { opacity:.8 }
</style>
