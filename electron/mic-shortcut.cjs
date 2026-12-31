// Accept only canonical physical keys emitted by the recorder.
function validShortcut(key) {
  if (typeof key !== 'string' || key.length > 48 || /[\r\n]/.test(key)) return false
  const bare = key.replace(/^(?:Control\+)?(?:Alt\+)?(?:Shift\+)?(?:Super\+)?/, '')
  return /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|num(?:[0-9]|mult|sub|add|div|dec)|Insert|Delete|Home|End|PageUp|PageDown|Backspace|Tab|Space|Enter|Escape|PrintScreen|Up|Down|Left|Right|Media(?:PlayPause|Stop|NextTrack|PreviousTrack)|Volume(?:Mute|Up|Down))$/.test(bare) ||
    (bare.length === 1 && "-=,./\\[]`';".includes(bare))
}

function micShortcut(registry, toggle) {
  let registered = ''
  function clear() {
    if (registered) registry.unregister(registered)
    registered = ''
  }
  function bind(key) {
    clear()
    if (!validShortcut(key)) return false
    let last = -Infinity
    try {
      if (!registry.register(key, () => {
        const now = performance.now()
        const repeat = now - last < 650
        last = now
        if (!repeat && registered === key) toggle(key)
      })) return false
      registered = key
      return true
    } catch { return false }
  }
  return { bind, clear }
}
module.exports = { micShortcut, validShortcut }
