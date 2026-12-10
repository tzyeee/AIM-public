'use strict'
const db = uniCloud.database()

exports.main = async (event) => {
  const { userId, firmwareMac, profileId, sessionId, pageSize = 2000 } = event || {}
  if (!userId || !firmwareMac || !profileId || !sessionId) return { code: -1, msg: 'missing params', data: [] }

  const size = Math.min(Math.max(Number(pageSize) || 2000, 1), 5000)

  try {
    const res = await db.collection('sport_gps_point')
      .where({ userId, firmwareMac, profileId, sessionId })
      .orderBy('seq', 'asc')
      .limit(size)
      .field({ seq: true, ts: true, lat: true, lng: true, accuracy: true, speed: true })
      .get()
    return { code: 0, data: res.data || [] }
  } catch (e) {
    return { code: -1, msg: e.message || String(e), data: [] }
  }
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})