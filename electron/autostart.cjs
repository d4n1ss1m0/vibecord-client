const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const flag = '--vibecord-autostart'
const marker = 'X-VibeCord-Managed=true'

// Desktop entries apply string escapes before Exec quoting and field codes.
function quote(arg) {
  if (/[\x00-\x1f\x7f]/.test(arg)) throw Error('invalid_startup_path')
  const escaped = arg.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%')
  return '"' + escaped + '"'
}

function createAutostart({app, shell, origin, platform=process.platform, exe=process.execPath, env=process.env}) {
  if (platform === 'win32' && app.isPackaged) {
    const options = {path:exe, args:[flag]}
    async function shortcut(enabled) {
      if (!app.getPath || !shell?.readShortcutLink || !shell?.writeShortcutLink) {
        if (enabled !== true) return false
        throw Error('autostart_unavailable')
      }
      const file = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'VibeCord-autostart.lnk')
      let details
      try {
        const stat = await fs.lstat(file)
        if (!stat.isFile()) throw Error('external_autostart')
        details = shell.readShortcutLink(file)
      }
      catch (error) { if (error.code !== 'ENOENT') throw error }
      if (details && (String(details.target).toLowerCase() !== exe.toLowerCase() || String(details.args || '').trim() !== flag)) {
        throw Error('external_autostart')
      }
      if (enabled === undefined) return Boolean(details)
      if (!enabled) {
        if (details) await fs.rm(file, {force:true})
        return false
      }
      await fs.mkdir(path.dirname(file), {recursive:true})
      if (!shell.writeShortcutLink(file, details ? 'update' : 'create', {
        target:exe, args:flag, description:'Start VibeCord when you sign in'
      })) throw Error('autostart_unavailable')
      const created = shell.readShortcutLink(file)
      return String(created.target).toLowerCase() === exe.toLowerCase() && String(created.args || '').trim() === flag
    }
    function registration() {
      const state = app.getLoginItemSettings(options)
      const item = state.launchItems?.find(entry => entry.scope === 'user' &&
        entry.name === 'VibeCord' && entry.path.toLowerCase() === exe.toLowerCase() &&
        entry.args.length === 1 && entry.args[0] === flag)
      // Distinguish a disabled entry from a missing one before trying a shortcut.
      if (item) return item.enabled
      return state.openAtLogin ? state.executableWillLaunchAtLogin : undefined
    }
    return async enabled => {
      if (enabled === undefined) return registration() ?? shortcut()
      try {
        app.setLoginItemSettings({...options, name:'VibeCord', openAtLogin:enabled, enabled})
      } catch {
        // A denied write can leave a previous entry intact. Read it back first.
      }
      const registered = registration()
      if (enabled && registered === undefined) return shortcut(true)
      await shortcut(false)
      return registered === true
    }
  }
  if (platform !== 'linux') return async () => { throw Error('unsupported_autostart') }

  const config = path.isAbsolute(env.XDG_CONFIG_HOME || '') ? env.XDG_CONFIG_HOME : path.join(os.homedir(), '.config')
  const dir = path.join(config,'autostart')
  const file = path.join(dir,'vibecord.desktop')
  function entry() {
    // AppImage's process.execPath lives inside a temporary mount.
    const linuxPath = path.posix
    const launcher = env.APPIMAGE && linuxPath.isAbsolute(env.APPIMAGE)
      ? env.APPIMAGE : linuxPath.resolve(linuxPath.dirname(exe),'../../../AppRun')
    const args = app.isPackaged || (env.APPIMAGE && linuxPath.isAbsolute(env.APPIMAGE)) ? ['/usr/bin/env',launcher] : ['/usr/bin/env','MEDIA_ORIGIN='+origin,exe,app.getAppPath()]
    return ['[Desktop Entry]','Type=Application','Name=VibeCord',marker,
      'Exec='+[...args,flag].map(quote).join(' '),'Terminal=false',''].join('\n')
  }
  return async enabled => {
    let current
    try { current = await fs.readFile(file,'utf8') }
    catch (e) { if (e.code !== 'ENOENT') throw e }
    if (current !== undefined && !current.split(/\r?\n/).includes(marker)) throw Error('external_autostart')
    if (enabled === false) {
      if (current !== undefined) await fs.unlink(file)
      return false
    }
    const content = entry()
    if (enabled === undefined) {
      if (current === undefined || /^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(current)) return false
      return current.split(/\r?\n/).includes(content.split('\n').find(line=>line.startsWith('Exec=')))
    }
    await fs.mkdir(dir,{recursive:true,mode:0o700})
    const temp = path.join(dir,'.vibecord-'+randomUUID())
    try {
      await fs.writeFile(temp,content,{flag:'wx',mode:0o600})
      await fs.rename(temp,file)
    } finally { await fs.rm(temp,{force:true}) }
    return true
  }
}

function setupAutostart({ipcMain,trusted,...options}) {
  const update = createAutostart(options)
  ipcMain.handle('app:autostart', (event, enabled) => {
    if (!trusted(event.senderFrame)) throw Error('unauthorized')
    if (enabled !== undefined && typeof enabled !== 'boolean') throw Error('invalid_request')
    return update(enabled)
  })
}
module.exports = {flag, createAutostart, setupAutostart}
