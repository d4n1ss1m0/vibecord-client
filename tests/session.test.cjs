const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { createSessionStore } = require('../electron/session-store.cjs')

const token = 'a'.repeat(43)
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'vc-session-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const storage = {
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>{assert.equal(value,token);return Buffer.from('sealed')},
    decryptStringAsync:async bytes=>{assert.equal(bytes.toString(),'sealed');return {result:token}}
  }
  return {file:path.join(dir,'profile','session.enc'),storage}
}
test('Windows persists across launches without a Linux backend query and clears on logout',async t=>{
  const {file,storage}=await fixture(t)
  assert.ok(await createSessionStore(file,storage,'win32').save(token))
  const next=createSessionStore(file,storage,'win32')
  assert.equal(await next.read(),token)
  await next.clear()
  assert.equal(await next.read(),null)
})
test('a locked Linux keyring preserves the file for retry and basic_text never stores a session',async t=>{
  const {file,storage}=await fixture(t)
  storage.getSelectedStorageBackend=()=>'gnome_libsecret'
  const store=createSessionStore(file,storage,'linux')
  assert.ok(await store.save(token))
  const decrypt=storage.decryptStringAsync
  storage.decryptStringAsync=async()=>{throw Error('locked')}
  await assert.rejects(store.read(),/storage_unavailable/)
  storage.decryptStringAsync=decrypt
  assert.equal(await store.read(),token)
  storage.getSelectedStorageBackend=()=>'basic_text'
  assert.equal(await store.save(token),false)
  assert.equal(await store.read(),null)
})
