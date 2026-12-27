const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { runInNewContext } = require('node:vm')

test('Electron grants interactive fullscreen to the local viewer only', async () => {
  const dir = path.join(__dirname, '../electron')
  const page = pathToFileURL(path.resolve(dir, '../dist/index.html')).href
  let url = page, check, request
  const contents = { getURL: () => url, get url() { return url }, mainFrame: null, setWindowOpenHandler() {}, on() {} }
  contents.mainFrame = contents
  const session = {
    webRequest: { onBeforeRequest() {} }, setDisplayMediaRequestHandler() {},
    setPermissionCheckHandler(fn) { check = fn }, setPermissionRequestHandler(fn) { request = fn }
  }
  const electron = {
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    app: { getVersion:()=>require('../package.json').version, requestSingleInstanceLock:()=>true, getAppPath:()=>dir, whenReady: () => Promise.resolve(), getPath: () => '/tmp/vibecord-test', on() {}, quit() {} },
    ipcMain: { handle() {}, on() {} }, session: { defaultSession: session },
    BrowserWindow: class { webContents = contents; isDestroyed() { return false } loadFile() {} },
    dialog: { showErrorBox() {}, showMessageBox: async () => ({ response: 0 }) },
  }
  runInNewContext(readFileSync(path.join(dir, 'main.cjs'), 'utf8'), {
    __dirname: dir, URL, process: { argv: [], env: { MEDIA_ORIGIN: 'https://test.example' } },
    require: id => id === 'electron' ? electron : require(id.startsWith('.') ? path.join(dir, id) : id)
  })
  await new Promise(resolve => setImmediate(resolve))
  function verify(wc, mainFrame, perm, expected) {
    const details = { isMainFrame: mainFrame }
    assert.equal(check(wc, perm, '', details), expected)
    let decision
    request(wc, perm, result => { decision = result }, details)
    assert.equal(decision, expected)
  }
  verify(contents, true, 'fullscreen', true)
  verify(contents, false, 'fullscreen', false)
  verify({}, true, 'fullscreen', false)
  verify(contents, true, 'automatic-fullscreen', false)
  url = 'https://untrusted.example'
  verify(contents, true, 'fullscreen', false)
})
