const {test}=require('node:test')
const assert=require('node:assert/strict')
const {generateKeyPairSync,sign}=require('node:crypto')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {newer,filename,readManifest}=require('../electron/update-format.cjs')
const {replaceAppImage}=require('../electron/updater.cjs')
const {createAutostart}=require('../electron/autostart.cjs')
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
test('Linux update migrates once to a stable AppImage path and keeps shortcuts working',{skip:process.platform!=='linux'},async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vibecord-update-'))
  const oldAppImage=path.join(dir,'VibeCord-0.16.1-x86_64.AppImage')
  const cached=path.join(dir,'VibeCord-0.16.2-x86_64.AppImage')
  const next=path.join(dir,'VibeCord.AppImage')
  const prior=oldAppImage+'.previous-0.16.1'
  const previousBytes=Buffer.concat([Buffer.from('7f454c4602010100414902','hex'),Buffer.from('old app')])
  const nextBytes=Buffer.concat([Buffer.from('7f454c4602010100414902','hex'),Buffer.from('new app')])
  await fs.writeFile(oldAppImage,previousBytes,{mode:0o755})
  await fs.writeFile(cached,nextBytes,{mode:0o600})
  const originalAppImage=process.env.APPIMAGE
  const originalConfig=process.env.XDG_CONFIG_HOME
  process.env.APPIMAGE=oldAppImage
  process.env.XDG_CONFIG_HOME=dir
  const app={isPackaged:true,getVersion:()=> '0.16.1'}
  const restart=target=>assert.equal(target,next)
  const autostart=createAutostart({app,origin:'https://example.test'})
  try{
    await autostart(true)
    assert.equal(await replaceAppImage(app,cached,{size:nextBytes.length,sha256:require('node:crypto').createHash('sha256').update(nextBytes).digest('hex')},()=>false,origin,restart),true)
    assert.equal((await fs.readFile(next)).equals(nextBytes),true)
    assert.equal(await fs.realpath(oldAppImage),next)
    assert.equal((await fs.readFile(prior)).equals(previousBytes),true)
    const entry=await fs.readFile(path.join(dir,'autostart/vibecord.desktop'),'utf8')
    assert.ok(entry.includes(next))
    assert.equal(entry.includes(oldAppImage),false)
    process.env.APPIMAGE=next
    const newerBytes=Buffer.concat([nextBytes,Buffer.from('next release')])
    await fs.writeFile(cached,newerBytes)
    const manifest={size:newerBytes.length,sha256:require('node:crypto').createHash('sha256').update(newerBytes).digest('hex')}
    await replaceAppImage({...app,getVersion:()=> '0.16.2'},cached,manifest,()=>false,origin,restart)
    assert.deepEqual(await fs.readFile(oldAppImage),newerBytes)
    assert.deepEqual(await fs.readFile(next+'.previous-0.16.2'),nextBytes)
    assert.equal(await fs.readFile(path.join(dir,'autostart/vibecord.desktop'),'utf8'),entry)
  }finally{
    if(originalAppImage===undefined)delete process.env.APPIMAGE
    else process.env.APPIMAGE=originalAppImage
    if(originalConfig===undefined)delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME=originalConfig
    await fs.rm(dir,{recursive:true,force:true})
  }
})
