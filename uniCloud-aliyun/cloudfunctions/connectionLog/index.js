'use strict'
const db = uniCloud.database()
const dbCmd = db.command

const SESSIONS = 'sessions'
const DEVICES = 'devices'
const LOGS = 'connection_logs'

async function verifyToken(token) {
  if (!token) return null
  const r = await db.collection(SESSIONS)
    .where({ token, expireAt: dbCmd.gt(Date.now()), revoked: dbCmd.neq(true) })
    .limit(1).get()
  return r.data.length ? r.data[0] : null
}

exports.main = async (event) => {
  const action = event.action
  try {
    const s = await verifyToken(event.token)
    if (!s || s.userId !== event.userId) return { code: 401, msg: '登录已失效' }

    if (action === 'logConnect') return await logConnect(event)
    if (action === 'logDisconnect') return await logDisconnect(event)
    if (action === 'list') return await listLogs(event)
    return { code: -1, msg: '未知 action: ' + action }
  } catch (e) {
    console.error('[connectionLog]', action, e)
    return { code: -1, msg: e.message || String(e) }
  }
}

async function logConnect(event) {
  const firmwareMac = String(event.firmwareMac || '').toUpperCase().trim()
  const deviceModel = String(event.deviceModel || '').trim()
  const platform = String(event.platform || '').trim()
  const profileId = String(event.profileId || '').trim()

  if (!firmwareMac) return { code: -1, msg: '缺少 firmwareMac' }

  const now = Date.now()
  const res = await db.collection(LOGS).add({
    userId: event.userId,
    firmwareMac,
    profileId,
    deviceModel,
    platform,
    connectedAt: now,
    disconnectedAt: 0
  })

  // 同步更新 devices 的最近连接信息
  await db.collection(DEVICES)
    .where({ userId: event.userId, firmwareMac })
    .update({
      lastConnectedAt: now,
      lastConnectedBy: deviceModel,
      activeProfileId: profileId || undefined,
      updatedAt: now
    })
    .catch(() => {})

  return { code: 0, data: { logId: res.id } }
}

async function logDisconnect(event) {
  const logId = event.logId
  if (!logId) return { code: -1, msg: '缺少 logId' }
  const ex = await db.collection(LOGS).doc(logId).get()
  if (!ex.data || !ex.data.length) return { code: -1, msg: '日志不存在' }
  if (ex.data[0].userId !== event.userId) return { code: 403, msg: '无权操作' }
  await db.collection(LOGS).doc(logId).update({ disconnectedAt: Date.now() })
  return { code: 0 }
}

async function listLogs(event) {
  const limit = Math.min(Math.max(Number(event.limit) || 20, 1), 100)
  const r = await db.collection(LOGS)
    .where({ userId: event.userId })
    .orderBy('connectedAt', 'desc')
    .limit(limit).get()
  return { code: 0, data: r.data || [] }
}