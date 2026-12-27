// Only accept the narrow set of accelerators produced by the settings recorder.
function validShortcut(key) {
  return typeof key === 'string' && key.length <= 24 &&
    (/^(?:nummult|Insert|F[1-9]|F1[0-2])$/.test(key) || /^(?:Control\+(?:Alt\+)?|Alt\+)(?:Shift\+)?(?:[A-Z0-9]|F[1-9]|F1[0-2]|Insert|nummult)$/.test(key)) &&
    !['Alt+F4','Control+W','Control+Q','Control+R','Control+Shift+R','Control+Shift+I'].includes(key)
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
