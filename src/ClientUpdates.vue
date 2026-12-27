<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue'
defineProps<{compact?:boolean, joined:boolean, busy:boolean}>()
const state=ref<UpdateState>({current:'',phase:'idle'})
const dismissed=ref('')
const messages=computed(()=>({
  idle:'Проверяем обновления при запуске и каждые 6 часов.',
  unsupported:'Автообновление доступно в установленной версии Windows x64 и в Linux AppImage x64.',
  checking:'Проверяем обновления…',
  downloading:`Скачиваем VibeCord ${state.value.version} · ${state.value.percent}%`,
  unpublished:'Для этой системы обновления пока не опубликованы.',
  current:'Установлена последняя версия.',
  failed:'Не удалось получить обновление. Проверьте подключение и повторите попытку.',
  invalid:'Проверка подлинности обновления не пройдена. Установка отменена.',
  ready:`VibeCord ${state.value.version} готов к установке`,
  installing:'Устанавливаем обновление…',
  installFailed:'Не удалось установить обновление. Проверьте свободное место и права на папку приложения.'
}))
let unsubscribe:(()=>void)|undefined
async function command(action:'status'|'check'|'install'){
  try {state.value=await window.mediaSpike.updates.command(action)}
  catch {state.value={current:state.value.current,phase:'failed'}}
}
onMounted(()=>{
  if(!window.mediaSpike?.updates){state.value.phase='unsupported';return}
  unsubscribe=window.mediaSpike.updates.onState(value=>{state.value=value})
  void command('status')
})
onBeforeUnmount(()=>unsubscribe?.())
</script>

<template>
  <div v-if="compact && state.phase==='ready' && dismissed!==state.version" class="update-bar" role="status">
    <span>{{messages.ready}}.{{joined?' Завершите звонок для перезапуска.':''}}</span>
    <button v-if="!joined" :disabled="busy" @click="command('install')">Перезапустить и обновить</button>
    <button aria-label="Напомнить позже" @click="dismissed=state.version || ''">×</button>
  </div>
  <section v-else-if="!compact">
    <h2>Обновления</h2>
    <strong>VibeCord {{state.current}}</strong>
    <p role="status">{{messages[state.phase]}}</p>
    <progress v-if="state.phase==='downloading'" :value="state.percent" max="100" aria-label="Загрузка обновления"/>
    <template v-if="state.phase!=='unsupported'">
      <p>Новые версии скачиваются автоматически. Вы сами выбираете, когда перезапустить приложение.</p>
      <template v-if="state.phase==='ready'">
        <p v-if="joined">Завершите звонок перед установкой.</p>
        <button class="primary-button" :disabled="joined || busy" @click="command('install')">Перезапустить и обновить</button>
      </template>
      <button v-else class="primary-button" :disabled="['checking','downloading','installing'].includes(state.phase)" @click="command('check')">Проверить обновления</button>
    </template>
  </section>
</template>

<style scoped>
.update-bar {display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 14px;background:#213b35;color:#bef5de;font-size:13px}
.update-bar span {flex:1 1 160px}
.update-bar button {color:inherit;background:#ffffff0d;border-radius:6px;padding:6px 9px;font-weight:600}
.update-bar button:hover {background:#ffffff20}
progress {width:100%;accent-color:#91e4c4}
</style>
