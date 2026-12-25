import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'

export const defaultKey = 'Control+Shift+M'
export function accelerator(event: KeyboardEvent) {
  if (event.metaKey || event.isComposing || (event.shiftKey && !(event.ctrlKey || event.altKey)) || event.getModifierState('AltGraph')) return ''
  const key = /^(?:Key[A-Z]|(?:Digit|Numpad)[0-9]|F[1-9]|F1[0-2]|Insert)$/.test(event.code)
    ? event.code.replace(/^(Key|Digit|Numpad)/, '') : ''
  if (!key) return ''
  const value = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+')
  return ['Alt+F4','Control+W','Control+Q','Control+R','Control+Shift+R','Control+Shift+I'].includes(value) ? '' : value
}

export function useMicShortcut(joined: Ref<boolean>, toggle: () => void) {
  const key = ref(localStorage.getItem('vibecord.micKey') ?? defaultKey)
  const background = ref(localStorage.getItem('vibecord.backgroundKey') === 'true')
  const globalAllowed = computed(() => !!key.value && !/^[A-Z0-9]$/.test(key.value))
  const registered = ref(false)
  const recording = ref(false)
  const hint = ref('')
  const detected = ref('')
  let previous: { source: 'window' | 'system', time: number } | undefined
  function activate(source: 'window' | 'system') {
    // The portal may report success but still forward the key to Chromium.
    // Handle either path, ignoring the other half of the same key press.
    const time = Date.now()
    if (previous && source !== previous.source && time - previous.time < 250) {
      previous = undefined
      return
    }
    previous = { source, time }
    detected.value = source === 'window' ? 'Нажатие в окне' : 'Системное сочетание'
    if (joined.value) toggle()
  }
  function finish(value = key.value) {
    detected.value = ''
    previous = undefined
    key.value = value
    recording.value = false
    hint.value = ''
  }
  watch([joined, key, background, recording], async (_, __, cleanup) => {
    localStorage.setItem('vibecord.micKey', key.value)
    localStorage.setItem('vibecord.backgroundKey', String(background.value))
    registered.value = false
    let current = true
    cleanup(() => { current = false })
    const requested = joined.value && background.value && globalAllowed.value && !recording.value ? key.value : ''
    const result = await window.mediaSpike.bindMicShortcut(requested).catch(() => false)
    if (current) registered.value = result
  }, { immediate: true })
  function keydown(event: KeyboardEvent) {
    if (recording.value) {
      if (event.code === 'Tab') { finish(); return }
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat || /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(event.code)) return
      if (event.code === 'Escape') { finish(); return }
      const next = accelerator(event)
      if (next) finish(next)
      else hint.value = 'Нажмите букву, цифру, F1–F12 или Insert. Можно добавить Ctrl или Alt, в том числе с Shift.'
      return
    }
    if (!key.value || accelerator(event) !== key.value) return
    const target = event.target as HTMLElement | null
    if (!globalAllowed.value && (target?.isContentEditable || target?.closest?.('input, textarea, select, [role="textbox"]'))) return
    if (!joined.value && !target?.closest?.('.recorder')) return
    event.preventDefault()
    if (!event.repeat) activate('window')
  }
  const unsubscribe = window.mediaSpike.onMicShortcut(value => {
    if (globalAllowed.value && background.value && joined.value && !recording.value && value === key.value) activate('system')
  })
  const cancel = () => { if (recording.value) finish() }
  window.addEventListener('keydown', keydown, true)
  window.addEventListener('blur', cancel)
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('blur', cancel)
    unsubscribe()
    void window.mediaSpike.bindMicShortcut('').catch(() => {})
  })
  return { key, background, globalAllowed, registered, keydown, recording, hint, finish, detected }
}
