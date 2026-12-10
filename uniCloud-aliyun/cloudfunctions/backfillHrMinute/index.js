'use strict'

const { createHrMinuteHandler } = require('aim-owner-labels')
const db = uniCloud.database()
const dbCmd = db.command
const RAW_COLLECTION = 'hr_raw_0x54'
const MIN_VALID_TS = Date.UTC(2019, 11, 31, 16)
const SAMPLE_INTERVAL_MS = 5000
const PACKET_WINDOW_MS = 75000
const WRITE_BATCH = 16

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

function validTs(value) {
  return Number.isSafeInteger(value) && value >= MIN_VALID_TS && value <= Date.now() + 86400000
}

exports.main = async (event = {}) => {
  const { userId, profileId } = event
  if (typeof userId !== 'string' || !userId || userId === 'anonymous' ||
      typeof profileId !== 'string' || !profileId) {
    return { code: 400, msg: 'missing identity' }
  }
  const firmwareMac = normalizeMac(event.firmwareMac)
  if (!firmwareMac) return { code: 400, msg: 'invalid firmwareMac' }

  const end = event.endTs == null ? Date.now() : Number(event.endTs)
  const start = event.startTs == null ? end - 14 * 86400000 : Number(event.startTs)
  if (!validTs(start) || !validTs(end) || start >= end) return { code: 400, msg: 'invalid range' }
  const requestedSize = event.pageSize == null ? 16 : Number(event.pageSize)
  if (!Number.isInteger(requestedSize) || requestedSize < 1 || requestedSize > 200) return { code: 400, msg: 'pageSize must be an integer from 1 to 200' }
  // Bound cloud work even for old clients. The cursor returns every later page.
  const size = Math.min(16, requestedSize)
  const cursor = event.cursorTs == null ? 0 : Number(event.cursorTs)
  const lowerBound = Math.max(MIN_VALID_TS, start - PACKET_WINDOW_MS)
  if (!Number.isSafeInteger(cursor) || cursor < 0 ||
      (cursor !== 0 && (cursor < lowerBound || cursor > end))) {
    return { code: 400, msg: 'invalid cursorTs' }
  }

  try {
    // 窗口起点前的包，可能有后半段样本落入所选时间范围。
    const where = {
      userId, firmwareMac, profileId,
      ts: cursor
        ? dbCmd.gt(cursor).and(dbCmd.lte(end))
        : dbCmd.gte(lowerBound).and(dbCmd.lte(end))
    }
    const res = await db.collection(RAW_COLLECTION)
      .where(where).orderBy('ts', 'asc').limit(size).get()
    const raw = res.data || []
    const buckets = new Map()
    let skippedRaw = 0, skippedSamples = 0, samples = 0

    for (const row of raw) {
      const base = Number(row.ts)
      const hrs = row.arrayDynamicHR
      if (!validTs(base) || !Array.isArray(hrs) || !hrs.length || hrs.length > 15 ||
          (row.intervalSec != null && Number(row.intervalSec) !== 5)) {
        skippedRaw++
        continue
      }
      for (let i = 0; i < hrs.length; i++) {
        const value = Number(hrs[i])
        if (!Number.isInteger(value) || value < 1 || value > 250) {
          skippedSamples++
          continue
        }
        const at = base + i * SAMPLE_INTERVAL_MS
        if (at < start || at > end) continue
        const minuteTs = Math.floor(at / 60000) * 60000
        const sec = Math.floor(at / 1000) % 60
        if (!buckets.has(minuteTs)) buckets.set(minuteTs, new Map())
        // 同一分钟、同一秒的重叠样本只保留一个。
        buckets.get(minuteTs).set(sec, { v: value, sec, src: '0x54', decoderVersion:row.decoderVersion||'raw54-five-second-v7' })
      }
    }

    const docs = Array.from(buckets, ([ts, points]) => ({
      ts,
      samples: Array.from(points.values()).sort((a, b) => a.sec - b.sec)
    })).sort((a, b) => a.ts - b.ts)
    for (const doc of docs) samples += doc.samples.length

    let writtenMinutes = 0
    for (let i = 0; i < docs.length; i += WRITE_BATCH) {
      const batch = docs.slice(i, i + WRITE_BATCH)
      const r = await createHrMinuteHandler(db)({ userId, firmwareMac, profileId, docs: batch })
      if (!r || r.code !== 0 || Number(r.errors) > 0 ||
          Number(r.skippedTs) > 0 || Number(r.skippedSec) > 0) {
        return { code: r && r.retryable ? 409 : 500, msg: r && r.msg || 'minute aggregation failed', writtenMinutes, retryable: !!(r && r.retryable) }
      }
      writtenMinutes += batch.length
    }

    const nextCursor = raw.length ? Number(raw[raw.length - 1].ts) : cursor
    if (raw.length && (!Number.isSafeInteger(nextCursor) || nextCursor <= cursor)) {
      return { code: 500, msg: 'raw cursor did not advance' }
    }
    // 仅在本页全部写入成功后返回下一页游标。
    return {
      code: 0,
      rawCount: raw.length,
      minutes: docs.length,
      samples,
      skippedRaw,
      skippedSamples,
      hasMore: raw.length === size,
      cursorTs: nextCursor
    }
  } catch (e) {
    return { code: 500, msg: e.message || 'heart rate backfill failed' }
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})