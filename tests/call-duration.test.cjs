const test = require('node:test')
const assert = require('node:assert/strict')
const {callStarts,formatDuration} = require('../src/call-duration.ts')

test('call timer shows minutes then hours without wrapping at midnight',()=>{
  for (const [ms,expected] of [[-1,'0:00'],[5900,'0:05'],[60000,'1:00'],[3599999,'59:59'],[3600000,'1:00:00'],[90061000,'25:01:01']])
    assert.equal(formatDuration(ms),expected)
})

test('elapsed time can predate client startup and is scoped to visible, occupied channels',()=>{
  const member = {room:'games',online:true,call_elapsed_ms:90000}
  const starts = callStarts([member,{...member,room:'other',call_elapsed_ms:5000},
    {...member,room:'',call_elapsed_ms:1000},{...member,room:'away',online:false}],100)
  assert.equal(formatDuration(1100-starts.get('games')),'1:31')
  assert.equal(formatDuration(1100-starts.get('other')),'0:06')
  assert.equal(starts.size,2)
  assert.equal(callStarts([],2100).size,0)
})
