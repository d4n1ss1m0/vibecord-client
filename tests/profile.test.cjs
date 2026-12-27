const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const api = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/profile-position.ts'),'utf8'),
  { module:ts.ModuleKind.CommonJS }), {exports:api})
test('profile opens toward the centre and stays inside the window', () => {
  const pos = (left,right,top) => api.profilePosition({left,right,top},298,360,980,720)
  assert.equal(pos(32,210,100).left,220)
  assert.equal(pos(780,970,100).left,472)
  assert.equal(pos(780,970,690).top,350)
  assert.equal(pos(32,210,0).top,10)
})

const profiles = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/profiles.ts'),'utf8'),
  { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 }), { exports:profiles, require })

test('profile crop keeps the target ratio and covers both ends of a wide photo',()=>{
  assert.deepEqual([...profiles.crop(600,300,256,256,0,0.5)],[0,0,300,300])
  assert.deepEqual([...profiles.crop(600,300,256,256,1,0.5)],[300,0,300,300])
  assert.deepEqual([...profiles.crop(800,600,900,225,0.5,0.5)],[0,200,800,200])
})

test('profile data is reused until the version changes and cleared on logout',async()=>{
  const vue=require('vue')
  const state={}
  const calls=[]
  const window={mediaSpike:{profile:{get:async id=>{
    calls.push(id)
    return {id,nickname:'Alice',signature:'online',version:calls.length}
  }}}}
  runInNewContext(ts.transpile(readFileSync(require.resolve('../src/profiles.ts'),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
    {exports:state,require:()=>({...vue,provide(){}}),window})
  const user=vue.ref({id:'a',nickname:'old'})
  const members=vue.ref([])
  const cache=state.useProfiles(user,members)
  async function update(version){
    members.value=[{id:'a',profile_version:version}]
    await new Promise(resolve=>setImmediate(resolve))
  }
  await update(1)
  await update(1)
  assert.equal(calls.length,1)
  assert.equal(user.value.nickname,'Alice')
  await update(2)
  assert.equal(calls.length,2)
  cache.apply({id:'a',nickname:'stale',version:1})
  assert.equal(cache.profiles.get('a').nickname,'Alice')
  user.value=null
  await vue.nextTick()
  assert.equal(cache.profiles.size,0)
})
