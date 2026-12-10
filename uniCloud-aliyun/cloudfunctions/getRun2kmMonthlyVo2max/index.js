'use strict'
const db = uniCloud.database()
const dbCmd = db.command

function getMonthRange(month) {
  const [y, m] = String(month).split('-').map(Number)
  if (!Number.isInteger(y) || y < 2000 || y > 2100 || !Number.isInteger(m) || m < 1 || m > 12) return null
  // The app's dateKey/month and the resting-HR window use UTC+08. A cloud
  // server's local timezone must not move the first eight hours into October
  // or count the next month's early-morning test as part of November.
  const offset = 8 * 3600 * 1000
  const start = Date.UTC(y, m - 1, 1) - offset
  const end = Date.UTC(y, m, 1) - offset
  return { start, end }
}

exports.main = async (event) => {
  const {
    userId, firmwareMac, profileId, month,
    minDurationSec = 600,
    requiredCount = 1,       // ★ 最小记录数（有 1 次就出修正值）
    fullRequiredCount = 3    // ★ 标准记录数（>=3 次为完整样本）
  } = event || {}

  if (!userId || userId === 'anonymous' || !firmwareMac || !profileId) {
    return { code: 401, msg: 'missing params', data: null }
  }
  if (!month || !/^\d{4}-\d{2}$/.test(String(month))) {
    return { code: 400, msg: 'month 格式应为 YYYY-MM', data: null }
  }

  const range = getMonthRange(month)
  if (!range) return { code: 400, msg: 'month 应为有效的 YYYY-MM', data: null }
  const { start, end } = range

  try {
    const res = await db.collection('vo2max_tests')
      .where({
        userId,
        firmwareMac: String(firmwareMac).toUpperCase(),
        profileId,
        testId: 'run_2km',
        ts: dbCmd.gte(start).and(dbCmd.lt(end))
      })
      .field({
        _id: true,
        testId: true,
        vo2max: true,
        vo2Source: true,
        ts: true,
        dateKey: true,
        liveData: true
      })
      .limit(500)
      .get()

    const list = res.data || []
    const validList = []

    for (const r of list) {
      if (r.vo2max == null || Number(r.vo2max) <= 0) continue
      const elapsed = Number(r.liveData?.elapsed) || 0
      if (elapsed < minDurationSec) continue
      if (r.liveData?.isSportMode !== true || r.liveData?.hrValid !== true) continue
      if (r.vo2Source === 'manual' || r.vo2Source === 'profile') continue

      validList.push({
        _id: r._id,
        testId: r.testId,
        vo2max: Number(r.vo2max),
        ts: Number(r.ts) || 0,
        dateKey: r.dateKey || '',
        elapsed,
        hrAvg: Number(r.liveData?.hrAvg) || 0,
        isSportMode: r.liveData?.isSportMode === true,
        hrValid: r.liveData?.hrValid === true
      })
    }

    // 按 hrAvg 降序
    validList.sort((a, b) => b.hrAvg - a.hrAvg)

    // 取前 fullRequiredCount 条（最多 3 条）
    const top = validList.slice(0, Math.max(fullRequiredCount, requiredCount))

    // < requiredCount（< 1 条）→ 不出修正值
    if (top.length < requiredCount) {
      return {
        code: 0,
        msg: '本月暂无有效记录',
        data: {
          month,
          vo2max: null,
          count: 0,
          requiredCount,
          fullRequiredCount,
          isFullSample: false,
          records: []
        }
      }
    }

    // >= 1 条 → 出修正值
    const useRecords = top.slice(0, fullRequiredCount)
    const avg = useRecords.reduce((s, x) => s + x.vo2max, 0) / useRecords.length
    const isFullSample = useRecords.length >= fullRequiredCount

    return {
      code: 0,
      msg: isFullSample
        ? 'ok'
        : `记录不足 ${fullRequiredCount} 次，仅供参考（当前 ${useRecords.length} 次）`,
      data: {
        month,
        vo2max: Number(avg.toFixed(2)),
        count: useRecords.length,
        requiredCount,
        fullRequiredCount,
        isFullSample,
        records: useRecords
      }
    }
  } catch (e) {
    return { code: -1, msg: e.message || String(e), data: null }
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})