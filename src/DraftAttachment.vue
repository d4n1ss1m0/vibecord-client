<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import ChatImage from './ChatImage.vue'
import VoiceIcon from './VoiceIcon.vue'

// Parent keys each selected file separately, even for repeated clipboard names.
const props = defineProps<{ file:File, sending:boolean }>()
defineEmits<{ remove:[] }>()
const preview = ref('')
if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/i.test(props.file.type) ||
    /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(props.file.name)) {
  preview.value = URL.createObjectURL(props.file)
}
function release() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
}
onBeforeUnmount(release)
</script>

<template>
  <div class="draft-attachment" :title="file.name">
    <ChatImage v-if="preview" :src="preview" :alt="file.name" lazy @error="release"/>
    <div v-else class="draft-document"><VoiceIcon name="file"/><span>{{ file.name }}</span></div>
    <button v-if="!sending" class="remove-file" title="Убрать файл" :aria-label="'Убрать ' + file.name" @click="$emit('remove')">×</button>
  </div>
</template>

<style scoped>
.draft-attachment { position:relative; flex:none; width:112px; height:88px; border-radius:10px; background:#141519; overflow:hidden }
.draft-attachment :deep(.image-thumb),.draft-attachment :deep(.image-thumb img) { width:100%; height:100%; object-fit:cover }
.draft-document { height:100%; padding:10px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; color:#bfc4d0; background:#292b34 }
.draft-document span { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px }
.draft-attachment .remove-file { position:absolute; top:4px; right:4px; width:24px; height:24px; border-radius:50%; background:#101115dc; color:white; font:18px/1 system-ui; padding:0 }
.draft-attachment .remove-file:hover { background:#bc3349 }
</style>
