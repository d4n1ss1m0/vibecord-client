const assert = require('node:assert/strict')
const test = require('node:test')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { runInNewContext } = require('node:vm')

async function loadWindow(overrides = {}) {
  const dir = path.join(__dirname, '../electron')
  const page = pathToFileURL(path.resolve(dir, '../dist/index.html')).href
  let url = page, check, request
  const contents = { getURL: () => url, get url() { return url }, mainFrame: null, setWindowOpenHandler() {}, on() {}, ...overrides.contents }
  contents.mainFrame = contents
  const session = {
    webRequest: { onBeforeRequest() {} }, setDisplayMediaRequestHandler() {},
    setPermissionCheckHandler(fn) { check = fn }, setPermissionRequestHandler(fn) { request = fn }
  }
  const electron = {
    Menu: overrides.Menu,
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    app: { getVersion:()=>require('../package.json').version, requestSingleInstanceLock:()=>true, getAppPath:()=>dir, whenReady: () => Promise.resolve(), getPath: () => '/tmp/vibecord-test', on() {}, quit() {} },
    ipcMain: { handle() {}, on() {} }, session: { defaultSession: session },
    BrowserWindow: class { webContents = contents; on() {} isDestroyed() { return false } loadFile() {} },
    dialog: { showErrorBox() {}, showMessageBox: async () => ({ response: 0 }) },
  }
  runInNewContext(readFileSync(path.join(dir, 'main.cjs'), 'utf8'), {
    __dirname: dir, URL, process: { argv: [], env: { MEDIA_ORIGIN: 'https://test.example' } },
    require: id => id === 'electron' ? electron : require(id.startsWith('.') ? path.join(dir, id) : id)
  })
  await new Promise(resolve => setImmediate(resolve))
  return { contents, check, request, navigate: target => { url = target } }
}

test('Electron grants interactive fullscreen to the local viewer only', async () => {
  const { contents, check, request, navigate } = await loadWindow()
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
  navigate('https://untrusted.example')
  verify(contents, true, 'fullscreen', false)
})

test('right-click copies loaded preview pixels only after choosing the menu action', async () => {
  const copies = [], menus = []
  let contextMenu
  const { contents, navigate } = await loadWindow({
    contents: {
      on(name, callback) { if (name === 'context-menu') contextMenu = callback },
      isDestroyed: () => false,
      copyImageAt: (x, y) => copies.push([x, y])
    },
    Menu: { buildFromTemplate: items => ({ popup: () => menus.push(items) }) }
  })
  const open = extra => contextMenu({ preventDefault() {} }, {
    frame: contents, mediaType: 'image', hasImageContents: true, srcURL: 'blob:null/preview',
    x: 45, y: 120, ...extra
  })
  open({ frame: null })
  open({ mediaType: 'video' })
  open({ hasImageContents: false })
  open({ srcURL: 'file:///asset.png' })
  assert.equal(menus.length, 0)
  open({})
  assert.equal(menus[0][0].label, 'Копировать изображение')
  assert.deepEqual(copies, [])
  menus[0][0].click()
  assert.deepEqual(copies, [[45, 120]])
  open({ srcURL: 'https://example.test/image.png' })
  navigate('https://untrusted.example')
  menus[1][0].click()
  assert.equal(copies.length, 1)
})
