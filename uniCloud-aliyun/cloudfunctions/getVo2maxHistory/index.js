'use strict'
const db = uniCloud.database()
const dbCmd = db.command

exports.main = async (event) => {
  const { userId, firmwareMac, profileId, limit = 50 } = event || {}

  if (!userId || userId === 'anonymous') {
    return { code: 401, msg: 'userId 缺失或匿名', data: [] }
  }
  if (!firmwareMac || !profileId) {
    return { code: 400, msg: '缺失设备或档案标识', data: [] }
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200)

  try {
    const where={userId,firmwareMac:firmwareMac.toUpperCase(),profileId}
    if(event.startTs!=null&&event.endTs!=null)where.ts=dbCmd.gte(Number(event.startTs)).and(dbCmd.lte(Number(event.endTs)))
    const res = await db.collection('vo2max_tests')
      .where(where)
      .orderBy('ts', 'desc')
      .limit(safeLimit)
      .field({
        _id: true,
        testName: true,
        vo2max: true,
        vo2Source: true,
        adviceLevel: true,
        ts: true,
        dateKey: true,
        testId: true,
        profile: true,
        measurements: true,
        metParams: true,
        savedAt: true,
        createdAt: true,
        liveData: true // ★ 核心修复：必须返回 liveData，否则 metHelper 无法读取手动输入的心率
      })
      .get()

    return { code: 0, data: res.data || [] }
  } catch (e) {
    return { code: -1, msg: e.message || String(e), data: [] }
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})