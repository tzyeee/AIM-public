'use strict'
const db = uniCloud.database()
const dbCmd = db.command

const TZ_MS = 8 * 3600 * 1000
const SOURCE = '0x56'

exports.main = async (event, context) => {
  const { action } = event
  try {
    if (action === 'aggregate') return await aggregate(event, context)
    return { code: 1, msg: 'unknown action' }
  } catch (e) {
    console.error('hrvQuery error', e)
    return { code: 1, msg: e.message || String(e) }
  }
}

async function resolveUid(event) { return { ok: true, uid: event.userId } }

async function aggregate(event, context) {
  const { startTs, endTs, granularity = 'hour' } = event

  const auth = await resolveUid(event, context)
  if (!auth.ok) return { code: 401, msg: auth.reason || 'unauthorized' }

  const authUid = auth.uid
  const userId = event.userId || authUid
  if (!userId) return { code: 1, msg: 'missing userId' }
  if (authUid && event.userId && authUid !== event.userId) {
    return { code: 403, msg: 'forbidden: userId mismatch' }
  }
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || startTs > endTs) {
    return { code: 1, msg: 'invalid range' }
  }

  const rows = await fetchAll(event, startTs, endTs, 30000)

  if (granularity === 'hour') {
    return aggregateHour(rows, startTs)
  }
  return aggregateDay(rows, startTs, endTs)
}

async function fetchAll(identity, startTs, endTs, maxLimit) {
  const PAGE = 1000
  let all = [], skip = 0
  while (all.length < maxLimit) {
    const res = await db.collection('hrv_records')
      .where({
        userId: identity.userId, firmwareMac: identity.firmwareMac, profileId: identity.profileId,
        source: SOURCE,
        ts: dbCmd.gte(startTs).and(dbCmd.lte(endTs))
      })
      .orderBy('ts', 'asc')
      .skip(skip)
      .limit(PAGE)
      .get()
    const list = res.data || []
    all = all.concat(list)
    if (list.length < PAGE) break
    skip += PAGE
  }
  return all
}

function aggregateHour(rows, startTs) {
  const map = new Map()
  for (const r of rows) {
    const v = Number(r.hrv)
    if (!Number.isFinite(v) || v <= 0) continue
    const key = Math.floor(r.ts / 3600000) * 3600000
    if (!map.has(key)) map.set(key, { sum: 0, cnt: 0, min: 999, max: 0 })
    const m = map.get(key)
    m.sum += v; m.cnt += 1
    if (v < m.min) m.min = v
    if (v > m.max) m.max = v
  }

  const out = []
  const startHour = Math.floor(startTs / 3600000) * 3600000
  for (let i = 0; i < 24; i++) {
    const t = startHour + i * 3600000
    const m = map.get(t)
    if (m && m.cnt > 0) {
      out.push({
        bucketTs: t,
        value: Math.round(m.sum / m.cnt),
        sampleCount: m.cnt,
        min: m.min,
        max: m.max,
        isMeasured: true,
        source: SOURCE
      })
    } else {
      out.push({
        bucketTs: t,
        value: null,
        sampleCount: 0,
        min: null,
        max: null,
        isMeasured: false,
        source: null
      })
    }
  }
  return { code: 0, data: out }
}

function aggregateDay(rows, startTs, endTs) {
  const map = new Map()
  for (const r of rows) {
    const v = Number(r.hrv)
    if (!Number.isFinite(v) || v <= 0) continue
    const d = new Date(r.ts + TZ_MS)
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    if (!map.has(key)) map.set(key, { sum: 0, cnt: 0, min: 999, max: 0 })
    const m = map.get(key)
    m.sum += v; m.cnt += 1
    if (v < m.min) m.min = v
    if (v > m.max) m.max = v
  }

  const out = []
  const startD = new Date(startTs + TZ_MS)
  let curY = startD.getUTCFullYear()
  let curM = startD.getUTCMonth()
  let curD = startD.getUTCDate()

  const endD = new Date(endTs + TZ_MS)
  const endY = endD.getUTCFullYear()
  const endM = endD.getUTCMonth()
  const endDD = endD.getUTCDate()

  while (
    curY < endY ||
    (curY === endY && (curM < endM || (curM === endM && curD <= endDD)))
  ) {
    const key = `${curY}-${String(curM + 1).padStart(2, '0')}-${String(curD).padStart(2, '0')}`
    const m = map.get(key)
    if (m && m.cnt > 0) {
      out.push({
        dateKey: key,
        value: Math.round(m.sum / m.cnt),
        sampleCount: m.cnt,
        min: m.min,
        max: m.max,
        isMeasured: true,
        source: SOURCE
      })
    } else {
      out.push({
        dateKey: key,
        value: null,
        sampleCount: 0,
        min: null,
        max: null,
        isMeasured: false,
        source: null
      })
    }
    const next = new Date(Date.UTC(curY, curM, curD + 1))
    curY = next.getUTCFullYear()
    curM = next.getUTCMonth()
    curD = next.getUTCDate()
  }
  return { code: 0, data: out }
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})