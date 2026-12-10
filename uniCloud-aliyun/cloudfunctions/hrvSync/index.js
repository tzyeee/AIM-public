'use strict'
const db = uniCloud.database()
const { withOwnerAuth } = require('aim-account-auth')
const { mergeDocument, mergeHistoryCursor } = require('aim-owner-labels')
const validTs = ts => Number.isSafeInteger(ts) && ts >= Date.UTC(2020, 0, 1) && ts <= Date.now() + 86400000
const dayFields = ts => { const d = new Date(ts + 8 * 3600000); return { dateKey: d.toISOString().slice(0, 10), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() } }

exports.main = withOwnerAuth(db, async event => {
  const { userId, profileId, firmwareMac, action, records, cursor } = event
  const identity = { userId, profileId, firmwareMac }, source = '0x56'
  if (action === 'getCursor') {
    const result = await db.collection('sync_state').where({ ...identity, source }).limit(1).get()
    return { code: 0, data: (result.data || [])[0] || null }
  }
  if (action === 'updateCursor') { await mergeHistoryCursor(db, identity, source, cursor); return { code: 0 } }
  if (action !== 'syncPage' || !Array.isArray(records) || records.length > 1000) return { code: 400, msg: 'HRV 请求格式不正确' }
  let added = 0, updated = 0, skipped = 0
  for (const record of records) {
    const ts = Number(record.ts), hrv = Number(record.hrv)
    if (!validTs(ts) || !Number.isFinite(hrv) || hrv <= 0) { skipped++; continue }
    const doc = { ...identity, deviceMac: firmwareMac, ...dayFields(ts), ts, hrv, source, updatedAt: Date.now(),
      heartRate: Number(record.heartRate) || 0, stress: Number(record.stress != null ? record.stress : record.fatigue) || 0,
      fatigue: Number(record.fatigue != null ? record.fatigue : record.stress) || 0,
      bpSystolic: Number(record.bpSystolic != null ? record.bpSystolic : record.bpHigh) || 0,
      bpDiastolic: Number(record.bpDiastolic != null ? record.bpDiastolic : record.bpLow) || 0,
      vascularAging: Number(record.vascularAging) || 0, packetSeq: Number(record.packetSeq) || 0 }
    const result = await mergeDocument(db, { collection: 'hrv_records', query: { ...identity, ts, source }, merge: () => doc })
    if (result.kind === 'created') added++; else updated++
  }
  if (skipped) return { code: 207, msg: '部分HRV记录无效，未推进游标', added, updated, skipped }
  if (cursor) await mergeHistoryCursor(db, identity, source, cursor)
  return { code: 0, added, updated, skipped }
}, { write: event => event.action !== 'getCursor' })