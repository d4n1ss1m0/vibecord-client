<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatChat } from './chatFormat'

const props = defineProps<{ text:string }>()
const emit = defineEmits<{ resize:[] }>()
const spans = computed(() => formatChat(props.text))
const preview = computed(() => spans.value.find(part => part.preview)?.href)
const show = ref(false)
const error = ref('')
async function open(href:string) {
  error.value = ''
  try { await window.mediaSpike.chat.openLink(href) }
  catch { error.value = 'Не удалось открыть ссылку. Скопируйте адрес в браузер.' }
}
</script>
<template>
  <p class="message-text"><template v-for="(part,i) in spans" :key="i"><a v-if="part.href" :href="part.href" :title="part.href" :class="part.style" @click.prevent="open(part.href)" @auxclick.prevent>{{ part.text }}</a><span v-else :class="[part.kind,part.style]">{{ part.text }}</span></template></p>
  <template v-if="preview">
    <img v-if="show" class="external-gif" referrerpolicy="no-referrer" :src="preview" alt="Изображение по ссылке" @load="emit('resize')" @error="show=false; error='Не удалось загрузить изображение'">
    <button v-else class="show-gif" :title="preview" @click="show=true; error=''">Показать изображение с внешнего сайта</button>
  </template>
  <small v-if="error" class="chat-alert" role="status">{{ error }}</small>
</template>
