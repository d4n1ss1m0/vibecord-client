import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'

export const defaultKey = 'Control+Shift+M'
export function accelerator(event: KeyboardEvent) {
  if (event.metaKey || event.isComposing || (event.shiftKey && !(event.ctrlKey || event.altKey)) || event.getModifierState('AltGraph')) return ''
  const key = event.code === 'NumpadMultiply' ? 'nummult' : /^(?:Key[A-Z]|(?:Digit|Numpad)[0-9]|F[1-9]|F1[0-2]|Insert)$/.test(event.code)
    ? event.code.replace(/^(Key|Digit|Numpad)/, '') : ''
  if (!key) return ''
  const value = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', key].filter(Boolean).join('+')
  return ['Alt+F4','Control+W','Control+Q','Control+R','Control+Shift+R','Control+Shift+I'].includes(value) ? '' : value
}

type Action = 'mic' | 'headphones'

export function useVoiceShortcuts(joined: Ref<boolean>, toggleMic: () => void, toggleDeaf: () => void) {
  const recorder = ref<Action>()
  const choosingBackground = ref(false)
  const mic = binding('mic', defaultKey, toggleMic)
  const headphones = binding('headphones', 'Control+Shift+D', toggleDeaf)
  const bindings = [mic, headphones]
  if (mic.key.value && mic.key.value === headphones.key.value) headphones.finish('')

  function binding(action: Action, initial: string, toggle: () => void) {
    const keyStore = 'vibecord.' + action + 'Key'
    const bgStore = action === 'mic' ? 'vibecord.backgroundKey' : 'vibecord.headphonesBackgroundKey'
    const key = ref(localStorage.getItem(keyStore) ?? initial)
    const background = ref(localStorage.getItem(bgStore) === 'true')
    const globalAllowed = computed(() => !!key.value && !/^[A-Z0-9]$/.test(key.value))
    const registered = ref(false)
    const recording = computed({
      get: () => recorder.value === action,
      set: (active: boolean) => {
        choosingBackground.value = false
        recorder.value = active ? action : undefined
      }
    })
    const backgroundChecked = computed(() => (recording.value && choosingBackground.value) || (background.value && globalAllowed.value))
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
    function setBackground(enabled: boolean) {
      cancel()
      if (enabled && !globalAllowed.value) {
        recording.value = true
        choosingBackground.value = true
        hint.value = 'Для работы в фоне нажмите Num *, F1–F12, Insert или сочетание с Ctrl или Alt. Esc — отмена.'
        return
      }
      background.value = enabled
    }
    function finish(next?: string) {
      const value = next ?? key.value
      const other = bindings.find(item => item.action !== action && item.key.value === value)
      if (value && other) {
        hint.value = other.action === 'mic' ? 'Эта клавиша уже управляет микрофоном.' : 'Эта клавиша уже управляет наушниками.'
        return
      }
      if (recording.value && choosingBackground.value && next) {
        if (/^[A-Z0-9]$/.test(value)) {
          hint.value = 'Одиночные буквы и цифры нужны для ввода текста. Выберите Num *, F1–F12, Insert или сочетание с Ctrl или Alt.'
          return
        }
        background.value = true
      }
      detected.value = ''
      previous = undefined
      key.value = value
      recording.value = false
      hint.value = ''
    }
    watch([joined, key, background, recorder], async (_, __, cleanup) => {
      localStorage.setItem(keyStore, key.value)
      localStorage.setItem(bgStore, String(background.value))
      registered.value = false
      let current = true
      cleanup(() => { current = false })
      const requested = joined.value && background.value && globalAllowed.value && !recorder.value ? key.value : ''
      const result = await window.mediaSpike.bindVoiceShortcut(requested,action).catch(() => false)
      if (current) registered.value = result
    }, { immediate: true })
    return { action, initial, key, background, backgroundChecked, setBackground, globalAllowed, registered, recording, hint, finish, detected, activate }
  }
  function cancel() {
    bindings.find(item => item.recording.value)?.finish()
  }
  function keydown(event: KeyboardEvent) {
    const active = bindings.find(item => item.recording.value)
    if (active) {
      const { finish, hint } = active
      if (event.code === 'Tab') { finish(); return }
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat || /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(event.code)) return
      if (event.code === 'Escape') { finish(); return }
      const next = accelerator(event)
      if (next) finish(next)
      else hint.value = 'Нажмите букву, цифру, Num *, F1–F12 или Insert. Можно добавить Ctrl или Alt, в том числе с Shift.'
      return
    }
    const value = accelerator(event)
    const item = bindings.find(b => b.key.value === value)
    if (!value || !item) return
    const { globalAllowed, activate } = item
    const target = event.target as HTMLElement | null
    if ((!globalAllowed.value || value === 'nummult') && (target?.isContentEditable || target?.closest?.('input:not([type=checkbox]), textarea, select, [role="textbox"]'))) return
    if (!joined.value && !target?.closest?.('.recorder')) return
    event.preventDefault()
    if (!event.repeat) activate('window')
  }
  const unsubscribe = window.mediaSpike.onVoiceShortcut(value => {
    const item = bindings.find(b => b.key.value === value)
    if (item?.globalAllowed.value && item.background.value && joined.value && !recorder.value) item.activate('system')
  })
  window.addEventListener('keydown', keydown, true)
  window.addEventListener('blur', cancel)
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', keydown, true)
    window.removeEventListener('blur', cancel)
    unsubscribe()
    for (const item of bindings) void window.mediaSpike.bindVoiceShortcut('',item.action).catch(() => {})
  })
  return { mic, headphones, bindings, keydown, cancel }
}
