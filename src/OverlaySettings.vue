<script setup lang="ts">
import {ref,watch,onBeforeUnmount,computed} from 'vue'
const props=defineProps<{user:string,visible:boolean,joined:boolean,room:string,mic:boolean,deaf:boolean,names:string[]}>()
const api=window.mediaSpike.overlay
const prefix='vibecord.overlay.'+props.user+'.'
const mode=ref<'off'|'auto'|'games'|'always'>('off')
const list=ref(localStorage.getItem(prefix+'games')??'')
const games=computed(()=>list.value.split(/[,;\n]/).map(s=>s.trim()).filter(Boolean).slice(0,32))
const editing=ref(false)
const corner=ref('tl')
const positions={tl:'Слева сверху',tr:'Справа сверху',bl:'Слева снизу',br:'Справа снизу'}
const saved=localStorage.getItem(prefix+'mode')
if(saved==='always'||saved==='auto'||saved==='games')mode.value=saved
const place=localStorage.getItem(prefix+'corner')
if(place&&Object.hasOwn(positions,place))corner.value=place
const kind=ref<Awaited<ReturnType<typeof api.kind>>>()
void api.kind().then(value=>kind.value=value)
const failed=ref(false)
const off=api.onError(value=>failed.value=value)
const preview=ref(false)
let timer:ReturnType<typeof setTimeout>
function togglePreview(){
  clearTimeout(timer)
  preview.value=!preview.value
  if(preview.value)timer=setTimeout(()=>preview.value=false,7000)
}
watch(()=>props.visible,value=>{if(!value)preview.value=false})
watch([mode,corner,list],()=>{
  localStorage.setItem(prefix+'games',list.value)
  localStorage.setItem(prefix+'mode',mode.value)
  localStorage.setItem(prefix+'corner',corner.value)
})
const payload=computed(()=>{
  const test=preview.value && props.visible
  if(!test && (!props.joined || mode.value==='off'))return null
  if(!test && mode.value==='games' && (!games.value.length||editing.value))return null
  return {mode:test?'preview' as const:mode.value as 'auto'|'always'|'games',corner:corner.value,
    games:mode.value==='games'&&!test?games.value:undefined,
    room:props.room||'Проверка оверлея',mic:props.mic,deaf:props.deaf,
    names:test&&!props.names.length?['Пример участника']:props.names}
})
watch(payload,data=>api.update(data),{immediate:true})
onBeforeUnmount(()=>{off();clearTimeout(timer);api.update(null)})
</script>
<template>
  <section>
    <h2>Игровой оверлей</h2>
    <p>Показывает голосовой канал, состояние микрофона и тех, кто сейчас говорит. Клики проходят в игру.</p>
    <label class="device-field">Когда показывать
      <select v-model="mode">
        <option value="off">Выключен</option>
        <option value="auto" :disabled="kind==='manual'">В полноэкранных приложениях</option>
        <option value="games" :disabled="kind==='manual'">Только выбранные игры</option>
        <option value="always">Всегда во время звонка</option>
      </select>
    </label>
    <label v-if="mode==='games'" class="device-field">
      {{kind==='windows'?'Имена файлов игр (.exe)':'Классы окон игр'}} через запятую
      <input v-model="list" class="text-input" maxlength="1024" :placeholder="kind==='windows'?'cs2.exe, dota2.exe':'steam_app_730, dota2'" @focus="editing=true" @blur="editing=false"/>
      <small>До 32 игр. Учитывается только активное окно. Полноэкранный режим не обязателен.</small>
    </label>
    <label class="device-field">Положение
      <select v-model="corner"><option v-for="(label,id) in positions" :key="id" :value="id">{{label}}</option></select>
    </label>
    <button class="prefs-test" @click="togglePreview">{{preview?'Скрыть пример':'Показать на 7 секунд'}}</button>
    <p v-if="failed && (preview || mode==='always')" class="note">Не удалось показать оверлей в этом окружении.</p>
    <p v-else-if="kind==='manual'||(failed&&(mode==='auto'||mode==='games'))" class="note">Определение полноэкранных окон недоступно. Выберите «Всегда во время звонка».</p>
    <p v-else-if="mode!=='games'">Автоматический режим реагирует и на игры, и на полноэкранное видео. Для игр лучше использовать безрамочный режим.</p>
    <p v-if="kind==='hyprland'||kind==='manual'">На Wayland положение и показ поверх игры зависят от оконного менеджера.</p>
    <p>При показе всего экрана зрители могут увидеть оверлей.</p>
  </section>
</template>
<style scoped>
.device-field {display:grid;gap:6px;margin:17px 0}
select {width:100%;padding:10px;border-radius:8px;background:#282c34;border:1px solid #404651;color:#f1f3f6}
p.note{color:#ffbd92}
</style>
