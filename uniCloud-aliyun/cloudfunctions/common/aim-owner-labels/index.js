'use strict'
const crypto = require('crypto')
exports.decodeDeviceTime = require('./deviceTime').decodeDeviceTime

// Read/merge/compare-and-swap rather than read/overwrite. Deterministic IDs
// also make a retried create safe when two cloud invocations see no record.
exports.mergeDocument = async (db, { collection, query, id, merge }) => {
  const col = db.collection(collection)
  const key = Object.keys(query).sort().map(name => [name, query[name]])
  const stableId = id || crypto.createHash('sha256').update(JSON.stringify([collection, key])).digest('hex').slice(0, 32)
  for (let attempt = 0; attempt < 12; attempt++) {
    const result = await col.where(query).limit(2).get()
    const rows = result.data || []
    if (rows.length > 1) throw Error('DUPLICATE_DOCUMENTS: ' + collection)
    const old = rows[0] || null
    const proposed = merge(old)
    if (!proposed) return { kind: 'unchanged', id: old?._id || stableId, old, doc: old }
    const { _id, mergeRevision, createdAt, ...patch } = proposed
    if (old && Object.keys(patch).every(key => JSON.stringify(patch[key]) === JSON.stringify(old[key]))) {
      return { kind: 'unchanged', id: old._id, old, doc: old }
    }
    if (old) {
      const revision = old.mergeRevision
      if (revision != null && (!Number.isSafeInteger(revision) || revision < 0)) throw Error('INVALID_MERGE_REVISION')
      const expected = revision === undefined ? db.command.exists(false) : revision
      const changed = await col.where({ ...query, _id: old._id, mergeRevision: expected })
        .update({ ...patch, mergeRevision: (revision || 0) + 1 })
      if (changed.updated === 1) return { kind: 'updated', id: old._id, old, doc: { ...old, ...patch } }
    } else {
      try {
        await col.add({ ...patch, _id: stableId, mergeRevision: 1, createdAt: Date.now() })
        return { kind: 'created', id: stableId, old: null, doc: patch }
      } catch (e) {
        const check = await col.doc(stableId).get()
        const row = check.data && check.data[0]
        if (!row) throw e
        if (Object.keys(query).some(key => row[key] !== query[key])) throw Error('STORED_IDENTITY_MISMATCH')
      }
    }
  }
  const error = Error('CONCURRENT_WRITE_RETRY: ' + collection)
  error.retryable = true
  throw error
}

// Labels aid database inspection. They are never ownership keys or supplied
// by a phone. No process-global request state is used across accounts.
exports.getOwnerLabels = async (db, { userId, profileId }) => {
  const [users, profiles] = await Promise.all([
    db.collection('users').doc(userId).get(),
    db.collection('profiles').doc(profileId).get()
  ])
  const user = (users.data || [])[0], profile = (profiles.data || [])[0]
  if (profile && profile.userId !== userId) throw Error('PROFILE_OWNER_MISMATCH')
  if (!user || !profile) return {}
  return {
    accountUsername: String(user.username || '').slice(0, 80),
    accountNickname: String(user.nickname || '').slice(0, 100),
    wearerName: String(profile.name || '').slice(0, 100),
    ownerLabelVersion: 1
  }
}

// Shared server-only minute writer. Public entry points authenticate before
// calling it; there is no client-accessible 'internal' bypass parameter.
exports.createHrMinuteHandler = (db, options = {}) => {
const getOwnerLabels = exports.getOwnerLabels

const COLLECTION = 'hr_minute'
const TZ_OFFSET = 8 * 3600 * 1000
const MIN_VALID_TS = Date.UTC(2019, 11, 31, 16)
const SRC_RANK = { '0x18': 4, '0x09': 3, '0x54': 2 }
const rank = source => SRC_RANK[source] || 0
const isValidHr = value => Number.isInteger(value) && value > 0 && value <= 250
const isValidSecond = value => Number.isInteger(value) && value >= 0 && value <= 59

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

function isValidMinuteTs(ts) {
  return Number.isSafeInteger(ts) && ts % 60000 === 0 &&
    ts >= MIN_VALID_TS && ts <= Date.now() + 86400000
}

function mergeSamples(old, incoming) {
  const points = new Map()
  const put = (value, sec, source, decoderVersion = '') => {
    if (!isValidHr(value) || !isValidSecond(sec) || !rank(source)) return
    const previous = points.get(sec)
    // 同来源取本次值；高优先级来源不会被低优先级覆盖。
    if (!previous || rank(source) >= rank(previous.src)) {
      points.set(sec, { v: value, sec, src: source, decoderVersion })
    }
  }
  if (old) {
    const values = Array.isArray(old.samples) ? old.samples : []
    const offsets = Array.isArray(old.offsets) ? old.offsets : []
    const sources = Array.isArray(old.sources) ? old.sources : []
    const fallback = rank(old.source) ? old.source : '0x09'
    for (let i = 0; i < Math.min(values.length, offsets.length); i++) {
      if (offsets[i] != null) put(Number(values[i]), Number(offsets[i]), sources[i] || fallback, old.decoderVersions?.[i] || '')
    }
  }
  for (const point of incoming) put(point.v, point.sec, point.src, point.decoderVersion)
  return Array.from(points.values()).sort((a, b) => a.sec - b.sec)
}

function makeMinuteDoc(identity, ts, points, old, labels) {
  const d = new Date(ts + TZ_OFFSET)
  const pad = value => String(value).padStart(2, '0')
  const samples = points.map(p => p.v)
  const sources = points.map(p => p.src)
  let source = sources[0]
  for (const s of sources) if (rank(s) > rank(source)) source = s
  return {
    ...identity,
    ...labels,
    ts,
    dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    startSecond: points[0].sec,
    samples,
    offsets: points.map(p => p.sec),
    sources,
    decoderVersions: points.map(p => p.decoderVersion || ''),
    validFlags: samples.map(() => 1),
    sampleCount: samples.length,
    hrAvg: Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length),
    hrMax: Math.max(...samples),
    hrMin: Math.min(...samples),
    source,
    backfilled: !!(old && old.backfilled) || sources.includes('0x54')
  }
}

function sameDocument(old, doc) {
  return Object.keys(doc).every(key => {
    if (Array.isArray(doc[key])) return JSON.stringify(old[key]) === JSON.stringify(doc[key])
    return old[key] === doc[key]
  })
}

// Atomic optimistic merge across cloud instances. A failed comparison rereads
// the current samples; no lock is held while another request is running.
async function mergeMinute(col, identity, ts, incoming, labels) {
  const query = { ...identity, ts }
  const id = crypto.createHash('sha256')
    .update(JSON.stringify([COLLECTION, identity.userId, identity.profileId, identity.firmwareMac, ts]))
    .digest('hex').slice(0, 32)
  for (let attempt = 0; attempt < 8; attempt++) {
    const found = await col.where(query).limit(2).get()
    if (found.data && found.data.length > 1) throw new Error('duplicate minute records at the same timestamp')
    const old = found.data && found.data[0] || null
    if (old && Array.isArray(old.samples) && old.samples.some(v => isValidHr(Number(v))) &&
        (!Array.isArray(old.offsets) || old.offsets.length !== old.samples.length)) {
      throw new Error('legacy samples have missing or mismatched offsets; review before rebuilding')
    }
    const doc = makeMinuteDoc(identity, ts, mergeSamples(old, incoming), old, labels)
    if (old && sameDocument(old, doc)) return 'skipped'
    const now = Date.now()
    if (!old) {
      try {
        await col.add({ ...doc, _id: id, mergeRevision: 1, createdAt: now, updatedAt: now })
        return 'added'
      } catch (e) {
        const created = await col.doc(id).get()
        if (!created.data || !created.data.length) throw e
        if (!Object.keys(query).every(key => created.data[0][key] === query[key])) throw new Error('stored identity mismatch')
        continue
      }
    }
    const revision = old.mergeRevision
    if (revision != null && (!Number.isSafeInteger(revision) || revision < 0)) throw new Error('invalid merge revision')
    const expected = revision === undefined ? db.command.exists(false) : revision
    const result = await col.where({ ...query, _id: old._id, mergeRevision: expected })
      .update({ ...doc, mergeRevision: (revision || 0) + 1, updatedAt: now })
    if (result.updated === 1) return old.source !== doc.source ? 'merged' : 'updated'
  }
  const error = new Error('CONCURRENT_WRITE_RETRY: minute merge is busy; retry the same samples')
  error.retryable = true
  throw error
}

return async (event = {}) => {
  const { userId, profileId, docs } = event
  if (typeof userId !== 'string' || !userId || userId === 'anonymous' ||
      typeof profileId !== 'string' || !profileId) return { code: 400, msg: 'missing identity' }
  const firmwareMac = normalizeMac(event.firmwareMac)
  if (!firmwareMac) return { code: 400, msg: 'invalid firmwareMac' }
  if (!Array.isArray(docs) || docs.length > 2000) return { code: 400, msg: 'invalid docs' }

  const identity = { userId, firmwareMac, profileId }
  let labels
  try { labels = options.labels || await getOwnerLabels(db, identity) } catch (e) { return { code: 403, msg: e.message } }
  const col = db.collection(COLLECTION)
  let added = 0, updated = 0, merged = 0, skipped = 0
  let skippedTs = 0, skippedSec = 0, skippedHr = 0, skippedSource = 0, errors = 0, retryable = false
  const issues = []
  const issue = (index, reason) => { if (issues.length < 10) issues.push({ index, reason }) }

  async function writeOne(item, index) {
    if (!item || typeof item !== 'object' || !Array.isArray(item.samples)) {
      errors++
      issue(index, 'invalid minute document')
      return
    }
    const ts = Number(item.ts)
    if (!isValidMinuteTs(ts)) {
      skippedTs++
      issue(index, 'invalid or unaligned minute timestamp')
      return
    }
    const incoming = []
    for (const raw of item.samples) {
      if (!raw || typeof raw !== 'object') { skippedHr++; continue }
      const value = Number(raw.v), sec = Number(raw.sec)
      const source = raw.src == null ? '0x09' : String(raw.src)
      if (!isValidHr(value)) { skippedHr++; continue }
      if (raw.sec == null || !isValidSecond(sec)) { skippedSec++; issue(index, 'invalid second offset'); continue }
      if (!rank(source)) { skippedSource++; issue(index, 'unknown sample source'); continue }
      // 0x18 样本由蓝牙运动帧解析而来，无需等待 sport_records 上传后才接收。
      incoming.push({ v: value, sec, src: source, decoderVersion:typeof raw.decoderVersion==='string'?raw.decoderVersion.slice(0,80):'' })
    }
    if (!incoming.length) { skipped++; return }

    try {
      const result = await mergeMinute(col, identity, ts, incoming, labels)
      if (result === 'added') added++
      else if (result === 'merged') merged++
      else if (result === 'updated') updated++
      else skipped++
    } catch (e) {
      errors++
      retryable = retryable || e.retryable === true
      issue(index, e.message || 'minute write failed')
    }
  }
  // Bound concurrency to4, while serializing duplicate minute timestamps inside
  // the request. The previous120-block backfill could spend its entire runtime
  // on sequential per-minute database round trips.
  const groups = new Map()
  docs.forEach((item,index) => {
    const key = item && Number.isFinite(Number(item.ts)) ? Number(item.ts) : `invalid-${index}`
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push({item,index})
  })
  const queues = [...groups.values()]
  for (let i=0;i<queues.length;i+=4) {
    await Promise.all(queues.slice(i,i+4).map(async group => {
      for (const {item,index} of group) await writeOne(item,index)
    }))
  }
  const partialFailure = errors > 0 || skippedTs > 0 || skippedSec > 0 || skippedSource > 0
  return {
    code: partialFailure ? 207 : 0,
    msg: retryable ? 'CONCURRENT_WRITE_RETRY: 心率合并繁忙，请重试原批次' : partialFailure ? '部分分钟或样本未写入，请核对后重试' : 'minute aggregation done',
    added, updated, merged, skipped, skippedTs, skippedSec, skippedHr, skippedSource, errors, issues, retryable
  }
}

}

exports.mergeHistoryCursor = async (db, identity, source, cursor) => {
  const lastTs = Number(cursor && (cursor.lastRecordTs || cursor.recordTs || cursor.measureTs || cursor.lastTs)) || 0
  if (!Number.isSafeInteger(lastTs) || lastTs < 0 || lastTs > Date.now() + 86400000) throw Error('INVALID_HISTORY_CURSOR')
  return exports.mergeDocument(db, { collection: 'sync_state', query: { ...identity, source }, merge: old => {
    if (old && Number(old.lastTs) > lastTs) return null
    return { ...identity, source, lastTs, cursor: JSON.stringify(cursor || {}), syncStatus: 'done',
      lastSyncAt: Date.now(), updatedAt: Date.now() }
  } })
}