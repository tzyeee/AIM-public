'use strict'
const { getOwnerLabels, mergeDocument } = require('aim-owner-labels')

const db = uniCloud.database()
const crypto = require('crypto')
const MIN_TS = Date.UTC(2019, 11, 31, 16)

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

function numberField(value, name, integer = false, fallback = 0) {
  const n = value == null ? fallback : Number(value)
  if (!Number.isFinite(n) || n < 0 || (integer && !Number.isSafeInteger(n))) {
    throw new Error('invalid ' + name)
  }
  return n
}

function normalizeRecord(raw, identity, action) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid record')
  if (typeof raw.sessionId !== 'string' || !raw.sessionId.trim() || raw.sessionId.length > 240) throw new Error('missing or invalid sessionId')
  // 如果单条记录携带身份字段，必须与本次请求一致。
  for (const key of ['userId', 'profileId']) {
    if (raw[key] != null && raw[key] !== identity[key]) throw new Error('record identity mismatch')
  }
  if (raw.firmwareMac != null && normalizeMac(raw.firmwareMac) !== identity.firmwareMac) throw new Error('record device mismatch')
  const ts = Number(raw.ts)
  if (!Number.isSafeInteger(ts) || ts < MIN_TS || ts > Date.now() + 86400000) throw new Error('invalid ts')
  const base = { ...identity, sessionId: raw.sessionId, ts }
  if (action === 'syncGps') {
    const seq = numberField(raw.seq, 'seq', true)
    if (seq < 1) throw new Error('seq must start from 1')
    if (raw.lat == null || raw.lng == null) throw new Error('missing coordinates')
    const lat = Number(raw.lat), lng = Number(raw.lng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('invalid coordinates')
    const speed = raw.speed == null ? 0 : Number(raw.speed)
    if (!Number.isFinite(speed) || speed < -1) throw new Error('invalid speed')
    return {
      ...base, seq, lat, lng,
      accuracy: numberField(raw.accuracy, 'accuracy'),
      // 部分定位接口用 -1 表示速度不可用。
      speed: Math.max(0, speed), source: 'gps'
    }
  }
  if (raw.source != null && raw.source !== '0x18' && raw.source !== 'sport' && raw.source !== '0x09-fallback') throw new Error('invalid sport sample source')
  const hr = numberField(raw.hr, 'hr', true)
  if (hr > 250) throw new Error('invalid hr')
  return {
    ...base,
    hr,
    steps: numberField(raw.steps, 'steps', true),
    calories: numberField(raw.calories, 'calories'),
    distance: numberField(raw.distance, 'distance'),
    elapsed: numberField(raw.elapsed, 'elapsed', true),
    source: raw.source === '0x09-fallback' ? '0x09-fallback' : '0x18',
    hrSource: ['0x18','0x09'].includes(raw.hrSource) ? raw.hrSource : (hr ? '0x18' : ''),
    stepsSource: ['0x18','0x09'].includes(raw.stepsSource) ? raw.stepsSource : '0x18'
  }
}

function stableId(action, query) {
  return crypto.createHash('sha256')
    .update(JSON.stringify([action, query.userId, query.firmwareMac, query.profileId, query.sessionId, action === 'syncGps' ? query.seq : query.ts]))
    .digest('hex').slice(0, 32)
}

function matchingIdentity(old, doc) {
  return old.userId === doc.userId && old.firmwareMac === doc.firmwareMac &&
    old.profileId === doc.profileId && old.sessionId === doc.sessionId
}

async function writeOne(col, doc, action) {
  const query = { userId: doc.userId, firmwareMac: doc.firmwareMac,
    profileId: doc.profileId, sessionId: doc.sessionId }
  if (action === 'syncGps') query.seq = doc.seq
  else query.ts = doc.ts
  const result = await mergeDocument(db, {
    collection: action === 'syncGps' ? 'sport_gps_point' : 'sport_live',
    query, id: stableId(action, query),
    merge: old => {
      if (old && !matchingIdentity(old, doc)) throw Error('stored identity mismatch')
      if (old && action === 'syncGps' && (Number(old.seq) !== doc.seq || Number(old.ts) !== doc.ts)) {
        throw Error('GPS sequence conflicts with its existing timestamp')
      }
      const next = { ...doc }
      if (old && action === 'syncLive') {
        for (const key of ['steps', 'calories', 'distance', 'elapsed']) next[key] = Math.max(Number(old[key]) || 0, next[key])
        if (next.hr === 0 && Number(old.hr) > 0 && Number(old.hr) <= 250) next.hr = Number(old.hr)
      }
      if (old && Object.keys(next).every(key => old[key] === next[key])) return null
      return { ...next, updatedAt: Date.now() }
    }
  })
  return result.kind === 'created' ? 'inserted' : result.kind
}

exports.main = async (event = {}) => {
  const { action, userId, profileId, records } = event
  if (!['syncGps', 'syncLive'].includes(action)) return { code: 400, msg: 'unknown action' }
  if (typeof userId !== 'string' || !userId || userId === 'anonymous' ||
      typeof profileId !== 'string' || !profileId) return { code: 400, msg: 'missing identity' }
  const firmwareMac = normalizeMac(event.firmwareMac)
  if (!firmwareMac) return { code: 400, msg: 'invalid firmwareMac' }
  if (!Array.isArray(records) || records.length > 100) return { code: 400, msg: 'records must be an array with at most 100 items' }
  const identity = { userId, firmwareMac, profileId }
  let labels
  try { labels = await getOwnerLabels(db, identity) } catch (e) { return {code:403,msg:e.message} }
  const docs = []
  // 先检查输入，明显无效的整批请求不进入写入流程。
  for (let i = 0; i < records.length; i++) {
    try { docs.push({...normalizeRecord(records[i], identity, action), ...labels}) }
    catch (e) { return { code: 400, msg: e.message, invalidIndex: i } }
  }

  const col = db.collection(action === 'syncGps' ? 'sport_gps_point' : 'sport_live')
  let inserted = 0, updated = 0, unchanged = 0, errors = 0
  const issues = []
  async function writeAt(i) {
    try {
      const result = await writeOne(col, docs[i], action)
      if (result === 'inserted') inserted++
      else if (result === 'updated') updated++
      else unchanged++
    } catch (e) {
      errors++
      if (issues.length < 10) issues.push({ index: i, reason: e.message || 'write failed' })
    }
  }
  for (let i = 0; i < docs.length; i += 4) {
    await Promise.all(Array.from({ length: Math.min(4, docs.length - i) }, (_, j) => writeAt(i + j)))
  }
  return {
    code: errors ? 207 : 0,
    msg: errors ? '部分运动数据未写入，请重试' : 'sport data synced',
    inserted, updated, unchanged, skipped: unchanged, errors, issues
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { write: true })