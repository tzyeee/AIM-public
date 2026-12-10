'use strict'
const db = uniCloud.database()
const dbCmd = db.command

const TZ = 8 * 3600 * 1000
const PAGE_SIZE = 500
const MAX_TOTAL = 20000

const pad = (n) => String(n).padStart(2, '0')

exports.main = async (event, context) => {
  const { action, userId, firmwareMac, profileId, startTs, endTs, granularity } = event || {}

  if (!userId || userId === 'anonymous') {
    return { code: 1, msg: 'missing userId' }
  }
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || startTs > endTs) {
    return { code: 1, msg: 'invalid range' }
  }

  try {
    if (action === 'aggregate') {
      return await aggregate({ userId, firmwareMac, profileId, startTs, endTs, granularity })
    }
    if (action === 'history') {
      return await history({ userId, firmwareMac, profileId, startTs, endTs })
    }
    return { code: 1, msg: 'unknown action' }
  } catch (e) {
    console.error('temperatureQuery error:', e)
    return { code: 1, msg: e.message || String(e) }
  }
}

/* =========================================================
 * 聚合：日=小时桶，周/月=天桶
 * 返回：[{ bucketTs, dateKey, value, sampleCount, isMeasured }]
 * bucketTs：桶起点的真实 UTC 毫秒（北京时间 14:00 → UTC 06:00）
 * value：桶内所有有效温度的平均值（保留 1 位小数），无数据为 null
 * ========================================================= */
async function aggregate({ userId, firmwareMac, profileId, startTs, endTs, granularity }) {
  const all = await fetchAll({ userId, firmwareMac, profileId, startTs, endTs })
  const isHour = granularity === 'hour'
  const buckets = new Map()

  for (const r of all) {
    const ts = Number(r.ts) || 0
    if (!ts) continue

    const temp = Number(r.temperature)
    if (!Number.isFinite(temp) || temp <= 0) continue

    // 北京时间拆分
    const d = new Date(ts + TZ)
    const y = d.getUTCFullYear()
    const mo = d.getUTCMonth()
    const dd = d.getUTCDate()
    const hh = d.getUTCHours()

    let bucketTs
    const dateKey = `${y}-${pad(mo + 1)}-${pad(dd)}`
    if (isHour) {
      bucketTs = Date.UTC(y, mo, dd, hh, 0, 0, 0) - TZ
    } else {
      bucketTs = Date.UTC(y, mo, dd, 0, 0, 0, 0) - TZ
    }

    const key = String(bucketTs)
    let b = buckets.get(key)
    if (!b) {
      b = { bucketTs, dateKey, sum: 0, count: 0 }
      buckets.set(key, b)
    }
    b.sum += temp
    b.count += 1
  }

  const result = []
  for (const b of buckets.values()) {
    result.push({
      bucketTs: b.bucketTs,
      dateKey: b.dateKey,
      value: b.count > 0 ? +(b.sum / b.count).toFixed(1) : null,
      sampleCount: b.count,
      isMeasured: b.count > 0
    })
  }
  result.sort((a, b) => a.bucketTs - b.bucketTs)

  return { code: 0, data: result }
}

/* =========================================================
 * 原始历史（可选，供调试或导出用）
 * ========================================================= */
async function history({ userId, firmwareMac, profileId, startTs, endTs }) {
  const all = await fetchAll({ userId, firmwareMac, profileId, startTs, endTs })
  return { code: 0, data: all }
}

/* =========================================================
 * 分页拉全量
 * ========================================================= */
async function fetchAll({ userId, firmwareMac, profileId, startTs, endTs }) {
  let all = []
  let skip = 0

  while (true) {
    const res = await db.collection('temperature_history')
      .where({
        userId, firmwareMac, profileId,
        ts: dbCmd.gte(startTs).and(dbCmd.lte(endTs))
      })
      .orderBy('ts', 'asc')
      .skip(skip)
      .limit(PAGE_SIZE)
      .get()

    const list = res.data || []
    all = all.concat(list)

    if (list.length < PAGE_SIZE) break
    skip += PAGE_SIZE
    if (all.length >= MAX_TOTAL) break
  }

  return all
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})