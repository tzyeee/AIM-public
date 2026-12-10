'use strict'
const { getOwnerLabels } = require('aim-owner-labels')
const db = uniCloud.database(), _ = db.command
const TABLES = ['hr_minute', 'hr_raw_0x54', 'sleep_raw', 'sleep_minute', 'sleep_sessions',
  'step_daily', 'step_minute', 'step_segment', 'sport_records', 'sport_live', 'sport_gps_point', 'vo2max_tests']

// Resumable, authenticated metadata backfill. Measurements and ownership IDs
// are never changed, and the caller cannot select arbitrary database tables.
exports.main = async (event = {}) => {
  const { userId, profileId, token } = event
  const mac = String(event.firmwareMac || '').toUpperCase()
  if (!userId || !profileId || !token || !/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) return { code: 401, msg: 'missing identity' }
  const session = await db.collection('sessions').where({ token, userId, revoked: _.neq(true), expireAt: _.gt(Date.now()) }).limit(1).get()
  if (!(session.data || []).length) return { code: 401, msg: 'invalid session' }
  const identity = { userId, profileId, firmwareMac: mac }
  try {
    const labels = await getOwnerLabels(db, identity)
    if (!labels.ownerLabelVersion) return { code: 403, msg: 'account/profile not found' }
    const tableIndex = Number(event.tableIndex || 0), afterId = event.afterId || ''
    if (!Number.isInteger(tableIndex) || tableIndex < 0 || tableIndex >= TABLES.length || typeof afterId !== 'string' || afterId.length > 160) return { code: 400, msg: 'invalid cursor' }
    const query = { ...identity }
    if (afterId) query._id = _.gt(afterId)
    const col = db.collection(TABLES[tableIndex])
    const result = await col.where(query).orderBy('_id', 'asc').limit(100).get()
    const rows = result.data || []
    if (rows.length) await col.where({ ...identity, _id: _.in(rows.map(row => row._id)) }).update(labels)
    const nextTable = rows.length < 100 ? tableIndex + 1 : tableIndex
    return { code: 0, updated: rows.length, tableIndex: nextTable,
      afterId: nextTable === tableIndex ? rows[rows.length - 1]._id : '', done: nextTable === TABLES.length }
  } catch (e) { return { code: 500, msg: e.message || 'label backfill failed' } }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})