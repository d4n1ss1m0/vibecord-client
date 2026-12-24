const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const api = {}
runInNewContext(ts.transpile(readFileSync(require.resolve('../src/stream-layout.ts'), 'utf8'),
  { module: ts.ModuleKind.CommonJS }), { exports: api })

test('two streams use the long axis and four streams share a 2 by 2 grid', () => {
  assert.equal(api.streamLayout(2, 1400, 500).columns, 2)
  assert.equal(api.streamLayout(2, 480, 700).rows, 2)
  assert.equal(api.streamLayout(4, 1200, 680).columns, 2)
})

test('one to six streams fit and maximize picture size with eight pixel gaps', () => {
  for (const [w, h] of [[350, 320], [550, 525], [820, 520], [1650, 820]]) {
    for (let count = 1; count <= 6; count++) {
      const { columns, rows } = api.streamLayout(count, w, h)
      assert.ok(columns * rows >= count)
      const size = (x, y) => Math.min((w - 8 * (x - 1)) / x, (h - 8 * (y - 1)) / y * 16 / 9)
      assert.ok(size(columns, rows) > 0)
      for (let c = 1; c <= count; c++)
        assert.ok(size(columns, rows) >= size(c, Math.ceil(count / c)))
    }
  }
})
