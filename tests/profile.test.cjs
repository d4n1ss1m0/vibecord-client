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
