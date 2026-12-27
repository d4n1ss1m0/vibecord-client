const {test}=require('node:test')
const assert=require('node:assert/strict')
const {generateKeyPairSync,sign}=require('node:crypto')
const {newer,filename,readManifest}=require('../electron/update-format.cjs')
const {privateKey,publicKey}=generateKeyPairSync('ed25519')
const platform='linux-x64',origin='https://example.test'
const release={platform,origin,format:1,size:42,version:'0.16.1',sha256:'a'.repeat(64),file:'VibeCord-0.16.1-x86_64.AppImage'}
function signed(fields={}){
  const payload=JSON.stringify({...release,...fields})
  return JSON.stringify({payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')})
}
test('desktop updates require a strictly newer numeric release',()=>{
  assert.equal(newer('0.16.10','0.16.9'),true)
  assert.equal(newer('0.16.0','0.16.0'),false)
  assert.equal(newer('0.15.99','0.16.0'),false)
  assert.throws(()=>newer('0.16.1-beta','0.16.0'))
  assert.equal(filename('win32-x64','0.16.1'),'VibeCord-0.16.1-Setup-x64.exe')
})
test('desktop manifests bind release, origin and platform to the signing key',()=>{
  const json=signed()
  assert.deepEqual(readManifest(json,publicKey,platform,origin),release)
  assert.throws(()=>readManifest(json.replace('0.16.1','0.16.2'),publicKey,platform,origin))
  assert.throws(()=>readManifest(json,publicKey,platform,'https://another.test'))
  assert.throws(()=>readManifest(json,publicKey,'win32-x64',origin))
  assert.throws(()=>readManifest(json,generateKeyPairSync('ed25519').publicKey,platform,origin))
  for(const fields of [{file:'../other'},{sha256:''},{size:0},{size:513*1024*1024},{format:2}]){
    assert.throws(()=>readManifest(signed(fields),publicKey,platform,origin))
  }
})
