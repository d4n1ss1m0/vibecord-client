<script setup lang="ts">
import {onMounted, ref} from 'vue'

const enabled=ref(false), busy=ref(false), error=ref(''), unavailable=ref(false)
async function update(value?:boolean) {
  if (busy.value) return
  busy.value=true
  error.value=''
  try {
    enabled.value=await window.mediaSpike.autostart(value)
    if (value!==undefined && value!==enabled.value) error.value='Изменение не применилось. Проверьте VibeCord в разделе «Параметры → Приложения → Автозагрузка».'
  } catch(e) {
    const reason=String(e)
    if (reason.includes('external_autostart')) {
      unavailable.value=true
      error.value='Запись автозапуска создана вручную. Управляйте ей в настройках системы.'
    } else if (reason.includes('unsupported_autostart')) {
      unavailable.value=true
      error.value='Автозапуск доступен в установленном клиенте Windows и в Linux.'
    } else if (reason.includes('autostart_unavailable')) {
      error.value='Windows не разрешила сохранить автозапуск для текущего пользователя. Проверьте раздел «Параметры → Приложения → Автозагрузка». Права администратора обычно не нужны.'
    } else error.value='Не удалось прочитать или изменить настройку автозапуска. Проверьте её в системе.'
  } finally { busy.value=false }
}
function toggle(event:Event) {
  const input=event.target as HTMLInputElement
  const requested=input.checked
  input.checked=enabled.value
  void update(requested)
}
onMounted(()=>update())
</script>

<template>
  <section>
    <h2>Автозапуск</h2>
    <label class="prefs-toggle">
      <span>Запускать VibeCord при входе в систему<small>Приложение откроется в трее без показа главного окна.</small></span>
      <input type="checkbox" role="switch" :checked="enabled" :disabled="busy || unavailable" @change="toggle">
    </label>
    <p v-if="error" class="error-message" role="alert">{{error}}</p>
    <p>Настройка действует для текущего пользователя на этом компьютере. Чтобы полностью закрыть приложение, выберите «Выйти из VibeCord» в меню трея.</p>
  </section>
</template>
