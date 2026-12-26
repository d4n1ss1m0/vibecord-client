<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, onBeforeUnmount } from 'vue'
import { crop, jpeg, type Profile, type ProfileEdit } from './profiles'
import type { Member } from './chat'

const props=defineProps<{user:Member}>()
const emit=defineEmits<{saved:[profile:Profile]}>()
const original=ref<Profile>()
const draft=ref<ProfileEdit>({nickname:props.user.nickname,signature:'',version:0})
const busy=ref(false), error=ref(''), saved=ref(false)
const target=ref<'avatar'|'banner'>('avatar')
const picker=ref<HTMLInputElement>()
const source=shallowRef<ImageBitmap>()
const x=ref(.5),y=ref(.5)
const dirty=computed(()=>original.value && (draft.value.nickname!==original.value.nickname ||
  draft.value.signature!==original.value.signature || draft.value.avatar!==undefined || draft.value.banner!==undefined))
const avatar=computed(()=>draft.value.avatar ?? original.value?.avatar)
const banner=computed(()=>draft.value.banner ?? original.value?.banner)
let disposed=false
function reset(p:Profile) {
  original.value=p
  draft.value={nickname:p.nickname,signature:p.signature,version:p.version}
  source.value?.close()
  source.value=undefined
  error.value=''
  saved.value=false
}
async function load() {
  busy.value=true
  try { reset(await window.mediaSpike.profile.get(props.user.id)) }
  catch(e) { error.value=String(e).includes('404')?'Для профилей требуется обновление сервера VibeCord.':'Не удалось загрузить профиль.' }
  finally {busy.value=false}
}
onMounted(load)
onBeforeUnmount(()=>{disposed=true;source.value?.close()})
function choose(kind:'avatar'|'banner') {
  target.value=kind
  picker.value?.click()
}
async function select() {
  const file=picker.value?.files?.[0]
  if (!file || busy.value) return
  picker.value!.value=''
  busy.value=true
  error.value=''
  saved.value=false
  try {
    if (!['image/jpeg','image/webp','image/png'].includes(file.type) || file.size>10*1024*1024) throw Error()
    const img=await createImageBitmap(file)
    if (disposed || img.width*img.height>32000000) {img.close();throw Error()}
    source.value?.close()
    source.value=img
    x.value=y.value=.5
    render()
  } catch {error.value='Выберите PNG, JPEG или WebP до 10 МБ и 32 мегапикселей.'}
  finally {busy.value=false}
}
function render() {
  const img=source.value
  if(!img)return
  const canvas=document.createElement('canvas')
  const w=canvas.width=target.value==='avatar'?256:900
  const h=canvas.height=target.value==='avatar'?256:225
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#353848'
  ctx.fillRect(0,0,w,h)
  ctx.drawImage(img,...crop(img.width,img.height,w,h,x.value,y.value),0,0,w,h)
  draft.value[target.value]=canvas.toDataURL('image/jpeg',.9).split(',')[1]
}
function remove(kind:'avatar'|'banner') {
  draft.value[kind]=''
  if (target.value===kind) {source.value?.close(); source.value=undefined}
}
async function save() {
  if(!dirty.value || busy.value || !draft.value.nickname.trim())return
  busy.value=true
  error.value=''
  try {
    const p=await window.mediaSpike.profile.save({...draft.value,nickname:draft.value.nickname.trim()})
    if(disposed)return
    reset(p)
    emit('saved',p)
    saved.value=true
  } catch(e) {
    const msg=String(e)
    error.value=msg.includes('409')?'Профиль изменён на другом устройстве. Загрузите его заново.':
      msg.includes('413')?'Сервер отклонил размер картинки. Проверьте лимит Nginx.':
      msg.includes('429')?'Слишком много изменений. Повторите позже.':'Не удалось сохранить профиль. Проверьте подключение и данные.'
  } finally {busy.value=false}
}
</script>
<template>
  <section class="editor">
    <h2>Мой профиль</h2>
    <input ref="picker" hidden type="file" accept="image/png,image/jpeg,image/webp" @change="select">
    <form @submit.prevent="save">
      <fieldset :disabled="busy || !original">
        <div class="preview">
          <div class="cover">
            <img v-if="banner" :src="jpeg(banner)" alt="">
            <button type="button" @click="choose('banner')">{{ banner?'Изменить':'Добавить' }} баннер</button>
          </div>
          <div class="identity">
            <button type="button" class="photo" aria-label="Изменить аватар" @click="choose('avatar')">
              <img v-if="avatar" :src="jpeg(avatar)" alt="">
              <template v-else>{{ Array.from(draft.nickname.trim())[0]?.toUpperCase() || '?' }}</template>
            </button>
            <div><strong>{{ draft.nickname.trim() || user.nickname }} <span v-if="user.role==='admin'" class="developer-badge" title="Глобальный администратор VibeCord">Developer</span></strong><small>@{{ user.username }}</small></div>
          </div>
          <p v-if="draft.signature.trim()">{{ draft.signature }}</p>
        </div>
        <div class="actions">
          <button type="button" @click="choose('avatar')">{{avatar?'Изменить':'Добавить'}} аватар</button>
          <button v-if="avatar" type="button" @click="remove('avatar')">Убрать аватар</button>
          <button v-if="banner" type="button" @click="remove('banner')">Убрать баннер</button>
        </div>
        <label v-if="source && source.width/source.height!==(target==='avatar'?1:4)" class="offset">
          Кадрирование {{target==='avatar'?'аватара':'баннера'}}
          <input v-if="source.width/source.height>(target==='avatar'?1:4)" v-model.number="x" type="range" min="0" max="1" step=".01" @input="render">
          <input v-else v-model.number="y" type="range" min="0" max="1" step=".01" @input="render">
        </label>
        <label>Отображаемое имя<input v-model="draft.nickname" class="text-input" maxlength="48" required></label>
        <label>Подпись <span>{{draft.signature.length}} / 128</span><input class="text-input" v-model="draft.signature" maxlength="128" placeholder="Например, сегодня в игре до полуночи"></label>
      </fieldset>
      <p v-if="error" class="error-message" role="alert">{{error}}</p>
      <footer>
        <small v-if="saved && !dirty" role="status">Изменения сохранены</small>
        <button v-if="error" type="button" :disabled="busy" @click="load">Загрузить заново</button>
        <button v-else-if="dirty && original" type="button" :disabled="busy" @click="reset(original)">Отменить</button>
        <button class="primary-button" :disabled="busy || !dirty || !draft.nickname.trim()">Сохранить</button>
      </footer>
    </form>
  </section>
</template>
<style scoped>
.editor h2 {margin-bottom:14px}
fieldset {border:0; padding:0; margin:0; min-width:0; display:grid; gap:12px}
.preview {border-radius:14px; background:#24262e; overflow:hidden; overflow-wrap:anywhere}
.cover {position:relative; aspect-ratio:4; background:linear-gradient(115deg,#388873,#34466c)}
img {width:100%; height:100%; object-fit:cover; display:block}
.cover button {position:absolute; right:10px; top:10px; background:#10141bbb; color:white}
button {border-radius:8px; padding:7px 11px; font-size:12px; background:#32343f}
button:hover:not(:disabled) {filter:brightness(1.16)}
.identity {display:flex; align-items:center; gap:12px; padding:8px 16px 12px}
.identity strong {font-size:16px}
.identity small {margin:0}
.photo {position:relative; flex:none; margin-top:-39px; width:78px; height:78px; border-radius:50%; overflow:hidden; background:#91e3bf; color:#183e30; padding:0; border:4px solid #24262e; font:bold 28px system-ui}
.preview p {margin:0; padding:0 16px 12px; color:#d5d9e3; font-size:13px}
.actions,footer,.offset {display:flex; gap:8px; align-items:center; flex-wrap:wrap}
.actions button {padding:4px 0; margin-right:12px; background:none; color:#a0e9ce}
.actions button+button {color:#b7bac7}
label {font-size:13px}
label span {float:right; color:#9a9eae; font-size:12px}
.text-input {display:block; margin-top:5px; width:100%; padding:9px 12px}
.offset input {flex:1; accent-color:#87d9b8}
footer {justify-content:flex-end; margin-top:14px}
footer small {margin-right:auto; color:#a0e9ce}
.primary-button {width:auto; justify-content:center; height:36px; background:#94e4bf;color:#18342a; padding:10px 18px}
</style>
