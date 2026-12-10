'use strict'

const db = uniCloud.database()
const dbCmd = db.command
const COLLECTION = 'hr_minute'
const TZ_OFFSET = 8 * 3600 * 1000
const MAX_QUERY_TS = Date.UTC(2100, 0, 1)
const pad = value => String(value).padStart(2, '0')
const validTs = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_QUERY_TS
const validHr = value => Number.isFinite(value) && value > 0 && value <= 250

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

function failure(code, msg) {
  return { code, msg, data: [], hasMore: false }
}

function convertRow(row) {
  const ts = Number(row.ts)
  if (!validTs(ts)) throw new Error('invalid stored timestamp')
  const d = new Date(ts + TZ_OFFSET)
  const dateKey = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  const hour = d.getUTCHours(), minute = d.getUTCMinutes()
  const avg = Number(row.hrAvg)
  const hrAvg = validHr(avg) ? avg : 0
  const rawCount = Number(row.sampleCount)
  const sampleCount = hrAvg > 0 && Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0
  const max = Number(row.hrMax), min = Number(row.hrMin)
  return {
    ...row,
    ts,
    dateKey,
    hour,
    minute,
    time: `${dateKey} ${pad(hour)}:${pad(minute)}`,
    hrAvg,
    hr: hrAvg,
    sampleCount,
    count: sampleCount,
    hrMax: validHr(max) ? max : hrAvg,
    hrMin: validHr(min) ? min : hrAvg,
    source: row.source || ''
  }
}

exports.main = async (event = {}) => {
  const { userId, profileId } = event
  if (typeof userId !== 'string' || !userId || userId === 'anonymous' ||
      typeof profileId !== 'string' || !profileId) return failure(400, 'missing identity')
  const firmwareMac = normalizeMac(event.firmwareMac)
  if (!firmwareMac) return failure(400, 'invalid firmwareMac')
  if (event.startTs == null || event.endTs == null) return failure(400, 'missing time range')
  const start = Number(event.startTs), end = Number(event.endTs)
  if (!validTs(start) || !validTs(end) || start > end) return failure(400, 'invalid time range')
  const size = event.pageSize == null ? 1000 : Number(event.pageSize)
  if (!Number.isInteger(size) || size < 1 || size > 1000) return failure(400, 'pageSize must be an integer from 1 to 1000')
  const cursor = event.cursorTs == null ? 0 : Number(event.cursorTs)
  if (!Number.isSafeInteger(cursor) || cursor < 0 ||
      (cursor !== 0 && (cursor < start || cursor > end))) return failure(400, 'cursorTs is outside the requested range')
  if (cursor !== 0 && cursor === end) return { code: 0, data: [], hasMore: false, cursorTs: cursor }

  try {
    const where = {
      userId,
      firmwareMac,
      profileId,
      ts: cursor
        ? dbCmd.gt(cursor).and(dbCmd.lte(end))
        : dbCmd.gte(start).and(dbCmd.lte(end))
    }
    const res = await db.collection(COLLECTION)
      .where(where)
      .orderBy('ts', 'asc')
      .limit(size)
      .field({
        ts: true, hrAvg: true, hrMax: true, hrMin: true,
        sampleCount: true, source: true
      })
      .get()
    const raw = res.data || []
    const data = raw.map(convertRow)
    const nextCursor = raw.length ? Number(raw[raw.length - 1].ts) : (cursor || start)
    if (raw.length && (nextCursor < start || nextCursor > end || (cursor && nextCursor <= cursor))) {
      return failure(500, 'stored data returned an invalid cursor')
    }
    // 即使本页有无效心率，也保留该行用于推进分页；前端按 count/hr 过滤。
    return {
      code: 0,
      data,
      hasMore: raw.length === size && nextCursor < end,
      cursorTs: nextCursor
    }
  } catch (e) {
    return failure(500, e.message || 'minute heart rate query failed')
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})