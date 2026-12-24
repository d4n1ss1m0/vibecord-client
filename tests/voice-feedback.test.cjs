const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const { readFileSync, existsSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const { pathToFileURL } = require('node:url')
const path = require('node:path')

test('feedback follows the output device, cancels stale playback and respects silence', async () => {
  const api = {}, played = []
  let resume
  class Audio {
    constructor(url) {
      this.url = url
      assert.ok(existsSync(new URL(url)))
    }
    async setSinkId(id) {
      this.sink = id
      if (id === 'slow') await new Promise(resolve => { resume = resolve })
      if (id === 'missing') throw Error('unavailable')
    }
    play() { played.push(this) }
    pause() { this.paused = true }
  }
  const code = readFileSync(require.resolve('../src/voice-feedback.ts'), 'utf8')
  runInNewContext(ts.transpile(code, {module: ts.ModuleKind.CommonJS}), {
    exports: api, URL, Audio, document: {baseURI: pathToFileURL(path.resolve(__dirname, '../public/index.html')).href}
  })
  const pending = api.playCue('microphone_off', 'slow', 1)
  await api.playCue('microphone_on', 'phones', 0.5)
  resume()
  await pending
  assert.equal(played.length, 1)
  assert.equal(played[0].sink, 'phones')
  assert.equal(played[0].volume, 0.175)
  api.silenceCue()
  assert.equal(played[0].paused, true)
  await api.playCue('headphones_off', 'missing', 1)
  await api.playCue('headphones_on', '', 0)
  assert.equal(played.length, 1)
})
