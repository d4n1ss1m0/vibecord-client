const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

const view = readFileSync(require.resolve('../src/CommunityChat.vue'),'utf8')
const source = view.slice(view.indexOf('function attach('),view.indexOf('function followImage(')) +
  view.slice(view.indexOf('function confirmSend('),view.indexOf('// A remounted channel'))
const code = ts.transpile(source,{target:ts.ScriptTarget.ES2022})
const image = value => new File([value],'image.png',{type:'image/png'})

function setup(upload) {
  const ctx = {
    crypto:require('node:crypto'), channel:'general', drafts:new Map([['general',{}]]),
    window:{mediaSpike:{chat:{upload}}}, composer:{}, draft:{value:'caption'},
    sendError:{}, sending:{}, progress:{}, files:{value:[]}, reply:{value:{id:'42'}},
    disposed:true, input:{}, tray:{}, typing:{stop(){}}, errorText:String, nextTick:fn=>fn(), followImage(){}
  }
  runInNewContext(code,ctx)
  return ctx
}

test('repeated clipboard names, picker and drops append, individual removal keeps order',()=>{
  const ctx=setup()
  const a=image('a'),b=image('b'),c=image('c')
  ctx.attach([a,b])
  let prevented=false
  ctx.paste({clipboardData:{files:[c,image('')]},preventDefault(){prevented=true}})
  assert.equal(prevented,true)
  assert.ok(ctx.sendError.value)
  ctx.removeAttachment(ctx.files.value[1].key)
  assert.deepEqual(Array.from(ctx.files.value,x=>x.file),[a,c])
})

test('one ordered album, caption and reply survive a retry with the same ID',async()=>{
  const calls=[]
  const ctx=setup(async(channel,id,text,parts,parent)=>{
    calls.push({id,text,parent,data:Array.from(parts,p=>p.bytes[0])})
    if(calls.length===1)throw Error('offline')
    return {}
  })
  ctx.attach([image('a'),image('b'),image('c')])
  await Promise.all([ctx.send(),ctx.send()])
  assert.equal(calls.length,1)
  assert.equal(ctx.files.value.length,3)
  assert.equal(ctx.draft.value,'caption')
  assert.deepEqual(calls[0],{id:calls[0].id,text:'caption',parent:'42',data:[97,98,99]})
  await ctx.send()
  assert.equal(calls.length,2)
  assert.deepEqual(calls[0],calls[1])
  assert.equal(ctx.files.value.length,0)
  assert.equal(ctx.draft.value,'')
  assert.equal(ctx.reply.value,undefined)
})

test('album limits retain the previous selection and account changes abort uploads',async()=>{
  let uploads=0
  const ctx=setup(async()=>{uploads++;return {}})
  ctx.attach([image('a')])
  ctx.attach(Array(10).fill(image('b')))
  assert.equal(ctx.files.value.length,1)
  ctx.attach([{size:100*1024*1024}])
  assert.equal(ctx.files.value.length,1)
  const pending=ctx.send()
  ctx.drafts.clear()
  await pending
  assert.equal(uploads,0)
})
