'use strict'

const db = uniCloud.database()
const dbCmd = db.command
const USERS = 'users'
const SESSIONS = 'sessions'
const DEVICES = 'devices'
const PROFILES = 'profiles'
const crypto = require('crypto')

// A short, per-account lease serializes bind/unbind across phones. No global
// lock is shared by different wearers; contention is bounded and retryable.
// The function timeout is 60s; a crashed invocation releases its lease in 120s.
async function mutateBinding(userId, work) {
  const leaseId = crypto.randomBytes(16).toString('hex')
  let acquired = false
  for (let attempt = 0; attempt < 16; attempt++) {
    const user = await readUser(userId)
    if (!user || user.deletedAt) return { code: 404, msg: '账号不存在' }
    if (user.bindingLeaseId && Number(user.bindingLeaseUntil) > Date.now()) continue
    const expected = user.bindingLeaseId === undefined ? dbCmd.exists(false) : user.bindingLeaseId
    const changed = await db.collection(USERS).where({ _id: userId, bindingLeaseId: expected })
      .update({ bindingLeaseId: leaseId, bindingLeaseUntil: Date.now() + 120000 })
    if (changed.updated === 1) { acquired = true; break }
  }
  if (!acquired) return { code: 409, reason: 'BINDING_BUSY', retryable: true, msg: '另一台手机正在修改此账号的手环绑定，请稍后重试' }
  try { return await work(await readUser(userId)) }
  finally {
    await db.collection(USERS).where({ _id: userId, bindingLeaseId: leaseId })
      .update({ bindingLeaseId: '', bindingLeaseUntil: 0 })
  }
}

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

async function verifyToken(token) {
  if (typeof token !== 'string' || !token) return null
  const r = await db.collection(SESSIONS).where({
    token,
    expireAt: dbCmd.gt(Date.now()),
    revoked: dbCmd.neq(true)
  }).limit(1).get()
  return r.data && r.data.length ? r.data[0] : null
}

async function readUser(userId) {
  if(typeof userId!=='string'||!userId)return null
  const r = await db.collection(USERS).doc(userId).get()
  return r.data && r.data[0] ? r.data[0] : null
}

async function ownsProfile(userId, profileId) {
  if (!profileId) return true
  const r = await db.collection(PROFILES)
    .where({ _id: profileId, userId }).limit(1).get()
  return !!(r.data && r.data.length)
}

exports.main = async (event = {}) => {
  const action = event.action
  try {
    if (typeof event.userId !== 'string' || !event.userId) {
      return { code: 401, msg: '请先登录' }
    }
    const session = await verifyToken(event.token)
    if (!session || session.userId !== event.userId) {
      return { code: 401, msg: '登录已失效' }
    }
    const user = await readUser(event.userId)
    if (!user || user.deletedAt) return { code: 404, msg: '账号不存在' }

    if (action === 'getBound') return await mutateBinding(user._id, fresh => getBound(event, fresh))
    if (!['bind', 'unbind', 'updateInfo'].includes(action)) {
      return { code: 400, msg: '未知操作' }
    }
    const firmwareMac = normalizeMac(event.firmwareMac)
    if (!firmwareMac) return { code: 400, msg: '手环 MAC 格式不正确' }
    const args = { ...event, firmwareMac }
    if (action === 'bind') return await mutateBinding(user._id, fresh => bindDevice(args, fresh, session))
    if (action === 'unbind') return await mutateBinding(user._id, fresh => unbindDevice(args, fresh))
    return await updateDeviceInfo(args, user)
  } catch (e) {
    // 不输出 event，避免把登录令牌写入日志。
    console.error('[deviceBind]', action, e.message || String(e))
    return { code: -1, msg: '设备操作未完成，请重试' }
  }
}

async function bindingBelongsTo(row, user, session, firmwareMac) {
  if (row.userId === user._id) return true
  // Only login can create this proof, after checking the password of EVERY
  // duplicate account. Never accept alias IDs or usernames from the client.
  if (Array.isArray(session.verifiedAccountIds) && session.verifiedAccountIds.includes(row.userId)) return true
  // Legacy username-as-userId is repairable only when both the authenticated
  // account's persisted binding and the owned profile corroborate this MAC.
  if (await readUser(row.userId)) return false
  if (normalizeMac(user.boundDeviceMac) !== firmwareMac || !user.activeProfileId) return false
  if (row.userId !== user.username && row.activeProfileId !== user.activeProfileId) return false
  const result = await db.collection(PROFILES).where({ _id: user.activeProfileId, userId: user._id }).limit(1).get()
  return !!(result.data && result.data[0] && normalizeMac(result.data[0].firmwareMac) === firmwareMac)
}

async function findMacBindings(firmwareMac) {
  const compact = firmwareMac.replace(/:/g, '')
  const variants = [...new Set([firmwareMac, firmwareMac.toLowerCase(), compact, compact.toLowerCase(), firmwareMac.replace(/:/g, '-'), firmwareMac.toLowerCase().replace(/:/g, '-')])]
  return db.collection(DEVICES).where({ firmwareMac: dbCmd.in(variants) }).limit(1000).get()
}

async function bindDevice(event, user, session) {
  const { userId, firmwareMac } = event
  const displayName = String(event.displayName || '').trim().slice(0, 80) || firmwareMac
  const activeProfileId = user.activeProfileId || ''
  if (!await ownsProfile(userId, activeProfileId)) {
    return { code: 403, msg: '当前个人档案不属于此账号' }
  }

  const ex = await findMacBindings(firmwareMac)
  for (const row of ex.data) {
    if (!await bindingBelongsTo(row, user, session, firmwareMac)) {
      const original = await readUser(row.userId)
      const orphan = !original || !!original.deletedAt
      return { code: 2001, msg: orphan
        ? '手环仍保留已删除或已注销账号的绑定，请在云端恢复原账号或修复这只手环的绑定关系'
        : '该手环的云端归属与当前登录账号不一致，请核查绑定记录；无需重新注册或清空历史',
        data: { reason: orphan ? 'ORPHAN_BINDING' : 'OWNER_MISMATCH', accountId: userId, firmwareMac } }
    }
  }
  if (ex.data.length > 1) {
    return { code: 409, msg: '同一账号存在重复手环记录，请核查 devices 表；历史数据已保留' }
  }

  const mine = await db.collection(DEVICES).where({ userId }).limit(1000).get()
  const oldDevices = mine.data.filter(d => normalizeMac(d.firmwareMac) !== firmwareMac)
  const currentMac = normalizeMac(user.boundDeviceMac)
  const changesDevice = oldDevices.length > 0 || (currentMac && currentMac !== firmwareMac)
  if (changesDevice && event.forceRebind !== true) {
    return {
      code: 2002,
      msg: '当前账号已绑定其他手环，请确认更换设备',
      data: { currentMac: currentMac || oldDevices[0].firmwareMac }
    }
  }

  if (oldDevices.length > 1) return { code: 409, msg: '账号存在多个旧绑定，请先核查 devices 表' }
  const now = Date.now()
  let reusedId = ''
  let action = 'updated'
  if (ex.data.length) {
    await db.collection(DEVICES).doc(ex.data[0]._id).update({
      firmwareMac, userId, displayName, activeProfileId, updatedAt: now,
      accountUsername: user.username || '', accountNickname: user.nickname || ''
    })
  } else if (oldDevices.length === 1) {
    // devices.userId 为唯一索引：换绑时更新本账号已有记录。
    reusedId = oldDevices[0]._id
    await db.collection(DEVICES).doc(reusedId).update({
      firmwareMac, userId, displayName, activeProfileId,
      firmwareVersion: '', firmwareBuildDate: '',
      batteryLevel: 0, chargingState: 0, voltageMv: 0,
      lastConnectedAt: 0, lastConnectedBy: '',
      createdAt: now, updatedAt: now
    })
    action = 'rebound'
  } else {
    const id = 'band_' + firmwareMac.replace(/:/g, '')
    try { await db.collection(DEVICES).add({
      _id: id,
      firmwareMac, userId, displayName, activeProfileId,
      accountUsername: user.username || '', accountNickname: user.nickname || '',
      firmwareVersion: '', firmwareBuildDate: '',
      batteryLevel: 0, chargingState: 0, voltageMv: 0,
      lastConnectedAt: 0, lastConnectedBy: '',
      createdAt: now, updatedAt: now
    }) } catch (error) {
      const concurrent = await db.collection(DEVICES).doc(id).get()
      const row = concurrent.data && concurrent.data[0]
      if (!row) {
        const current = await db.collection(DEVICES).where({ userId }).limit(1).get()
        if ((current.data || []).length) return { code: 2002, msg: '另一台手机已绑定手环，请刷新账号绑定状态后重试', data: {currentMac: current.data[0].firmwareMac} }
        throw error
      }
      if (row.userId !== userId || normalizeMac(row.firmwareMac) !== firmwareMac) {
        return { code: 2001, msg: '该手环已被其他账号绑定', data: { reason: 'OWNER_MISMATCH', accountId: userId, firmwareMac } }
      }
      // Another phone using the same account completed the same bind.
      action = 'updated'
    }
    action = 'created'
  }

  await db.collection(USERS).doc(userId).update({ boundDeviceMac: firmwareMac })
  if (activeProfileId) {
    await db.collection(PROFILES).where({ _id: activeProfileId, userId })
      .update({ firmwareMac, updatedAt: now })
  }

  // 新关系写入后再清理旧关系；不删除心率、步数、睡眠等历史数据。
  for (const old of oldDevices) {
    if (old._id !== reusedId) await db.collection(DEVICES).doc(old._id).remove()
    const oldMac = normalizeMac(old.firmwareMac)
    if (oldMac) {
      await db.collection(PROFILES).where({ userId, firmwareMac: oldMac })
        .update({ firmwareMac: '', updatedAt: now })
      try {
        await db.collection('sync_state').where({ userId, firmwareMac: oldMac }).remove()
      } catch (e) { console.warn('[deviceBind] 旧同步游标清理未完成') }
    }
  }

  return { code: 0, action, data: { firmwareMac, displayName, activeProfileId } }
}

async function unbindDevice(event, user) {
  const { userId, firmwareMac } = event
  const matches = await findMacBindings(firmwareMac)
  // A stale users pointer is never sufficient to remove somebody else's row.
  if (matches.data.some(d => d.userId !== userId)) {
    return { code: 2001, msg: '该手环绑定不属于当前账号，请恢复原账号后操作', data: { reason: 'OWNER_MISMATCH' } }
  }
  const rows = matches.data.filter(d => d.userId === userId)
  const isCurrent = normalizeMac(user.boundDeviceMac) === firmwareMac
  for (const d of rows) {
    await db.collection(DEVICES).where({ _id: d._id, userId, firmwareMac: d.firmwareMac }).remove()
  }
  // 解绑旧关系时，不清空账号已绑定的新手环。
  if (isCurrent) {
    await db.collection(USERS).where({ _id: userId, boundDeviceMac: user.boundDeviceMac })
      .update({ boundDeviceMac: '' })
  }
  const oldMacs = [...new Set([firmwareMac, ...rows.map(d => d.firmwareMac)])]
  await db.collection(PROFILES).where({ userId, firmwareMac: dbCmd.in(oldMacs) })
    .update({ firmwareMac: '', updatedAt: Date.now() })
  try {
    await db.collection('sync_state').where({ userId, firmwareMac }).remove()
  } catch (e) { console.warn('[deviceBind] 同步游标清理未完成') }
  return { code: 0, alreadyUnbound: rows.length === 0 && !isCurrent, data: { firmwareMac, boundDeviceMac: '' } }
}

async function getBound(event, user) {
  const r = await db.collection(DEVICES).where({ userId: event.userId }).limit(1000).get()
  const currentMac = normalizeMac(user.boundDeviceMac)
  let device = null
  // devices is authoritative. This repair shares the bind/unbind lease, so a
  // delayed getBound cannot resurrect a band just unbound by another phone.
  if (r.data.length === 1) {
    device = r.data[0]
    const actual = normalizeMac(device.firmwareMac)
    if (actual && actual !== currentMac) {
      const expected = user.boundDeviceMac === undefined ? dbCmd.exists(false) : user.boundDeviceMac
      await db.collection(USERS).where({ _id: event.userId, boundDeviceMac: expected }).update({ boundDeviceMac: actual })
    }
  } else if (currentMac) {
    const matches = r.data.filter(d => normalizeMac(d.firmwareMac) === currentMac)
    if (matches.length > 1 || r.data.some(d => normalizeMac(d.firmwareMac) !== currentMac)) {
      return { code: 409, msg: '账号存在不一致的设备绑定记录，请核查 users 和 devices 表' }
    }
    // users 有绑定、devices 缺记录时保留 MAC；后续 bind 可补齐本账号关系。
    device = matches[0] || { firmwareMac: currentMac, activeProfileId: user.activeProfileId || '' }
  } else if (r.data.length === 1) {
    device = r.data[0]
  } else if (r.data.length > 1) {
    return { code: 409, msg: '账号存在多个设备绑定记录，请先核查 devices 表' }
  }
  if (!device) return { code: 0, data: null }
  const firmwareMac = normalizeMac(device.firmwareMac)
  if (!firmwareMac) return { code: 409, msg: '云端手环 MAC 格式异常' }
  return {
    code: 0,
    data: {
      firmwareMac,
      displayName: device.displayName || firmwareMac,
      activeProfileId: device.activeProfileId || user.activeProfileId || '',
      firmwareVersion: device.firmwareVersion || '',
      batteryLevel: device.batteryLevel || 0,
      lastConnectedAt: device.lastConnectedAt || 0,
      lastConnectedBy: device.lastConnectedBy || ''
    }
  }
}

async function updateDeviceInfo(event, user) {
  const { userId, firmwareMac, profileId } = event
  if (normalizeMac(user.boundDeviceMac) !== firmwareMac) {
    return { code: 403, msg: '设备与账号当前绑定不一致，请重新读取绑定状态' }
  }
  const ex = await db.collection(DEVICES).where({ userId, firmwareMac }).limit(2).get()
  if (ex.data.length !== 1) {
    return { code: 409, msg: '设备绑定记录缺失或重复，请先完成绑定' }
  }
  const partial = event.partial
  if (!partial || typeof partial !== 'object' || Array.isArray(partial)) {
    return { code: 400, msg: '设备信息格式不正确' }
  }
  const doc = { updatedAt: Date.now() }
  for (const key of ['displayName', 'firmwareVersion', 'firmwareBuildDate', 'lastConnectedBy']) {
    if (partial[key] != null) doc[key] = String(partial[key]).slice(0, 100)
  }
  const bounds = {
    batteryLevel: [0, 100], chargingState: [0, 255],
    voltageMv: [0, 100000], lastConnectedAt: [0, 8640000000000000]
  }
  for (const key of Object.keys(bounds)) {
    if (partial[key] == null) continue
    const n = Number(partial[key])
    if (!Number.isFinite(n) || n < bounds[key][0] || n > bounds[key][1]) {
      return { code: 400, msg: '设备信息数值无效：' + key }
    }
    doc[key] = n
  }
  const nextProfileId = partial.activeProfileId != null
    ? String(partial.activeProfileId)
    : (profileId || user.activeProfileId || '')
  if (!await ownsProfile(userId, nextProfileId)) {
    return { code: 403, msg: '个人档案不属于当前账号' }
  }
  doc.activeProfileId = nextProfileId
  await db.collection(DEVICES).where({ _id: ex.data[0]._id, userId, firmwareMac }).update(doc)
  return { code: 0, action: 'update', id: ex.data[0]._id }
}