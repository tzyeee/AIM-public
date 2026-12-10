import { callCloudFunction } from './cloudCall.js'

// utils/cloudSportHistorySync.js
let userId = 'anonymous'
export function setUserId(id) { userId = id || 'anonymous' }

const getCtx = () => {
  const user = uni.getStorageSync('userInfo') || {}
  return {
    firmwareMac: (user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase(),
    profileId: user.activeProfileId || '',
    token: uni.getStorageSync('authToken') || ''
  }
}

export async function syncSportHistoryPage(records, cursor) {
  if (!Array.isArray(records) || !records.length) return { code: 0, added: 0 }
  const ctx = getCtx()
  if (!userId || userId === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return { code: 1 }

  try {
    const res = await callCloudFunction({
      name: 'sportHistorySync',
      data: {
        action: 'syncPage',
        userId,
        firmwareMac: ctx.firmwareMac,
        profileId: ctx.profileId,
        records,
        cursor,
        uniIdToken: ctx.token
      }
    })
    const result=(res && res.result) || { code: 1 }
    if(result.code===0)uni.$emit('sport-records-synced',{reason:'device-history',recovered:result.recovered||0,recoveries:result.recoveries||[]})
    return result
  } catch (e) {
    return { code: 1, msg: e.message || String(e) }
  }
}

export async function getSportHistoryCursor() {
  const ctx = getCtx()
  if (!userId || userId === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return null
  try {
    const res = await callCloudFunction({
      name: 'sportHistorySync',
      data: { action: 'getCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, uniIdToken: ctx.token }
    })
    const r = (res && res.result) || {}
    return r.code === 0 ? (r.data || null) : null
  } catch (e) { return null }
}

export async function updateSportHistoryCursor(cursor) {
  const ctx = getCtx()
  if (!userId || userId === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return
  try {
    await callCloudFunction({
      name: 'sportHistorySync',
      data: {
        action: 'updateCursor', userId,
        firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
        cursor, uniIdToken: ctx.token
      }
    })
  } catch (e) {}
}

export async function resetSportHistoryCursor() {
  const ctx = getCtx()
  if (!userId || userId === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return
  try {
    await callCloudFunction({
      name: 'sportHistorySync',
      data: {
        action: 'resetCursor', userId,
        firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
        uniIdToken: ctx.token
      }
    })
  } catch (e) {}
}

// 从云端拉取运动记录（跨设备查看）
export async function fetchRemoteSportRecords(limit = 100) {
  const ctx = getCtx()
  if (!userId || userId === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return []
  try {
    const res = await callCloudFunction({
      name: 'getSportRecords',
      data: {
        userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
        limit
      }
    })
    const r = (res && res.result) || {}
    return r.code === 0 ? (r.data || []) : []
  } catch (e) { return [] }
}