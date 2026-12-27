import { computed, onBeforeUnmount, onMounted, reactive, watch } from 'vue'
import type { Channel, Member } from './chat'

export function useTyping(props: {channel:Channel, user:Member, members:Member[], visible:boolean}) {
  const api = window.mediaSpike.chat
  const channel = props.channel.id
  const writers = reactive(new Map<string, ReturnType<typeof setTimeout>>())
  const label = computed(() => {
    const names = props.members.filter(m => writers.has(m.id)).map(m => m.nickname)
    if (!names.length) return ''
    if (names.length === 1) return names[0] + ' печатает…'
    if (names.length === 2) return names.join(' и ') + ' печатают…'
    return 'Несколько человек печатают…'
  })
  let last = 0
  let timer: ReturnType<typeof setTimeout>
  let unsubscribe: (()=>void) | undefined
  function stop() {
    clearTimeout(timer)
    if (last) void api.typing(channel,false).catch(()=>{})
    last = 0
  }
  function input(text:string) {
    if (!text.trim() || !props.visible || props.channel.message_version === undefined) return stop()
    if (Date.now() - last >= 2500) {
      last = Date.now()
      void api.typing(channel,true).catch(()=>{})
    }
    clearTimeout(timer)
    timer = setTimeout(stop,3500)
  }
  function reset() {
    stop()
    writers.forEach(timer=>clearTimeout(timer))
    writers.clear()
  }
  watch(()=>props.visible, visible=>{ if (!visible) reset() })
  onMounted(()=>{
    unsubscribe = api.onTyping(event=>{
      const id = event.user_id
      if (!props.visible || event.channel !== channel || id === props.user.id) return
      clearTimeout(writers.get(id))
      if (event.active) writers.set(id,setTimeout(()=>writers.delete(id),6000))
      else writers.delete(id)
    })
  })
  onBeforeUnmount(()=>{ unsubscribe?.(); reset() })
  return {label,input,stop}
}
