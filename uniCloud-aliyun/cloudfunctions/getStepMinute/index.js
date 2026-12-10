'use strict'
const db = uniCloud.database()
const _ = db.command

exports.main = async (event) => {
  const { userId, firmwareMac, profileId, startTs, endTs, pageSize = 500, cursorTs } = event || {}
  if (!userId || !firmwareMac || !profileId) return { code: -1, msg: 'missing params', data: [], hasMore: false }
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || startTs > endTs) return { code: -1, msg: 'invalid time range', data: [], hasMore: false }

  const size = Math.min(Math.max(Number(pageSize) || 500, 1), 1000)
  const useCursor = Number.isFinite(cursorTs) && cursorTs > 0

  try {
    let where
    if (useCursor) {
      where = { userId, firmwareMac, profileId, ts: _.gt(cursorTs).and(_.lte(endTs)) }
    } else {
      where = { userId, firmwareMac, profileId, ts: _.gte(startTs).and(_.lte(endTs)) }
    }

    const res = await db.collection('step_minute').where(where).orderBy('ts', 'asc').limit(size).get()
    const rawData = res.data || []
    const data = rawData.map(r => ({
      ts: Number(r.ts) || 0,
      dateKey: r.dateKey || '',
      hour: Number(r.hour) || 0,
      minute: Number(r.minute) || 0,
      steps: Math.max(0, Number(r.steps) || 0),
      source: r.source || ''
    }))

    const hasMore = rawData.length === size
    const nextCursorTs = rawData.length ? Number(rawData[rawData.length - 1].ts) : (useCursor ? cursorTs : startTs)

    return { code: 0, data, hasMore, cursorTs: nextCursorTs }
  } catch (e) {
    return { code: -1, msg: e.message, data: [], hasMore: false }
  }
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})