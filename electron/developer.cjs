const {memberID} = require('./presence.cjs')
const route = '/api/v1/chat/developer'
function setupDeveloper({ipcMain, trusted, token, request}) {
  function session(event) {
    if (!trusted(event.senderFrame) || !token()) throw Error('unauthorized')
    return token()
  }
  ipcMain.handle('developer:overview', event => request(route, undefined, session(event), 'GET'))
  ipcMain.handle('developer:action', (event, input) => {
    const key = session(event)
    const invalid = () => { throw Error('invalid_request') }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid()
    const {action,user,session:id,password,confirm,body,version} = input
    if (action === 'announce') {
      if (typeof body !== 'string' || [...body].length > 500 || !Number.isSafeInteger(version) || version < 0) return invalid()
      return request(route,{action,body,version},key)
    }
    if (typeof user !== 'string' || !memberID.test(user)) return invalid()
    if (action === 'unlock') return request(route,{action,user},key)
    if (action === 'revoke') {
      if (id !== undefined && (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) return invalid()
      return request(route,{action,user,session:id},key)
    }
    if (!['password','suspend','resume'].includes(action) || typeof confirm !== 'string' || !confirm || [...confirm].length > 128) return invalid()
    if (action !== 'password') return request(route,{action,user,confirm},key)
    if (typeof password !== 'string' || [...password].length < 12 || [...password].length > 128) return invalid()
    return request(route,{action,user,confirm,password},key)
  })
}
module.exports = {setupDeveloper}
