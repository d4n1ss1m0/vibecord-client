const fs = require('node:fs/promises')
const path = require('node:path')

// Chromium may select basic_text on standalone compositors. Choose the
// Secret Service provider before Electron initializes, preserving user flags.
function configureLinuxStorage(commandLine, env) {
  const desktop = [env.XDG_CURRENT_DESKTOP, env.XDG_SESSION_DESKTOP, env.DESKTOP_SESSION]
    .some(value => value?.split(':').some(name => /^hyprland$/i.test(name)))
  if ((desktop || env.HYPRLAND_INSTANCE_SIGNATURE) && !commandLine.hasSwitch('password-store')) {
    commandLine.appendSwitch('password-store', 'gnome-libsecret')
  }
}

function createSessionStore(file, storage, platform = process.platform) {
  const pending = file + '.tmp'
  async function available() {
    return await storage.isAsyncEncryptionAvailable() &&
      (platform !== 'linux' || storage.getSelectedStorageBackend() !== 'basic_text')
  }
  async function clear() {
    await fs.rm(file, {force:true})
    await fs.rm(pending, {force:true})
  }
  async function write(token) {
    const encrypted = await storage.encryptStringAsync(token)
    await fs.mkdir(path.dirname(file), {recursive:true, mode:0o700})
    await fs.rm(pending, {force:true})
    await fs.writeFile(pending, encrypted, {mode:0o600, flag:'wx'})
    await fs.rename(pending, file)
  }
  async function save(token) {
    try {
      if (await available()) {
        await write(token)
        return true
      }
    } catch { /* Continue with an in-memory session. */ }
    // A previous account must never be restored after switching accounts.
    await clear()
    return false
  }
  async function read() {
    let encrypted
    try { encrypted = await fs.readFile(file) }
    catch (error) {
      if (error.code === 'ENOENT') return null
      throw Error('storage_unavailable')
    }
    try {
      if (!await available()) throw Error('storage_unavailable')
      const {result, shouldReEncrypt} = await storage.decryptStringAsync(encrypted)
      if (typeof result !== 'string' || !/^[a-zA-Z0-9_-]{40,64}$/.test(result)) throw Error('invalid_session')
      if (shouldReEncrypt) await write(result).catch(() => {})
      return result
    } catch {
      // A locked keyring can become available later. Keep the encrypted file.
      throw Error('storage_unavailable')
    }
  }
  // Finish pending writes before logout or account changes can clear the file.
  let pendingOperation = Promise.resolve()
  const queued = operation => (...args) => {
    const result = pendingOperation.then(() => operation(...args))
    pendingOperation = result.catch(() => {})
    return result
  }
  return {save:queued(save), read:queued(read), clear:queued(clear)}
}
module.exports = {createSessionStore, configureLinuxStorage}
