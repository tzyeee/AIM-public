'use strict'
const db = uniCloud.database()
const dbCmd = db.command

exports.main = async (event) => {
  const { userId, firmwareMac, profileId, startTs = 0, endTs = Date.now() + 24 * 3600 * 1000, limit = 100 } = event || {}

  if (!userId || userId === 'anonymous') {
    return { code: 401, msg: 'userId 缺失或匿名', data: [] }
  }
  if (!firmwareMac || !profileId) {
    return { code: 400, msg: '缺失设备或档案标识', data: [] }
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500)

  try {
    // ★ 核心修复：区间交集查询（跨天运动不会漏）
    const res = await db.collection('sport_records')
      .where({
        userId,
        firmwareMac,
        profileId,
        startAt: dbCmd.lte(endTs),
        endAt: dbCmd.gte(startTs)
      })
      .orderBy('startAt', 'desc')
      .limit(safeLimit)
      .get()

    return { code: 0, data: res.data || [] }
  } catch (e) {
    return { code: -1, msg: e.message || String(e), data: [] }
  }
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})