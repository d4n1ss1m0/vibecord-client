const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {filename,digest,readManifest}=require('../electron/update-format.cjs')
const root=path.resolve(__dirname,'..')
const publicFile=path.join(root,'electron','update-public.pem')
const secret=process.env.VIBECORD_SIGNING_KEY || path.resolve(root,'../.vibecord-signing/release.pem')
async function main(){
  const [platform,origin]=process.argv.slice(2)
  if(platform==='init'){
    if(fs.existsSync(publicFile)||fs.existsSync(secret))throw Error('Signing key already exists')
    fs.mkdirSync(path.dirname(secret),{recursive:true,mode:0o700})
    const pair=crypto.generateKeyPairSync('ed25519')
    fs.writeFileSync(secret,pair.privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'})
    fs.writeFileSync(publicFile,pair.publicKey.export({format:'pem',type:'spki'}),{flag:'wx'})
    return
  }
  if(!origin || new URL(origin).origin!==origin || !origin.startsWith('https://'))throw Error('Supply platform and HTTPS origin')
  const version=require('../package.json').version
  const file=filename(platform,version)
  const target=path.join(root,'release',file)
  const header=Buffer.alloc(11)
  const fd=fs.openSync(target,'r')
  try {fs.readSync(fd,header,0,header.length,0)} finally {fs.closeSync(fd)}
  const valid=platform==='linux-x64'
    ? header.toString('hex',0,4)==='7f454c46' && header.toString('hex',8)==='414902'
    : header.toString('hex',0,2)==='4d5a'
  if(!valid)throw Error('Unexpected package format')
  const payload=JSON.stringify({format:1,platform,origin,version,file,size:fs.statSync(target).size,sha256:await digest(target)})
  const signature=crypto.sign(null,Buffer.from(payload),fs.readFileSync(secret)).toString('base64')
  const json=JSON.stringify({payload,signature})+'\n'
  readManifest(json,fs.readFileSync(publicFile),platform,origin)
  fs.writeFileSync(path.join(root,'release',platform+'.json'),json)
  console.log(file,platform+'.json')
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
