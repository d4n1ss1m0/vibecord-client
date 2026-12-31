<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'

const props = defineProps<{ src: string, alt: string, lazy?:boolean }>()
const emit = defineEmits<{ load:[event:Event], error:[], viewing:[active:boolean] }>()
const thumbnail = ref<HTMLImageElement>()
const dialog = ref<HTMLDialogElement>()
const picture = ref<HTMLImageElement>()
const visible = ref(false), failed = ref(false)
const ratio = ref(1), zoom = ref(1), x = ref(0), y = ref(0)
let drag: { id:number, startX:number, startY:number, x:number, y:number } | undefined
let moved = false

async function open() {
  const img = thumbnail.value
  if (!img?.naturalWidth || !img.naturalHeight) return
  ratio.value = img.naturalWidth / img.naturalHeight
  failed.value = moved = false
  reset()
  visible.value = true
  emit('viewing',true)
  await nextTick()
  dialog.value?.showModal()
}
function close() {
  visible.value = false
  emit('viewing',false)
}
watch(() => props.src, () => dialog.value?.close())
function reset() {
  zoom.value = 1
  x.value = y.value = 0
  drag = undefined
}
function pan(left:number,top:number) {
  const img = picture.value
  if (!img) return
  const dx = Math.max(0,(img.offsetWidth * zoom.value - innerWidth)/2)
  const dy = Math.max(0,(img.offsetHeight * zoom.value - innerHeight)/2)
  x.value = Math.max(-dx,Math.min(dx,left))
  y.value = Math.max(-dy,Math.min(dy,top))
}
function scale(value:number,event?:MouseEvent) {
  const next = Math.min(6,Math.max(1,value))
  if (next === 1) return reset()
  const factor = next / zoom.value
  const px = event ? event.clientX-innerWidth/2 : 0
  const py = event ? event.clientY-innerHeight/2 : 0
  zoom.value = next
  pan(px-(px-x.value)*factor,py-(py-y.value)*factor)
}
function click(event:MouseEvent) {
  if (moved && event.detail) return
  scale(zoom.value>1 ? 1 : 2.5,event.detail ? event : undefined)
}
function start(event:PointerEvent) {
  moved = false
  if (zoom.value===1 || event.button!==0) return
  picture.value?.setPointerCapture(event.pointerId)
  drag = {id:event.pointerId,startX:event.clientX,startY:event.clientY,x:x.value,y:y.value}
}
function move(event:PointerEvent) {
  if (!drag || event.pointerId!==drag.id) return
  const dx=event.clientX-drag.startX, dy=event.clientY-drag.startY
  if (!moved && Math.hypot(dx,dy)<4) return
  moved=true
  pan(drag.x+dx,drag.y+dy)
}
watch(visible,(active,_,cleanup)=>{
  if (!active) return
  window.addEventListener('resize',reset)
  cleanup(()=>window.removeEventListener('resize',reset))
})
</script>
<template>
  <button type="button" class="image-thumb" aria-haspopup="dialog" :aria-label="'Открыть изображение · '+alt" @click="open">
    <img ref="thumbnail" :loading="lazy ? 'lazy' : 'eager'" referrerpolicy="no-referrer" :src="src" :alt="alt" @load="emit('load',$event)" @error="emit('error')">
  </button>
  <Teleport v-if="visible" to="body">
    <dialog ref="dialog" class="image-viewer" aria-label="Просмотр изображения" @close="close" @click.self="dialog?.close()"
      @wheel.prevent="scale(zoom*($event.deltaY<0 ? 1.2 : 1/1.2),$event)">
      <p v-if="failed" role="alert">Не удалось открыть изображение</p>
      <img v-else ref="picture" :src="src" :alt="alt" referrerpolicy="no-referrer" draggable="false"
        :style="{width:'min(94vw, calc((100vh - 112px) * '+ratio+'))',transform:'translate('+x+'px,'+y+'px) scale('+zoom+')'}"
        :class="{ enlarged: zoom>1 }" @error="failed=true" @click="click"
        @pointerdown="start" @pointermove="move" @lostpointercapture="drag=undefined">
      <button type="button" class="dismiss" aria-label="Закрыть изображение" title="Закрыть (Esc)" @click="dialog?.close()">×</button>
      <div v-if="!failed" class="zoom-tools">
        <button type="button" aria-label="Уменьшить" :disabled="zoom<=1" @click="scale(zoom/1.5)">−</button>
        <button type="button" title="Вписать в окно" aria-label="Сбросить масштаб" @click="reset">{{ Math.round(zoom*100) }}%</button>
        <button type="button" aria-label="Увеличить" :disabled="zoom>=6" @click="scale(zoom*1.5)">+</button>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.image-thumb { display:block; padding:0; background:transparent; width:fit-content; max-width:100%; cursor:zoom-in; border-radius:8px }
.image-thumb img { display:block; max-width:100%; max-height:320px; border-radius:inherit }
.image-viewer { position:fixed; inset:0; margin:0; padding:0; border:0; width:100vw; height:100vh; max-width:none; max-height:none; overflow:hidden; background:transparent; color:white; user-select:none }
.image-viewer[open] { display:grid; place-items:center }
.image-viewer::backdrop { background:#06070bed }
.image-viewer img { display:block; cursor:zoom-in; touch-action:none }
.image-viewer .enlarged { cursor:zoom-out }
.image-viewer .enlarged:active { cursor:grabbing }
.dismiss,.zoom-tools { position:absolute; border:1px solid #ffffff24; background:#1b1d24ec; border-radius:12px; box-shadow:0 3px 12px #0005 }
.dismiss { right:14px; top:14px; width:38px; height:38px; font-size:24px }
.zoom-tools { display:flex; bottom:10px; left:50%; transform:translateX(-50%); padding:3px }
.zoom-tools button { width:36px; height:34px; background:transparent; border-radius:8px; font-size:21px }
.zoom-tools button:nth-child(2) { width:60px; font:600 13px system-ui; font-variant-numeric:tabular-nums }
.image-viewer button:enabled:hover { background:#373b45 }
</style>
