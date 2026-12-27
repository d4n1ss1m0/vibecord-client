<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Community, Member } from './chat'
import { crop, jpeg } from './profiles'
import VoiceIcon from './VoiceIcon.vue'
import AvatarFace from './AvatarFace.vue'

const props=defineProps<{mainMenu:boolean, directUnread:number, servers:Community[], current:Community, people:Member[], muted:string[], unread:Map<string,number>, voice?:string}>()
const emit=defineEmits<{home:[],select:[id:string],changed:[id?:string],mute:[id:string],accountInvite:[]}>()
const api=window.mediaSpike.servers
const dialog=ref<HTMLDialogElement>()
const page=ref<'create'|'join'|'manage'>('create')
const busy=ref(false), error=ref(''), code=ref(''), copied=ref(false)
const name=ref(''), version=ref(0)
const icon=ref<string>(), banner=ref<string>()
const art=ref<Record<string,{version:number,icon:string|null,banner:string|null}>>({})
const manageable=computed(()=>props.current.role!=='member')
const members=computed(()=>props.people.filter(p=>Object.hasOwn(props.current.members,p.id)))
const roles={owner:'Владелец',admin:'Администратор',member:'Участник'}
watch(()=>props.servers, async list=>{
  for(const s of list){
    if(!s.art){delete art.value[s.id];continue}
    if(art.value[s.id]?.version===s.version)continue
    try {
      const images=await api.art(s.id)
      if(props.servers.some(item=>item.id===s.id&&item.version===s.version))art.value[s.id]={version:s.version,...images}
    } catch { /* Retry on the next channel sync. */ }
  }
},{immediate:true})
function open(next:typeof page.value){
  page.value=next
  name.value=next==='manage'?props.current.name:''
  version.value=props.current.version
  icon.value=banner.value=undefined
  code.value=error.value=''
  copied.value=false
  if(!dialog.value?.open)dialog.value?.showModal()
}
defineExpose({manage:()=>open('manage'),art})
watch(()=>props.current.id,()=>dialog.value?.close())
async function run(action:()=>Promise<void>){
  if(busy.value)return
  busy.value=true
  error.value=''
  try{await action()}catch(e){
    const reason=String(e)
    error.value=reason.includes('invalid_invite')?'Код истёк, уже использован или ты уже на сервере.':
      reason.includes('409')?'Сервер изменился. Открой настройки заново.':
      reason.includes('429')?'Слишком много попыток. Попробуй позже.':
      reason.includes('403')?'Недостаточно прав.':reason.includes('image')?'Выбери PNG, JPEG или WebP до 10 МБ.':'Не удалось выполнить действие. Проверь подключение.'
  }finally{busy.value=false}
}
function submit(){
  void run(async()=>{
    if(page.value==='manage'){
      await api.update(props.current.id,{name:name.value,version:version.value,icon:icon.value,banner:banner.value})
      emit('changed')
    }else{
      const result=page.value==='create'?await api.create(name.value):await api.join(code.value.trim())
      emit('changed',result.id)
    }
    dialog.value?.close()
  })
}
function invite(){
  void run(async()=>{code.value=(await api.invite(props.current.id)).code;copied.value=false})
}
async function copyCode(){
  try{await navigator.clipboard.writeText(code.value);copied.value=true}
  catch{error.value='Выдели код и скопируй его вручную.'}
}
function toggleAdmin(id:string){
  void run(async()=>{
    await api.admin(props.current.id,id,props.current.members[id]!=='admin')
    emit('changed')
  })
}
function picture(event:Event,wide:boolean){
  const input=event.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(!file)return
  void run(async()=>{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('image')
    const img=await createImageBitmap(file)
    try{
      if(img.width*img.height>32000000)throw Error('image')
      const canvas=document.createElement('canvas')
      const w=canvas.width=wide?900:256, h=canvas.height=wide?225:256
      canvas.getContext('2d')!.drawImage(img,...crop(img.width,img.height,w,h,.5,.5),0,0,w,h)
      const data=canvas.toDataURL('image/jpeg',.9).split(',')[1]
      if(wide)banner.value=data
      else icon.value=data
    }finally{img.close()}
  })
}
const iconPreview=computed(()=>icon.value??art.value[props.current.id]?.icon)
const bannerPreview=computed(()=>banner.value??art.value[props.current.id]?.banner)
</script>
<template>
  <nav class="server-rail" aria-label="Серверы">
    <button class="server-tile" :aria-current="mainMenu" title="Главное меню · Личные сообщения" aria-label="Главное меню · Личные сообщения" @click="emit('home')">
      <VoiceIcon name="home"/><b v-if="directUnread">{{ directUnread > 99 ? '99+' : directUnread }}</b>
    </button>
    <hr>
    <template v-for="s in servers" :key="s.id">
      <button class="server-tile" :aria-label="s.name" :aria-current="!mainMenu && s.id===current.id" :title="s.name+(voice===s.id?' · В голосе':'')" @click="emit('select',s.id)">
        <img v-if="art[s.id]?.icon" :src="jpeg(art[s.id].icon!)" alt="">
        <span v-else>{{ Array.from(s.name)[0].toUpperCase() }}</span>
        <i v-if="voice===s.id"></i>
        <b v-if="unread.get(s.id)" :class="{muted:muted.includes(s.id)}">{{ Math.min(99,unread.get(s.id)!) }}</b>
      </button>
    </template>
    <button class="server-tile add" title="Создать сервер или вступить" aria-label="Добавить сервер" @click="open('create')">+</button>
  </nav>
  <dialog ref="dialog" class="server-dialog" aria-label="Управление сервером" @cancel="busy && $event.preventDefault()" @click.self="!busy && dialog?.close()">
    <form @submit.prevent="submit">
      <header><h2>{{ page==='manage'?current.name:'Добавить сервер' }}</h2><button type="button" aria-label="Закрыть" :disabled="busy" @click="dialog?.close()">×</button></header>
      <div v-if="page!=='manage'" class="tabs">
        <button type="button" :disabled="busy" :aria-pressed="page==='create'" @click="open('create')">Создать</button>
        <button type="button" :disabled="busy" :aria-pressed="page==='join'" @click="open('join')">По приглашению</button>
      </div>
      <template v-if="page==='manage'">
        <div class="art"><img v-if="bannerPreview" :src="jpeg(bannerPreview)" alt=""><div><img v-if="iconPreview" :src="jpeg(iconPreview)" alt=""><template v-else>{{ Array.from(current.name)[0] }}</template></div></div>
        <div v-if="manageable" class="pictures">
          <label>Иконка<input hidden type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="picture($event,false)"></label>
          <button v-if="iconPreview" type="button" aria-label="Убрать иконку" @click="icon=''">×</button>
          <label>Баннер<input hidden type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="picture($event,true)"></label>
          <button v-if="bannerPreview" type="button" aria-label="Убрать баннер" @click="banner=''">×</button>
        </div>
      </template>
      <template v-if="page==='join'">
        <p>Попроси владельца или администратора прислать одноразовый код сервера.</p>
        <label>Код сервера<input v-model.trim="code" class="text-input" required maxlength="32" autocomplete="off" placeholder="Вставь код приглашения"></label>
      </template>
      <template v-else-if="page==='create'||manageable">
        <label>Название сервера<input v-model="name" class="text-input" required maxlength="48" placeholder="Например, Вечерняя смена"></label>
        <p v-if="page==='create'">Сервер будет приватным. В нём сразу появятся текстовый и голосовой каналы.</p>
      </template>
      <button v-if="page!=='manage'||manageable" class="save" :disabled="busy||(page==='join'?!code:!name.trim())">{{ page==='create'?'Создать сервер':page==='join'?'Вступить':'Сохранить изменения' }}</button>
      <template v-if="page==='manage'">
        <label class="row"><input type="checkbox" :checked="!muted.includes(current.id)" @change="emit('mute',current.id)">Уведомления этого сервера</label>
        <template v-if="manageable">
          <button v-if="current.id==='home'" type="button" @click="dialog?.close();emit('accountInvite')">Пригласить в VibeCord</button>
          <template v-else>
            <button type="button" :disabled="busy" @click="invite">Создать код приглашения</button>
            <p>Для одного зарегистрированного пользователя. Действует 24 часа.</p>
            <div v-if="code" class="row"><input class="text-input" aria-label="Код приглашения" readonly :value="code" @focus="($event.target as HTMLInputElement).select()"><button type="button" @click="copyCode">{{ copied?'Готово':'Копировать' }}</button></div>
          </template>
        </template>
        <h3>Участники · {{ members.length }}</h3>
        <div v-for="p in members" :key="p.id" class="row">
          <div class="avatar"><AvatarFace :id="p.id" :name="p.nickname"/></div>
          <span>{{ p.nickname }}<small>@{{ p.username }}</small></span>
          <button v-if="current.id!=='home' && current.role==='owner' && current.members[p.id]!=='owner'" type="button" :disabled="busy" @click="toggleAdmin(p.id)">{{ current.members[p.id]==='admin'?'Снять права':'Назначить админом' }}</button>
          <small v-else>{{ roles[current.members[p.id]] }}</small>
        </div>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
    </form>
  </dialog>
</template>
<style scoped>
.server-rail{display:flex;flex-direction:column;align-items:center;gap:10px;padding:12px 0;overflow:auto;background:#111216;border-right:1px solid #25262d;scrollbar-width:none}
.server-tile{position:relative;display:grid;place-items:center;flex:none;width:40px;height:40px;padding:0;border-radius:15px;background:#282c36;color:#d4deed;font:700 16px system-ui;transition:background .15s,border-radius .15s}
.server-tile[aria-current=true],.server-tile:hover{border-radius:11px;color:#112a23;background:#93e5c4}
.server-tile[aria-current=true]::before{content:'';position:absolute;left:-10px;height:22px;border-radius:3px;width:4px;background:#baf9e0}
.server-tile img,.art img{width:100%;height:100%;object-fit:cover;border-radius:inherit}
.server-tile b,.server-tile i{position:absolute;bottom:-4px;right:-5px;padding:1px 5px;background:#e34c62;border:2px solid #111216;border-radius:12px;color:white;font-size:10px}
.server-tile b.muted{background:#565965}
.server-tile i{right:auto;left:-3px;background:#74e5af;width:12px;height:12px;padding:0}
hr{margin:0;width:30px;border:0;border-top:2px solid #2c2f38}
.add{color:#86e1bd;font-size:24px;font-weight:400}
.server-dialog{width:min(416px,94vw);max-height:88vh;padding:0;background:#1e2027;border:1px solid #393d47;border-radius:17px;color:#eef1f7;box-shadow:0 20px 70px #0008}
.server-dialog::backdrop{background:#06080caa}
form{padding:20px;display:grid;gap:14px;font-size:13px}
header,.tabs,.row,.pictures{display:flex;align-items:center;gap:8px}
header,.row{justify-content:space-between}
h2,h3,p{margin:0;overflow-wrap:anywhere}
h2{font-size:19px}
h3{font-size:13px;border-top:1px solid #ffffff14;padding-top:14px}
p,small{color:#adb3c1;line-height:1.55}
p[role=alert]{color:#ff949c}
form button,.pictures label{border-radius:8px;background:#30333d;color:#eef0f5;padding:9px 12px;font-weight:600;cursor:pointer}
form button:hover,.pictures label:hover{background:#414551}
.tabs button{flex:1}
button.save,button[aria-pressed=true]{background:#98e6c6;color:#10271e}
input.text-input{margin-top:7px;min-width:0;width:100%}
.row input{margin:0;accent-color:#8ae5bd}
.row span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row small{display:block}
label.row{justify-content:flex-start}
.art{position:relative;aspect-ratio:4;background:linear-gradient(120deg,#34685e,#414665);border-radius:10px}
.art>img{position:absolute;inset:0}
.art div{display:grid;place-items:center;position:absolute;left:12px;bottom:10px;width:52px;height:52px;border-radius:17px;border:3px solid #22262d;background:#94e7c7;color:#163328;font-size:22px;font-weight:700}
</style>
