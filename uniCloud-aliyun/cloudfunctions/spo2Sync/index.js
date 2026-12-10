'use strict'
const db = uniCloud.database()
const { withOwnerAuth } = require('aim-account-auth')
const { mergeDocument, mergeHistoryCursor } = require('aim-owner-labels')
const validTs = ts => Number.isSafeInteger(ts) && ts >= Date.UTC(2020, 0, 1) && ts <= Date.now() + 86400000
const dayFields = ts => { const d = new Date(ts + 8 * 3600000); return { dateKey: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() } }

exports.main = withOwnerAuth(db, async event => {
  const { userId, profileId, firmwareMac, action, cursor } = event
  const identity = { userId, profileId, firmwareMac }
  const cursorType = event.cursorType || '0x66'
  if (!['0x66', '0x67'].includes(cursorType)) return { code: 400, msg: '血氧游标类型不正确' }
  if (action === 'getCursor') {
    const result = await db.collection('sync_state').where({ ...identity, source: cursorType }).limit(1).get()
    return { code: 0, data: (result.data || [])[0] || null }
  }
  if (action === 'updateCursor') { await mergeHistoryCursor(db, identity, cursorType, cursor); return { code: 0 } }
  if (action === 'resetCursor') {
    await db.collection('sync_state').where({ ...identity, source: cursorType }).remove()
    return { code: 0 }
  }
  if (!['syncPage', 'syncRealtime', 'syncManual'].includes(action)) return { code: 400, msg: '不支持的血氧操作' }
  const records = action === 'syncManual' ? [event.record] : event.records
  if (!Array.isArray(records) || records.length > 1000) return { code: 400, msg: '血氧记录格式不正确' }
  let added = 0, updated = 0, skipped = 0
  for (const record of records) {
    if (!record || typeof record !== 'object') { skipped++; continue }
    const ts = Number(record.ts), spo2 = Number(record.spo2)
    if (!validTs(ts) || !Number.isFinite(spo2) || spo2 <= 0 || spo2 > 100) { skipped++; continue }
    const source = action === 'syncPage' ? '0x66' : action === 'syncRealtime' ? '0x09' : record.source === '0x67' ? '0x67' : '0x28'
    const doc = { ...identity, deviceMac: firmwareMac, ...dayFields(ts), ts, spo2, source, isValid: true,
      readDataNo: Number(record.dataNo) || 0, mode: Math.round(Number(record.mode) || 0),
      durationSec: Math.round(Number(record.durationSec) || 0), measureType: 'spo2', updatedAt: Date.now() }
    const result = await mergeDocument(db, { collection: 'spo2_records', query: { ...identity, ts, source }, merge: () => doc })
    if (result.kind === 'created') added++; else updated++
  }
  if (skipped) return { code: 207, msg: '部分血氧记录无效，未推进游标', added, updated, skipped }
  if (cursor) await mergeHistoryCursor(db, identity, action === 'syncPage' ? '0x66' : '0x67', cursor)
  return { code: 0, added, updated, skipped }
}, { write: event => event.action !== 'getCursor' })