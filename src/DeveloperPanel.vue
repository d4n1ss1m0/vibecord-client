<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue'
import {developerError, type Dashboard, type Command} from './developer'
import VoiceIcon from './VoiceIcon.vue'

defineProps<{me:string}>()
const emit=defineEmits<{changed:[]}>()
const api=window.mediaSpike.developer
const tabs={overview:'Обзор',users:'Аккаунты',servers:'Серверы',notice:'Объявление'}
const tab=ref<keyof typeof tabs>('overview')
const data=ref<Dashboard>()
const loading=ref(false), busy=ref(false), error=ref(''), success=ref('')
const query=ref(''), selected=ref(''), invite=ref(''), draft=ref(''), version=ref(0)
const updated=ref('')
const stamp=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'})
const accounts=computed(()=>data.value?.users.filter(u=>(u.nickname+' @'+u.username).toLowerCase().includes(query.value.trim().toLowerCase())))
const target=computed(()=>data.value?.users.find(u=>u.id===selected.value))
const actions={password:'Сменить пароль',suspend:'Заблокировать',resume:'Разблокировать',revoke:'Завершить сеансы',unlock:'Сбросить таймер входа',announce:'Опубликовать'}
const pending=ref<keyof typeof actions>()
const session=ref(''), password=ref(''), repeat=ref(''), confirm=ref('')
const confidential=computed(()=>['suspend','resume','password'].includes(pending.value || ''))
const title=computed(()=>{
  if(pending.value==='announce' && !draft.value.trim())return 'Снять объявление'
  if(pending.value==='revoke' && session.value)return 'Завершить сеанс'
  return pending.value ? actions[pending.value] : ''
})
const bytes=(n:number)=>n>=1073741824?(n/1073741824).toFixed(2)+' ГБ':(n/1048576).toFixed(1)+' МБ'
let timer:ReturnType<typeof setInterval>
let disposed=false
async function refresh(reload=false){
  if(loading.value || disposed)return
  loading.value=true
  error.value=''
  try{
    const result=await api.overview()
    if(disposed)return
    if(reload || !data.value || draft.value===data.value.announcement.body){
      draft.value=result.announcement.body
      version.value=result.announcement.version
    }
    data.value=result
    updated.value=new Date().toLocaleTimeString('ru-RU')
  }catch(e){error.value=developerError(e)}
  finally{loading.value=false}
}
function cancel(){
  pending.value=undefined
  session.value=password.value=repeat.value=confirm.value=''
  error.value=success.value=''
}
function change(next:keyof typeof tabs){
  cancel()
  selected.value=invite.value=''
  tab.value=next
}
function ask(action:keyof typeof actions,id=''){
  cancel()
  pending.value=action
  session.value=id
}
async function submit(){
  const action=pending.value
  if(!action || busy.value || loading.value)return
  if(action==='password' && (password.value!==repeat.value || [...password.value].length<12)){
    error.value='Пароли должны совпадать и содержать не менее 12 символов.'
    return
  }
  let command:Command
  const user=selected.value
  if(action==='announce') command={action,body:draft.value.trim(),version:version.value}
  else if(action==='revoke'||action==='unlock')command={action,user,session:session.value||undefined}
  else command={action,user,confirm:confirm.value,password:action==='password'?password.value:undefined}
  busy.value=true
  error.value=''
  try{
    await api.action(command)
    if(disposed)return
    cancel()
    success.value=action==='password'?'Пароль изменён. Сеансы завершены, таймер входа сброшен.':'Изменения сохранены.'
    if(action==='announce')emit('changed')
    await refresh(action==='announce')
  }catch(e){
    if(String(e).includes('HTTP 409')){
      cancel()
      await refresh()
    }
    error.value=developerError(e)
  }finally{busy.value=false;confirm.value=''}
}
async function createInvite(){
  busy.value=true
  error.value=''
  try{
    invite.value=(await window.mediaSpike.auth.invite()).invite_code
    await refresh()
  }catch(e){error.value=developerError(e)}
  finally{busy.value=false}
}
onMounted(()=>{
  void refresh()
  timer=setInterval(()=>{if(tab.value==='overview' && !busy.value && !invite.value)void refresh()},15000)
})
onBeforeUnmount(()=>{disposed=true;clearInterval(timer);cancel();invite.value=''})
</script>

<template>
  <section class="developer-panel">
    <header class="line"><h2>Developer</h2><button class="reload" :disabled="loading || busy || !!pending" @click="refresh()">{{loading?'Загрузка…':'Обновить'}}</button></header>
    <div class="tabs">
      <button v-for="(label,key) in tabs" :key="key" :aria-pressed="tab===key" :disabled="busy" @click="change(key)">{{label}}</button>
    </div>
    <p v-if="error" class="error-message" role="alert">{{error}}</p>
    <p v-if="success" class="success" role="status">{{success}}</p>
    <template v-if="data">
      <template v-if="tab==='overview'">
        <div class="stats">
          <div><VoiceIcon name="members"/>В сети<strong>{{data.activity.online}} <small>из {{data.users.length}}</small></strong></div>
          <div><VoiceIcon name="headphones"/>В голосе<strong>{{data.activity.voice}}</strong></div>
          <div><VoiceIcon name="screen"/>В эфире<strong>{{data.activity.streams}}</strong></div>
        </div>
        <p>Активность за 45 секунд без невидимых пользователей · {{updated}}</p>
        <h3>Хранилище</h3>
        <div class="box">
          <div class="line">Вложения <b>{{bytes(data.attachments)}} из {{bytes(data.quota)}}</b></div>
          <progress :value="data.attachments" :max="data.quota" aria-label="Заполнение хранилища"/>
          <div class="line"><small>База данных · {{bytes(data.database)}}</small><small>{{data.free===null?'Вложения отключены':'На диске свободно '+bytes(data.free)}}</small></div>
        </div>
        <div class="line counts"><span>Серверов · {{data.servers.length}}</span><span>Сообщений · {{data.messages}}</span><span>Приглашений · {{data.invites}}</span></div>
        <h3>Регистрация</h3>
        <div class="line" v-if="!invite"><p>Одноразовый код для нового аккаунта</p><button :disabled="busy || loading" @click="createInvite">Создать приглашение</button></div>
        <div v-else class="line"><input readonly aria-label="Код приглашения" :value="invite" @focus="($event.target as HTMLInputElement).select()"><button @click="invite=''">Скрыть</button></div>
      </template>
      <template v-else-if="tab==='servers'">
        <div v-for="s in data.servers" :key="s.id" class="row">
          <div><b>{{s.name}}</b><small>{{s.owner?'Владелец · @'+s.owner:'Общий сервер'}}</small></div>
          <span>Участников · {{s.members}}</span><span>Каналов · {{s.channels}}</span>
        </div>
      </template>
      <template v-else-if="tab==='users' && !target">
        <input v-model="query" type="search" placeholder="Ник или @логин" aria-label="Найти аккаунт">
        <button v-for="u in accounts" :key="u.id" class="row" @click="cancel();selected=u.id">
          <div><b>{{u.nickname}}</b><small>@{{u.username}}</small></div>
          <span v-if="u.role==='admin'" class="badge">Developer</span>
          <span v-else-if="u.suspended" class="danger">Заблокирован</span>
          <span v-else-if="u.limited_until" class="danger">Таймер входа</span>
          <span>Сеансов · {{u.sessions.length}}　›</span>
        </button>
        <p v-if="!accounts?.length">Аккаунт не найден</p>
      </template>
      <template v-else-if="tab==='users' && target">
        <button class="back" :disabled="busy" @click="change('users')">‹ Все аккаунты</button>
        <h4>{{target.nickname}} <span>@{{target.username}}</span></h4>
        <p>Регистрация · {{stamp.format(new Date(target.created_at))}}{{target.suspended?' · Заблокирован':''}}</p>
        <p v-if="target.limited_until" class="danger">Ограничение входа до {{stamp.format(new Date(target.limited_until))}}</p>
        <template v-if="!pending">
          <div class="actions" v-if="target.role!=='admin'">
            <button @click="ask('password')">Сменить пароль</button>
            <button @click="ask('unlock')">Сбросить таймер входа</button>
            <button class="danger" @click="ask(target.suspended?'resume':'suspend')">{{target.suspended?'Разблокировать':'Заблокировать'}}</button>
          </div>
          <h3>Действующие сеансы</h3>
          <p v-if="!target.sessions.length">Нет активных сеансов</p>
          <div v-for="s in target.sessions" :key="s.id" class="row">
            <div>Вход · {{stamp.format(new Date(s.created_at))}}<small>До {{stamp.format(new Date(s.expires_at))}}</small></div>
            <span v-if="s.current" class="badge">Этот сеанс</span>
            <button v-else-if="target.role!=='admin'||me===target.id" @click="ask('revoke',s.id)">Завершить</button>
          </div>
          <button v-if="target.sessions.some(s=>!s.current) && (target.role!=='admin'||me===target.id)" class="danger" @click="ask('revoke')">{{me===target.id?'Завершить остальные сеансы':'Завершить все сеансы'}}</button>
        </template>
      </template>
      <template v-else-if="tab==='notice'">
        <p>Текст появится над чатом и голосовой комнатой у всех пользователей после обновления списка каналов.</p>
        <textarea v-model="draft" rows="5" maxlength="500" :disabled="!!pending" placeholder="Объявление для всех" aria-label="Объявление"/>
        <div v-if="!pending" class="line">
          <small>{{draft.length}} / 500</small>
          <button v-if="data.announcement.body" class="danger" @click="draft='';ask('announce')">Снять объявление</button>
          <button :disabled="!draft.trim() || draft.trim()===data.announcement.body" @click="ask('announce')">Опубликовать</button>
        </div>
        <button v-if="version!==data.announcement.version" @click="cancel();refresh(true)">Загрузить актуальный текст</button>
      </template>
      <form v-if="pending" class="box" @submit.prevent="submit">
        <b>{{title}}{{target?' · @'+target.username:''}}?</b>
        <p v-if="pending==='password'||pending==='suspend'">Все действующие сеансы пользователя будут завершены.</p>
        <template v-if="pending==='password'">
          <input type="password" v-model="password" placeholder="Новый пароль пользователя, от 12 символов" aria-label="Новый пароль" maxlength="128" required autocomplete="new-password">
          <input type="password" v-model="repeat" placeholder="Повторите новый пароль" aria-label="Повторите новый пароль" maxlength="128" required autocomplete="new-password">
        </template>
        <input v-if="confidential" v-model="confirm" type="password" required maxlength="128" autocomplete="off" placeholder="Ваш пароль администратора" aria-label="Ваш пароль администратора">
        <div class="actions"><button type="button" :disabled="busy" @click="cancel">Отмена</button><button type="submit" class="primary" :disabled="busy || loading">{{busy?'Сохранение…':'Подтвердить'}}</button></div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.developer-panel { min-width:0; font-size:13px; overflow-wrap:anywhere }
.line,.row,.actions,.tabs { display:flex; align-items:center; gap:10px }
.line { justify-content:space-between }
header.line { padding-right:42px }
header.line h2 { margin:0 }
button,input,textarea { color:#e7eaf0; background:#2b2e37; padding:9px 13px; border-radius:8px; font-size:13px }
button { flex:none }
button:hover:not(:disabled) { background:#383d48 }
.tabs { margin:17px 0; gap:16px; border-bottom:1px solid #343740; flex-wrap:wrap }
.tabs button,.back,.reload { background:transparent; color:#abb1bd; padding:9px 2px }
.tabs button { border-radius:0; border-bottom:2px solid transparent }
.tabs button[aria-pressed=true] { border-color:var(--accent); color:var(--accent) }
.stats { display:grid; grid-template-columns:repeat(3,1fr); gap:10px }
.stats div,.box { padding:15px; background:#23262e; border:1px solid #31353e; border-radius:12px }
.stats div { color:#b8bfcc; font-size:12px }
.stats svg { color:var(--accent); margin-right:7px }
.stats strong { display:block; font-size:26px; margin-top:10px; color:white }
.stats strong small { display:inline }
progress { display:block; width:100%; height:9px; margin:14px 0 9px; accent-color:var(--accent) }
.counts { color:#b8bfcc; margin:16px 0; flex-wrap:wrap }
.row { width:100%; text-align:left; background:transparent; border-radius:0; padding:13px 6px; border-bottom:1px solid #31343d; margin-bottom:5px }
.row>div { flex:1; min-width:0 }
.row span,h4 span { font-size:12px; color:#aeb6c5 }
h4 { font-size:17px; margin:5px 0 }
input,textarea { display:block; width:100%; min-width:0; background:#13151a; border:1px solid #393d47 }
textarea,form input,.actions,form { margin:12px 0; resize:vertical }
.actions { flex-wrap:wrap }
button.primary { background:#97ebca; color:#12291f }
button.primary:hover:not(:disabled) { background:#b6f5dd }
.row .badge,.developer-panel .success,.back { color:var(--accent) }
.developer-panel .danger { color:#ff989e }
.developer-panel p[role] { margin:10px 0 }
</style>
