'use strict'

const db = uniCloud.database()
const crypto = require('crypto')
const { getOwnerLabels, createHrMinuteHandler, decodeDeviceTime } = require('aim-owner-labels')
const COLLECTION = 'hr_raw_0x54'
const TZ_OFFSET = 8 * 3600 * 1000
const MIN_VALID_TS = Date.UTC(2019, 11, 31, 16)
const MAX_BATCH = 100
const isValidHr = v => Number.isInteger(v) && v > 0 && v <= 250

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

function dateKeyOfTs(ts) {
  const d = new Date(ts + TZ_OFFSET)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function isValidTs(ts) {
  return Number.isSafeInteger(ts) && ts >= MIN_VALID_TS && ts <= Date.now() + 86400000
}

function invalid(message, timestamp = false) {
  const err = new Error(message)
  err.timestamp = timestamp
  err.status = 400
  throw err
}

function normalizeDocument(raw, query) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid('invalid document')
  const firmwareMac = normalizeMac(raw.firmwareMac)
  if (raw.userId !== query.userId || raw.profileId !== query.profileId || firmwareMac !== query.firmwareMac) {
    invalid('document identity does not match query')
  }
  const ts = Number(raw.ts)
  if (!isValidTs(ts)) invalid('invalid device timestamp', true)
  if (query.ts != null && Number(query.ts) !== ts) invalid('document timestamp does not match query', true)
  if (!Array.isArray(raw.arrayDynamicHR) || !raw.arrayDynamicHR.length || raw.arrayDynamicHR.length > 15) {
    invalid('0x54 requires 1 to 15 heart rate slots')
  }
  if (raw.intervalSec != null && Number(raw.intervalSec) !== 5) invalid('0x54 intervalSec must be 5')
  const doc = {
    userId: query.userId,
    firmwareMac: query.firmwareMac,
    profileId: query.profileId,
    ts,
    dateKey: dateKeyOfTs(ts),
    arrayDynamicHR: raw.arrayDynamicHR.map(v => {
      const n = Number(v)
      return isValidHr(n) ? n : 0
    }),
    intervalSec: 5,
    source: '0x54'
  }
  if (raw.dataId != null) {
    const id = Number(raw.dataId)
    if (!Number.isInteger(id) || id < 0 || id > 65535) invalid('invalid dataId')
    doc.dataId = id
  }
  if (raw.deviceTimeHex != null && raw.deviceTimeHex !== '') {
    const parts = String(raw.deviceTimeHex).trim().split(/\s+/)
    if (parts.length !== 6 || parts.some(v => !/^[0-9A-Fa-f]{2}$/.test(v))) invalid('deviceTimeHex requires six bytes')
    let wireTs
    try{wireTs=decodeDeviceTime(parts.join(' '))}catch(e){invalid(e.message,true)}
    if(wireTs!==ts)invalid('DEVICE_TIME_MISMATCH: ts differs from the UTC+8 BCD wire timestamp',true)
    doc.deviceTimeHex = parts.map(v => v.toUpperCase()).join(' ')
  }
  if (raw.decoderVersion != null) doc.decoderVersion = String(raw.decoderVersion).slice(0, 80)
  if (raw.receivedAt != null) {
    const receivedAt = Number(raw.receivedAt)
    if (!isValidTs(receivedAt)) invalid('invalid receivedAt')
    doc.receivedAt = receivedAt
  }
  return doc
}

function mergeHrs(oldArr, newArr) {
  const a = Array.isArray(oldArr) ? oldArr : []
  const b = Array.isArray(newArr) ? newArr : []
  const out = new Array(Math.max(a.length, b.length))
  for (let i = 0; i < out.length; i++) {
    const o = Number(a[i]), n = Number(b[i])
    // 新包中的缺失位置不会抹掉旧包中的有效心率。
    out[i] = isValidHr(n) ? n : isValidHr(o) ? o : 0
  }
  return out
}

function isSameArr(a, b) {
  return Array.isArray(a) && a.length === b.length &&
    a.every((v, i) => Number(v) === b[i])
}

async function upsertOne(doc) {
  const col = db.collection(COLLECTION)
  const query = {
    userId: doc.userId,
    firmwareMac: doc.firmwareMac,
    profileId: doc.profileId,
    ts: doc.ts
  }
  const id = crypto.createHash('sha256')
    .update(JSON.stringify([COLLECTION, doc.userId, doc.profileId, doc.firmwareMac, doc.ts]))
    .digest('hex').slice(0, 32)
  for (let attempt = 0; attempt < 8; attempt++) {
    const exist = await col.where(query).limit(2).get()
    const now = Date.now()
    if (exist.data && exist.data.length > 1) invalid('duplicate raw records at the same timestamp')
    if (exist.data && exist.data.length) {
      const old = exist.data[0]
      const mergedHrs = mergeHrs(old.arrayDynamicHR, doc.arrayDynamicHR)
      const update = { ...doc, arrayDynamicHR: mergedHrs, sampleCount: mergedHrs.filter(isValidHr).length }
      if (old.receivedAt != null && update.receivedAt != null) {
        update.receivedAt = Math.max(Number(old.receivedAt) || 0, update.receivedAt)
      }
      const sameMetadata = Object.keys(update).filter(k => k !== 'arrayDynamicHR').every(k => old[k] === update[k])
      if (isSameArr(old.arrayDynamicHR, mergedHrs) && sameMetadata) return 'unchanged'
      const revision = old.mergeRevision
      if (revision != null && (!Number.isSafeInteger(revision) || revision < 0)) invalid('invalid merge revision')
      const expected = revision === undefined ? db.command.exists(false) : revision
      const result = await col.where({ ...query, _id: old._id, mergeRevision: expected })
        .update({ ...update, mergeRevision: (revision || 0) + 1, updatedAt: now })
      if (result.updated === 1) return 'merged'
      continue
    }
    try {
      await col.add({
        ...doc,
        _id: id,
        mergeRevision: 1,
        sampleCount: doc.arrayDynamicHR.filter(isValidHr).length,
        receivedAt: doc.receivedAt == null ? now : doc.receivedAt,
        createdAt: now,
        updatedAt: now
      })
      return 'added'
    } catch (e) {
      const created = await col.doc(id).get()
      if (!created.data || !created.data.length) throw e
      if (!Object.keys(query).every(key => created.data[0][key] === query[key])) invalid('stored identity mismatch')
    }
  }
  const error = new Error('CONCURRENT_WRITE_RETRY: raw heart rate merge is busy; retry the same records')
  error.retryable = true
  error.status = 409
  throw error
}

async function aggregateMinutes(docs, identity, labels) {
  const buckets = new Map()
  for (const row of docs) for (let i = 0; i < row.arrayDynamicHR.length; i++) {
    const hr = row.arrayDynamicHR[i]
    if (!isValidHr(hr)) continue
    const at = row.ts + i * 5000, ts = Math.floor(at / 60000) * 60000
    if (!buckets.has(ts)) buckets.set(ts, new Map())
    const sec = Math.floor(at / 1000) % 60
    buckets.get(ts).set(sec, { v: hr, sec, src: '0x54', decoderVersion: row.decoderVersion || 'raw54-five-second-v7' })
  }
  const minutes = [...buckets].map(([ts, samples]) => ({ ts, samples: [...samples.values()] }))
  for (let i = 0; i < minutes.length; i += 32) {
    const r = await createHrMinuteHandler(db, { labels })({ ...identity, docs: minutes.slice(i, i + 32) })
    if (!r || r.code !== 0) {
      const e = Error(r && r.msg || 'minute aggregation failed')
      e.retryable = !!(r && r.retryable)
      throw e
    }
  }
  return minutes.length
}

exports.main = async (event = {}) => {
  const { doc, docs } = event
  const rawQuery = event.query
  if (!rawQuery || typeof rawQuery !== 'object' || Array.isArray(rawQuery)) return { code: 400, msg: 'missing query' }
  if (typeof rawQuery.userId !== 'string' || !rawQuery.userId || rawQuery.userId === 'anonymous') return { code: 401, msg: 'missing user identity' }
  if (typeof rawQuery.profileId !== 'string' || !rawQuery.profileId) return { code: 400, msg: 'missing profileId' }
  const firmwareMac = normalizeMac(rawQuery.firmwareMac)
  if (!firmwareMac) return { code: 400, msg: 'invalid firmwareMac' }
  const query = { userId: rawQuery.userId, profileId: rawQuery.profileId, firmwareMac }
  let labels
  try { labels = await getOwnerLabels(db, query) } catch (e) { return { code: 403, msg: e.message } }
  if (rawQuery.ts != null) query.ts = rawQuery.ts

  if (docs != null) {
    if (!Array.isArray(docs) || docs.length > MAX_BATCH) return { code: 400, msg: 'docs must be an array with at most 100 records' }
    let added = 0, merged = 0, unchanged = 0, skippedTs = 0, errors = 0, retryable = false
    const issues = []
    const normalizedDocs = []
    const groups = new Map()
    docs.forEach((raw,index) => {
      const key = raw && Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : `invalid-${index}`
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push({raw,index})
    })
    const queues = [...groups.values()]
    async function writeOne(raw, i) {
      try {
        const normalized = { ...normalizeDocument(raw, query), ...labels }
        const result = await upsertOne(normalized)
        normalizedDocs.push(normalized)
        if (result === 'added') added++
        else if (result === 'merged') merged++
        else unchanged++
      } catch (e) {
        retryable = retryable || e.retryable === true
        if (e.timestamp) skippedTs++
        else errors++
        if (issues.length < 10) issues.push({ index: i, reason: e.message || 'write failed' })
      }
    }
    for (let i=0;i<queues.length;i+=4) {
      await Promise.all(queues.slice(i,i+4).map(async group => {
        for (const {raw,index} of group) await writeOne(raw,index)
      }))
    }
    let aggregatedMinutes = 0
    if (!errors && !skippedTs && event.aggregateMinutes === true) {
      try { aggregatedMinutes = await aggregateMinutes(normalizedDocs, { userId: query.userId, profileId: query.profileId, firmwareMac }, labels) }
      catch (e) { return { code: 207, msg: e.message, retryable: e.retryable === true, added, merged, unchanged, skippedTs, errors: 1, rawSaved: true } }
    }
    return {
      code: errors || skippedTs ? 207 : 0,
      msg: retryable ? 'CONCURRENT_WRITE_RETRY: 原始心率合并繁忙，请重试原批次' : errors || skippedTs ? '部分记录未写入，请核对后重试' : 'batch done',
      added, merged, unchanged, skippedTs, errors, issues, retryable,
      minutesAggregated: event.aggregateMinutes === true && !errors && !skippedTs, aggregatedMinutes
    }
  }
  if (!doc) return { code: 400, msg: 'missing doc/docs' }
  try {
    const result = await upsertOne({ ...normalizeDocument(doc, query), ...labels })
    return { code: 0, msg: result }
  } catch (e) {
    return { code: e.status || 500, msg: e.message || 'write failed', retryable: e.retryable === true }
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { location: 'query', write: true })