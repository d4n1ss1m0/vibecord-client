const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const ts = require('typescript')
const api = {}
runInNewContext(ts.transpile(readFileSync('src/tile-color.ts','utf8'), {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}), {exports:api})
const tint = (...colors) => api.tileColor(new Uint8ClampedArray(colors.flat()))

test('voice tiles keep the dominant hue despite white, black and transparent pixels', () => {
  assert.equal(tint([255,255,255,255],[0,0,0,255],[255,0,0,0],[0,200,200,255]), 'rgb(25 71 71)')
  assert.equal(tint([255,0,0,255],[255,0,0,255],[0,0,255,255]), 'rgb(71 25 25)')
})

test('neutral avatars use a dark neutral background', () => {
  assert.equal(tint([252,252,252,255],[25,24,28,255]), '#32343b')
})
