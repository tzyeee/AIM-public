'use strict'

function reject(code, message, reason) {
  const error = new Error(message)
  error.code = code
  error.reason = reason
  throw error
}

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

// All identity is resolved for this invocation. No user/token cache is shared
// between concurrent requests, and internal callers receive no client-settable
// bypass flag. Read access includes this account's previously owned history.
async function authorize(db, event, { location = '', write = false } = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) reject(400, '请求格式不正确', 'INVALID_REQUEST')
  const input = location ? event[location] : event
  if (!input || typeof input !== 'object' || Array.isArray(input)) reject(400, '缺少数据归属参数', 'MISSING_IDENTITY')
  const token = event.token || event.uniIdToken
  if (typeof token !== 'string' || !token || token.length > 2048) reject(401, '请重新登录后同步', 'LOGIN_REQUIRED')
  const sessions = await db.collection('sessions').where({ token, expireAt: db.command.gt(Date.now()), revoked: db.command.neq(true) }).limit(1).get()
  const session = (sessions.data || [])[0]
  if (!session || typeof session.userId !== 'string') reject(401, '登录已失效，请重新登录', 'SESSION_EXPIRED')
  const userId = session.userId
  const result = await db.collection('users').doc(userId).get()
  const user = (result.data || [])[0]
  if (!user || user.deletedAt) reject(401, '账号不存在或已注销', 'ACCOUNT_UNAVAILABLE')
  for (const request of input === event ? [input] : [event, input]) {
    if (request.userId != null && request.userId !== userId) reject(403, '登录账号与请求归属不一致', 'ACCOUNT_MISMATCH')
  }
  const profileId = input.profileId || event.profileId || user.activeProfileId
  if (typeof profileId !== 'string' || !profileId) reject(400, '请先保存个人信息', 'PROFILE_REQUIRED')
  const profiles = await db.collection('profiles').where({ _id: profileId, userId }).limit(1).get()
  const profile = (profiles.data || [])[0]
  if (!profile || profile.isDeleted === true) reject(403, '个人档案不属于当前账号或已停用', 'PROFILE_OWNER_MISMATCH')
  const firmwareMac = normalizeMac(input.firmwareMac || input.deviceMac || event.firmwareMac || event.deviceMac)
  if (!firmwareMac) reject(400, '手环 MAC 格式不正确', 'INVALID_DEVICE_MAC')
  for (const request of input === event ? [input] : [event, input]) {
    if (request.profileId != null && request.profileId !== profileId) reject(403, '个人档案参数不一致', 'PROFILE_MISMATCH')
    for (const field of ['firmwareMac', 'deviceMac']) {
      if (request[field] != null && normalizeMac(request[field]) !== firmwareMac) reject(403, '手环归属参数不一致', 'DEVICE_MISMATCH')
    }
  }
  const mutatesMeasurements = typeof write === 'function' ? write(event) : write
  if (mutatesMeasurements) {
    const bindings = await db.collection('devices').where({ userId }).limit(2).get()
    const rows = bindings.data || []
    if (rows.length !== 1 || normalizeMac(rows[0].firmwareMac) !== firmwareMac) {
      reject(403, '手环绑定已变化，请刷新账号绑定状态', 'DEVICE_BINDING_CHANGED')
    }
  }
  const identity = { userId, profileId, firmwareMac, deviceMac: firmwareMac }
  const checkRecord = row => {
    if (!row || typeof row !== 'object') return
    for (const key of ['userId', 'profileId']) if (row[key] != null && row[key] !== identity[key]) reject(403, '记录归属与登录账号不一致', 'RECORD_OWNER_MISMATCH')
    for (const key of ['firmwareMac', 'deviceMac']) if (row[key] != null && normalizeMac(row[key]) !== firmwareMac) reject(403, '记录手环与请求不一致', 'RECORD_DEVICE_MISMATCH')
  }
  for (const container of input === event ? [input] : [event, input]) {
    for (const key of ['doc', 'record']) checkRecord(container[key])
    for (const key of ['docs', 'records']) if (Array.isArray(container[key])) container[key].forEach(checkRecord)
  }
  const normalized = { ...event, userId, token }
  if (location) normalized[location] = { ...input, ...identity }
  else Object.assign(normalized, identity)
  return { event: normalized, identity, user, profile }
}

function withOwnerAuth(db, handler, options = {}) {
  return async (event = {}, context) => {
    try {
      const authenticated = await authorize(db, event, options)
      return await handler(authenticated.event, context)
    } catch (error) {
      const code = [400, 401, 403].includes(error.code) ? error.code : 500
      return { code, msg: code === 500 ? '请求未完成，请稍后重试' : error.message,
        reason: error.reason || 'REQUEST_FAILED', data: [], hasMore: false, retryable: code === 500 }
    }
  }
}

module.exports = { authorize, withOwnerAuth, normalizeMac }