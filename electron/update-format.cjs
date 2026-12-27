const { createHash, verify } = require('node:crypto')
const { createReadStream } = require('node:fs')

function versionParts(version) {
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(version)) throw Error('version')
  return version.split('.').map(Number)
}
function newer(target,current) {
  const a=versionParts(target), b=versionParts(current)
  for(let i=0;i<3;i++) if(a[i]!==b[i])return a[i]>b[i]
  return false
}
function filename(platform,version) {
  versionParts(version)
  if(platform==='linux-x64')return 'VibeCord-'+version+'-x86_64.AppImage'
  if(platform==='win32-x64')return 'VibeCord-'+version+'-Setup-x64.exe'
  throw Error('platform')
}
function readManifest(json,key,platform,origin) {
  const {payload,signature}=JSON.parse(json)
  if(typeof payload!=='string'||typeof signature!=='string'||
    !verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')))throw Error('signature')
  const m=JSON.parse(payload)
  if(m.format!==1 || m.origin!==origin || m.platform!==platform || m.file!==filename(platform,m.version) ||
    !Number.isSafeInteger(m.size) || m.size<1 || m.size>512*1024*1024 ||
    typeof m.sha256!=='string'|| !/^[a-f0-9]{64}$/.test(m.sha256))throw Error('manifest')
  return m
}
async function digest(file) {
  const hash=createHash('sha256')
  for await(const data of createReadStream(file))hash.update(data)
  return hash.digest('hex')
}
module.exports={filename,newer,readManifest,digest}
