const fs = require('node:fs/promises')
const path = require('node:path')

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
  return {save, read, clear}
}
module.exports = {createSessionStore}
