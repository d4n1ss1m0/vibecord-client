const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')

test('preview rejects audio and detaches without stopping the published video', () => {
  const source = readFileSync(require.resolve('../src/preview.ts'), 'utf8')
  const api = {}
  runInNewContext(ts.transpile(source, { module: ts.ModuleKind.CommonJS }), {
    exports: api, MediaStream: class { constructor(tracks) { this.tracks = tracks } }
  })
  const player = { muted: false, srcObject: null }
  const video = { kind: 'video', stop: () => assert.fail('publisher owns video') }
  api.attachPreview(player, { kind: 'audio' })
  assert.equal(player.srcObject, null)
  const detach = api.attachPreview(player, video)
  assert.equal(player.muted, true)
  assert.equal(player.srcObject.tracks.length, 1)
  assert.equal(player.srcObject.tracks[0], video)
  detach()
  assert.equal(player.srcObject, null)
})
