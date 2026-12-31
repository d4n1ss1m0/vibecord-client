const memberID = /^(?:[A-Za-z0-9_-]{22}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i

// Pre-0.11.1 servers reject registration-issued publisher IDs. Keep voice
// presence alive, and periodically try the full payload after a server upgrade.
function createHeartbeatSender(request, now = Date.now) {
  let retryAfter = 0
  return async ({join, ...body}, token) => {
    const route = '/api/v1/presence/heartbeat' + (join ? '?join=' + encodeURIComponent(join) : '')
    const post = data => request(route, data, token)
    const legacy = body.watching.some(id => id.length === 22 && memberID.test(id))
    if (!legacy) return post(body)
    const voiceOnly = {...body, watching:[]}
    if (now() < retryAfter) return post(voiceOnly)
    try {
      return await post(body)
    } catch (error) {
      if (error.message !== 'HTTP 400 invalid_request') throw error
      await post(voiceOnly)
      retryAfter = now() + 60000
    }
  }
}
module.exports = {createHeartbeatSender, memberID}
