'use strict'
const db = uniCloud.database()
const dbCmd = db.command

/* 优先级：0x28 手动 > 0x66 自动 > 0x67 设备手动 > 0x09 实时 */
const SPO2_RANK = { '0x28': 4, '0x66': 3, '0x67': 2, '0x09': 1 }
const rank = (s) => SPO2_RANK[s] || 0

const pad2 = (n) => String(n).padStart(2, '0')

exports.main = async (event) => {
  const { action } = event
  try {
    if (action === 'aggregate') return await aggregate(event)
    if (action === 'latest')    return await latest(event)
    return { code: 1, msg: 'unknown action' }
  } catch (e) {
    console.error('spo2Query error', e)
    return { code: 1, msg: e.message || String(e) }
  }
}

/* ============ 最新值 ============ */
async function latest({ userId, firmwareMac, profileId }) {
  if (!userId) return { code: 1, msg: 'missing userId' }
  const query = { userId, firmwareMac, profileId, isValid: true }

  const res = await db.collection('spo2_records')
    .where(query)
    .orderBy('ts', 'desc')
    .limit(50)
    .get()

  const list = res.data || []
  if (!list.length) return { code: 0, data: null }

  let best = list[0]
  for (const r of list) {
    const rk = rank(r.source), bk = rank(best.source)
    if (rk > bk || (rk === bk && r.ts > best.ts)) best = r
  }
  return { code: 0, data: { spo2: best.spo2, recvTs: best.ts, source: best.source || '0x66' } }
}

/* ============ 聚合 ============ */
async function aggregate(event) {
  const { userId, firmwareMac, profileId, startTs, endTs, granularity = 'hour' } = event
  const tzOffset = Number.isFinite(event.tzOffset) ? event.tzOffset : 8 * 3600 * 1000

  if (!userId) return { code: 1, msg: 'missing userId' }
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || startTs > endTs) {
    return { code: 1, msg: 'invalid range' }
  }

  const baseWhere = { userId, firmwareMac, profileId, isValid: true }

  /* 分页拉取原始记录 */
  const PAGE = 500
  let all = []
  let lastTs = startTs
  while (true) {
    const res = await db.collection('spo2_records')
      .where({
        ...baseWhere,
        ts: dbCmd.gte(lastTs).and(dbCmd.lte(endTs))
      })
      .orderBy('ts', 'asc')
      .limit(PAGE)
      .get()
    const batch = res.data || []
    if (!batch.length) break
    all = all.concat(batch)
    if (batch.length < PAGE) break
    lastTs = batch[batch.length - 1].ts + 1
  }

  /* 同分钟合并：0x28 > 0x66 > 0x67 > 0x09 */
  const minuteMap = new Map()
  for (const r of all) {
    const minTs = Math.floor(r.ts / 60000) * 60000
    const prev = minuteMap.get(minTs)
    const rk = rank(r.source)
    if (!prev || rk > rank(prev.source) || (rk === rank(prev.source) && r.ts > prev.ts)) {
      minuteMap.set(minTs, r)
    }
  }
  const merged = Array.from(minuteMap.values())

  /* 按粒度分桶（UTC+8 对齐） */
  const buckets = new Map()
  for (const r of merged) {
    const d = new Date(r.ts + tzOffset)
    const y = d.getUTCFullYear()
    const mo = d.getUTCMonth() + 1
    const dd = d.getUTCDate()
    let key, bucketTs
    if (granularity === 'hour') {
      const hh = d.getUTCHours()
      key = `${y}-${pad2(mo)}-${pad2(dd)} ${pad2(hh)}`
      /* ★ 本地 hh 点对应的真实时间戳 = UTC(y,mo-1,dd,hh) - tzOffset */
      bucketTs = Date.UTC(y, mo - 1, dd, hh) - tzOffset
    } else {
      key = `${y}-${pad2(mo)}-${pad2(dd)}`
      /* ★ 本地当天 00:00 对应的真实时间戳 = UTC(y,mo-1,dd,0) - tzOffset */
      bucketTs = Date.UTC(y, mo - 1, dd) - tzOffset
    }
    if (!buckets.has(key)) {
      buckets.set(key, { key, bucketTs, sum: 0, cnt: 0, min: 999, max: 0, bestRank: -1, source: null })
    }
    const b = buckets.get(key)
    const v = Number(r.spo2) || 0
    b.sum += v
    b.cnt++
    if (v < b.min) b.min = v
    if (v > b.max) b.max = v
    const rk = rank(r.source)
    if (rk > b.bestRank) { b.bestRank = rk; b.source = r.source }
  }

  /* 补齐时间轴 */
  const startD = new Date(startTs + tzOffset)
  const endD = new Date(endTs + tzOffset)
  const out = []

  if (granularity === 'hour') {
    /* 日视图：固定 24 小时 0-23 */
    const y = startD.getUTCFullYear()
    const mo = startD.getUTCMonth()      // 0-based
    const dd = startD.getUTCDate()
    for (let h = 0; h < 24; h++) {
      const key = `${y}-${pad2(mo + 1)}-${pad2(dd)} ${pad2(h)}`
      /* ★ 与分桶一致：本地 h 点的真实时间戳 */
      const bucketTs = Date.UTC(y, mo, dd, h) - tzOffset
      const found = buckets.get(key)
      if (found) {
        out.push({
          bucketTs, dateKey: `${y}-${pad2(mo + 1)}-${pad2(dd)}`,
          value: Math.round(found.sum / found.cnt),
          sampleCount: found.cnt,
          min: found.min === 999 ? null : found.min,
          max: found.max === 0 ? null : found.max,
          isMeasured: true, source: found.source
        })
      } else {
        out.push({
          bucketTs, dateKey: `${y}-${pad2(mo + 1)}-${pad2(dd)}`,
          value: null, sampleCount: 0, min: null, max: null,
          isMeasured: false, source: null
        })
      }
    }
  } else {
    /* 周/月视图：从 start 到 end 逐天补齐（自动适配 28/29/30/31 天） */
    let cur = Date.UTC(startD.getUTCFullYear(), startD.getUTCMonth(), startD.getUTCDate()) - tzOffset
    const last = Date.UTC(endD.getUTCFullYear(), endD.getUTCMonth(), endD.getUTCDate()) - tzOffset
    while (cur <= last) {
      const c = new Date(cur + tzOffset)
      const y = c.getUTCFullYear()
      const mo = c.getUTCMonth() + 1
      const dd = c.getUTCDate()
      const key = `${y}-${pad2(mo)}-${pad2(dd)}`
      const found = buckets.get(key)
      if (found) {
        out.push({
          bucketTs: cur, dateKey: key,
          value: Math.round(found.sum / found.cnt),
          sampleCount: found.cnt,
          min: found.min === 999 ? null : found.min,
          max: found.max === 0 ? null : found.max,
          isMeasured: true, source: found.source
        })
      } else {
        out.push({
          bucketTs: cur, dateKey: key,
          value: null, sampleCount: 0, min: null, max: null,
          isMeasured: false, source: null
        })
      }
      cur += 24 * 3600 * 1000
    }
  }

  return { code: 0, data: out }
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})