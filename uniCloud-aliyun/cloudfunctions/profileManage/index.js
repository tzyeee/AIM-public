'use strict'
const db = uniCloud.database()
const dbCmd = db.command

const USERS = 'users'
const SESSIONS = 'sessions'
const PROFILES = 'profiles'
const DEVICES = 'devices'
const crypto = require('crypto')

async function verifyToken(token) {
  if (!token) return null
  const r = await db.collection(SESSIONS)
    .where({ token, expireAt: dbCmd.gt(Date.now()), revoked: dbCmd.neq(true) })
    .limit(1).get()
  return r.data.length ? r.data[0] : null
}

function normalizeName(name) {
  return String(name || '').replace(/\s+/g, '')
}

// 选填字段归一化：undefined = 本次不改；null / '' = 清空；数字 = 有效值
function normalizeOptionalNumber(v) {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

exports.main = async (event) => {
  const action = event.action
  try {
    const s = await verifyToken(event.token)
    if (!s || s.userId !== event.userId) return { code: 401, msg: '登录已失效' }

    if (action === 'get') return await getProfile(event)
    if (action === 'update') return await updateProfile(event)
    if (action === 'createAndActivate') return await createAndActivate(event)
    return { code: -1, msg: '未知 action: ' + action }
  } catch (e) {
    console.error('[profileManage]', action, e)
    return { code: -1, msg: e.message || String(e) }
  }
}

async function getProfile(event) {
  const r = await db.collection(PROFILES).doc(event.profileId).get()
  if (!r.data || !r.data.length) return { code: 3001, msg: '档案不存在' }
  const p = r.data[0]
  if (p.userId !== event.userId) return { code: 403, msg: '无权访问' }

  return {
    code: 0,
    data: {
      profileId: p._id,
      name: p.name || '',
      birthDate: p.birthDate || '',
      gender: p.gender || '',
      height: p.height || 0,
      weight: p.weight || 0,
      isActive: !!p.isActive,
      restingHr: Number(p.restingHr) || 0,
      restingHrUpdatedAt: Number(p.restingHrUpdatedAt) || 0,
      hrRest: p.hrRest != null ? Number(p.hrRest) : null,
      vo2max: p.vo2max != null ? Number(p.vo2max) : null
    }
  }
}

async function updateProfile(event) {
  const p = event.profile || {}
  const ex = await db.collection(PROFILES).doc(event.profileId).get()
  if (!ex.data || !ex.data.length) return { code: 3001, msg: '档案不存在' }
  if (ex.data[0].userId !== event.userId) return { code: 403, msg: '无权操作' }

  const oldProfile = ex.data[0]
  const oldNameRaw = String(oldProfile.name || '')
  const newNameRaw = String(p.name || '').trim()

  const oldNameKey = normalizeName(oldNameRaw)
  const newNameKey = normalizeName(newNameRaw)

  const now = Date.now()

  if (!newNameKey) return { code: 400, msg: '佩戴者姓名不能为空' }

  // 选填字段归一化（undefined = 本次不提交；null = 清空；数字 = 设置）
  const nextHrRest = normalizeOptionalNumber(p.hrRest)
  const nextVo2max = normalizeOptionalNumber(p.vo2max)

  if (oldNameKey !== newNameKey) {
    // —— 换人：老档案作废，新建档案 ——
    await db.collection(PROFILES).doc(event.profileId).update({
      firmwareMac: '', isActive: false, isDeleted: true, updatedAt: now
    })

    const user = await db.collection(USERS).doc(event.userId).get()
    const firmwareMac = user.data && user.data[0] ? (user.data[0].boundDeviceMac || '') : ''

    const res = await db.collection(PROFILES).add({
      userId: event.userId, firmwareMac, name: newNameRaw,
      birthDate: String(p.birthDate || ''), gender: String(p.gender || ''),
      height: Number(p.height) || 0, weight: Number(p.weight) || 0,
      restingHr: 0, restingHrUpdatedAt: 0, restingHrWeekKey: '',
      hrRest: nextHrRest !== undefined ? nextHrRest : null,
      vo2max: nextVo2max !== undefined ? nextVo2max : null,
      isActive: true, isDeleted: false, createdAt: now, updatedAt: now
    })

    await db.collection(USERS).doc(event.userId).update({ activeProfileId: res.id })

    if (firmwareMac) {
      await db.collection(DEVICES).where({ userId: event.userId, firmwareMac }).update({ activeProfileId: res.id, updatedAt: now })
    }

    return { code: 0, data: { isSwitched: true, newProfileId: res.id, msg: '检测到换人，已重新绑定手环' } }
  }

  // —— 同一人：原地更新 ——
  const patch = {
    name: newNameRaw,
    birthDate: p.birthDate !== undefined ? String(p.birthDate) : oldProfile.birthDate,
    gender: p.gender !== undefined ? String(p.gender) : oldProfile.gender,
    height: p.height !== undefined ? (Number(p.height) || 0) : oldProfile.height,
    weight: p.weight !== undefined ? (Number(p.weight) || 0) : oldProfile.weight,
    // undefined → 保留老值；null → 清空；数字 → 设置
    hrRest: nextHrRest !== undefined ? nextHrRest : (oldProfile.hrRest != null ? oldProfile.hrRest : null),
    vo2max: nextVo2max !== undefined ? nextVo2max : (oldProfile.vo2max != null ? oldProfile.vo2max : null),
    updatedAt: now
  }
  await db.collection(PROFILES).doc(event.profileId).update(patch)

  return { code: 0, data: { isSwitched: false } }
}

async function createAndActivate(event) {
  const p = event.profile || {}
  const user = await db.collection(USERS).doc(event.userId).get()
  if (!user.data || !user.data.length) return { code: 401, msg: '用户不存在' }
  const u = user.data[0]
  const firmwareMac = u.boundDeviceMac || ''
  if (u.activeProfileId) {
    const active = await db.collection(PROFILES).where({_id:u.activeProfileId,userId:event.userId,isDeleted:dbCmd.neq(true)}).limit(1).get()
    if ((active.data || []).length) return {code:0,data:{profileId:u.activeProfileId,profile:active.data[0],isExisting:true}}
  }

  const nextHrRest = normalizeOptionalNumber(p.hrRest)
  const nextVo2max = normalizeOptionalNumber(p.vo2max)

  const now = Date.now()
  const initialId = 'profile_' + crypto.createHash('sha256').update('initial:' + event.userId + ':' + String(u.salt || u.passwordHash || '')).digest('hex').slice(0,32)
  const res = {id:initialId}
  try { await db.collection(PROFILES).add({
    _id: initialId,
    userId: event.userId, firmwareMac, name: String(p.name || ''),
    birthDate: String(p.birthDate || ''), gender: String(p.gender || ''),
    height: Number(p.height) || 0, weight: Number(p.weight) || 0,
    restingHr: 0, restingHrUpdatedAt: 0, restingHrWeekKey: '',
    hrRest: nextHrRest !== undefined ? nextHrRest : null,
    vo2max: nextVo2max !== undefined ? nextVo2max : null,
    isActive: true, isDeleted: false, createdAt: now, updatedAt: now
  }) } catch (error) {
    const current = await db.collection(PROFILES).where({_id:initialId,userId:event.userId,isDeleted:dbCmd.neq(true)}).limit(1).get()
    if (!(current.data || []).length) throw error
  }

  await db.collection(PROFILES).where({ userId: event.userId, _id: dbCmd.neq(res.id) }).update({ isActive: false, isDeleted: true, updatedAt: now })
  await db.collection(USERS).doc(event.userId).update({ activeProfileId: res.id })

  if (firmwareMac) {
    await db.collection(DEVICES).where({ userId: event.userId, firmwareMac }).update({ activeProfileId: res.id, updatedAt: now })
  }

  const profile = await db.collection(PROFILES).doc(res.id).get()
  return { code: 0, data: { profileId: res.id, profile: (profile.data || [])[0], isExisting: true } }
}