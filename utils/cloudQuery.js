import { callCloudFunction } from './cloudCall.js'
import { callCloud } from './cloudCall.js'
// utils/cloudQuery.js

let _uid = 'anonymous'
let _cacheContext = ''

const _stepDailyCache = new Map()
const _stepHourlyCache = new Map()
const _stepDailyInFlight = new Map()
let _stepCacheGeneration = 0

const STEP_DAILY_EMPTY_TTL = 5 * 60 * 1000
const STEP_DAILY_DATA_TTL = 30 * 60 * 1000
const STEP_HOURLY_TTL = 2 * 60 * 1000
const STEP_DAILY_CHUNK_DAYS = 90

function clearAllCaches() {
  _stepCacheGeneration++
  _stepDailyCache.clear()
  _stepHourlyCache.clear()
  _stepDailyInFlight.clear()
}

export function setUserId(id) {
  const newId = id || 'anonymous'
  const u = uni.getStorageSync('userInfo') || {}
  const key = `${newId}|${u.activeProfileId || ''}|${u.boundDeviceMac || ''}`
  if (newId !== _uid || key !== _cacheContext) {
    _cacheContext = key
    _uid = newId
    clearAllCaches()
    try { uni.removeStorageSync('step_full_preload_at') } catch (e) {}
  }
}

export function invalidateStepCache(dateKey) {
  _stepCacheGeneration++
  if (dateKey) {
    _stepDailyCache.delete(dateKey)
    _stepHourlyCache.delete(dateKey)
  } else {
    _stepDailyCache.clear()
    _stepHourlyCache.clear()
  }
  _stepDailyInFlight.clear()
  try { uni.removeStorageSync('step_full_preload_at') } catch (e) {}
}

const TZ_OFFSET = 8 * 3600000
const pad = (n) => String(n).padStart(2, '0')

function getCtx() {
  let user = {}
  try { user = uni.getStorageSync('userInfo') || {} } catch (e) {}
  return {
    uid: user._id || user.userId || _uid,
    profileId: user.activeProfileId || '',
    firmwareMac: String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()
  }
}

function todayKeyStr() {
  const d = new Date(Date.now() + TZ_OFFSET)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function addDays(dateKey, n) {
  const d = new Date(dateKey + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function enumerateDateKeys(startKey, endKey) {
  const keys = []
  const cur = new Date(startKey + 'T00:00:00Z')
  const end = new Date(endKey + 'T00:00:00Z')
  while (cur <= end) {
    keys.push(`${cur.getUTCFullYear()}-${pad(cur.getUTCMonth() + 1)}-${pad(cur.getUTCDate())}`)
    cur.setUTCDate(cur.getUTCDate() + 1)
  }
  return keys
}

function getCachedDaily(k) {
  const c = _stepDailyCache.get(k)
  if (!c) return null
  const ttl = c.isEmpty ? STEP_DAILY_EMPTY_TTL : STEP_DAILY_DATA_TTL
  if (Date.now() - c.at > ttl) { _stepDailyCache.delete(k); return null }
  return c.data
}

function getCachedHourly(k) {
  const c = _stepHourlyCache.get(k)
  if (!c) return null
  if (Date.now() - c.at > STEP_HOURLY_TTL) { _stepHourlyCache.delete(k); return null }
  return c.data
}

function emptyDailyRecord(dateKey) {
  return { dateKey, steps: 0, distanceKm: 0, caloriesKcal: 0, activeMinutes: 0, firstActiveTs: 0, lastActiveTs: 0, exerciseSec: 0, exerciseMinutes: 0, goal: 0, source: '' }
}

export async function fetchOwnedHealthRows(kind, startTs, endTs, options = {}) {
  const ctx = getCtx()
  if (!ctx.uid || ctx.uid === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return []
  const key = `${ctx.uid}|${ctx.profileId}|${ctx.firmwareMac}`
  const rows = [], ids = new Set(), measurements = new Set()
  let offset = 0, phase = 'canonical'
  for (let page = 0; page < 300; page++) {
    const response = await callCloud('healthRecords', { ...options, action: 'query', kind,
      userId: ctx.uid, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
      startTs, endTs, pageSize: 500, offset, phase, legacy: true })
    const current = getCtx()
    if (`${current.uid}|${current.profileId}|${current.firmwareMac}` !== key) throw Error('CLOUD_ACCOUNT_CHANGED')
    const result = response.result || {}
    if (result.code !== 0) throw Error(result.msg || '健康历史查询失败')
    for (const row of result.data || []) {
      if (row._id && ids.has(row._id)) continue
      if (row._id) ids.add(row._id)
      const sequence = kind === 'ppi' ? [row.dataNo || 0, row.idSeq || 0] : kind === 'hrv' ? [row.packetSeq || 0] : []
      const measurement = JSON.stringify([kind, Number(row.ts), row.source || '', ...sequence])
      if (measurements.has(measurement)) continue
      measurements.add(measurement)
      rows.push(row)
    }
    if (result.hasMore !== true) return rows.sort((a, b) => options.descending === true ? b.ts - a.ts : a.ts - b.ts)
    const next = Number(result.nextOffset)
    const nextPhase = result.nextPhase || phase
    if (nextPhase === phase && (!Number.isSafeInteger(next) || next <= offset)) throw Error('HEALTH_HISTORY_CURSOR_STALLED')
    offset = next; phase = nextPhase
  }
  throw Error('HEALTH_HISTORY_PAGE_LIMIT')
}

function bucketKey(ts, granularity) {
  const d = new Date(ts + TZ_OFFSET)
  if (granularity === 'minute') {
    return {
      key: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
      bucketTs: Math.floor(ts / 60000) * 60000,
      dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
    }
  }
  if (granularity === 'day') {
    return {
      key: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
      bucketTs: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TZ_OFFSET,
      dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
    }
  }
  return {
    key: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}`,
    bucketTs: Math.floor(ts / 3600000) * 3600000,
    dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  }
}

function convertHrMinuteDoc(doc) {
  if (!doc) return null
  const ts = Number(doc.ts) || 0
  if (!ts) return null
  const d = new Date(ts + TZ_OFFSET)
  const time = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  const cnt = Number(doc.sampleCount != null ? doc.sampleCount : doc.count) || 0
  const avg = Number(doc.hrAvg != null ? doc.hrAvg : doc.hr) || 0
  const hmax = Number(doc.hrMax) || avg
  const hmin = Number(doc.hrMin) || avg
  return { time, hr: avg, hrMax: hmax, hrMin: hmin, sum: avg * cnt, count: cnt, ts }
}

/* ================= 心率 ================= */
const HR_PAGE_SIZE = 1000
const HR_PAGE_SIZE_MAX = 1000
const HR_MAX_PAGES = 800

export async function fetchHrDetailHistory(startTs, endTs, pageSize = HR_PAGE_SIZE, userId, firmwareMac, profileId, onProgress, maxPages = HR_MAX_PAGES) {
  const uid = userId || _uid
  if (!uid || uid === 'anonymous' || !firmwareMac || !profileId) return []
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || startTs >= endTs) return []
  const finalPageSize = Math.min(Math.max(1, Number(pageSize) || HR_PAGE_SIZE), HR_PAGE_SIZE_MAX)
  const finalMaxPages = Math.max(1, Number(maxPages) || HR_MAX_PAGES)
  const all = []
  let cursorTs = startTs
  for (let page = 0; page < finalMaxPages; page++) {
    let res
    try {
      res = await callCloud('getHrMinute', { userId: uid, firmwareMac, profileId, startTs, endTs, pageSize: finalPageSize, cursorTs: page === 0 ? 0 : cursorTs })
    } catch (e) { throw e }
    const r = (res && res.result) || {}
    if (r.code !== 0) throw new Error(r.msg || 'getHrMinute failed')
    const batch = r.data || []
    if (!batch.length) break
    const converted = []
    for (const d of batch) {
      const conv = convertHrMinuteDoc(d)
      if (conv && conv.count > 0 && conv.hr > 0) converted.push(conv)
    }
    all.push(...converted)
    if (typeof onProgress === 'function' && converted.length) {
      try { onProgress(all.slice()) } catch (e) {}
    }
    if (r.hasMore === false) break
    if (r.hasMore === undefined && batch.length < finalPageSize) break
    const nextCursor = Number(r.cursorTs) || Number(batch[batch.length - 1].ts) || cursorTs
    if (nextCursor <= cursorTs) break
    cursorTs = nextCursor
    if (cursorTs >= endTs) break
  }
  return all
}

/* ================= HRV（受保护的云端查询） ================= */
export async function fetchHrvAggregated(startTs, endTs, granularity) {
  const raw = await fetchOwnedHealthRows('hrv', startTs, endTs)
  const buckets = {}
  for (const r of raw) {
    const { key, bucketTs, dateKey } = bucketKey(r.ts, granularity)
    if (!buckets[key]) buckets[key] = { sumHrv: 0, sumSys: 0, sumDia: 0, sumHr: 0, sumStress: 0, cnt: 0, cntSys: 0, cntDia: 0, cntHr: 0, cntStress: 0, bucketTs, dateKey }
    const b = buckets[key]
    b.sumHrv += Number(r.hrv) || 0; b.cnt++
    const sys = Number(r.bpSystolic != null ? r.bpSystolic : r.systolicBP) || 0
    const dia = Number(r.bpDiastolic != null ? r.bpDiastolic : r.diastolicBP) || 0
    const hr = Number(r.heartRate) || 0
    const st = Number(r.stress != null ? r.stress : r.fatigue) || 0
    if (sys > 0) { b.sumSys += sys; b.cntSys++ }
    if (dia > 0) { b.sumDia += dia; b.cntDia++ }
    if (hr > 0) { b.sumHr += hr; b.cntHr++ }
    if (st > 0) { b.sumStress += st; b.cntStress++ }
  }
  return Object.values(buckets).map(b => ({
    bucketTs: b.bucketTs, dateKey: b.dateKey,
    value: b.cnt > 0 ? Math.round(b.sumHrv / b.cnt) : null,
    bpSystolic: b.cntSys > 0 ? Math.round(b.sumSys / b.cntSys) : null,
    bpDiastolic: b.cntDia > 0 ? Math.round(b.sumDia / b.cntDia) : null,
    heartRate: b.cntHr > 0 ? Math.round(b.sumHr / b.cntHr) : null,
    stress: b.cntStress > 0 ? Math.round(b.sumStress / b.cntStress) : null,
    sampleCount: b.cnt, isMeasured: true
  })).sort((a, b) => a.bucketTs - b.bucketTs)
}

/* ================= 血氧 ================= */
const SPO2_RANK = { '0x66': 4, '0x67': 3, '0x28': 2, '0x09': 1 }
const spo2Rank = (s) => SPO2_RANK[s] || 0

export async function fetchSpo2Aggregated(startTs, endTs, granularity) {
  const raw = await fetchOwnedHealthRows('spo2', startTs, endTs, { validOnly: true })
  const minuteMap = new Map()
  for (const r of raw) {
    const minTs = Math.floor(r.ts / 60000) * 60000
    const prev = minuteMap.get(minTs)
    const rk = spo2Rank(r.source)
    if (!prev || rk > spo2Rank(prev.source) || (rk === spo2Rank(prev.source) && r.ts > prev.ts)) minuteMap.set(minTs, r)
  }
  const merged = Array.from(minuteMap.values())
  const buckets = {}
  for (const r of merged) {
    const { key, bucketTs, dateKey } = bucketKey(r.ts, granularity)
    if (!buckets[key]) buckets[key] = { sum: 0, count: 0, bucketTs, dateKey, bestRank: -1, bestSource: '' }
    buckets[key].sum += Number(r.spo2) || 0; buckets[key].count++
    const rk = spo2Rank(r.source)
    if (rk > buckets[key].bestRank) { buckets[key].bestRank = rk; buckets[key].bestSource = r.source }
  }
  return Object.values(buckets).map(b => ({
    bucketTs: b.bucketTs, dateKey: b.dateKey,
    value: b.count > 0 ? Math.round(b.sum / b.count) : null,
    sampleCount: b.count, isMeasured: true, source: b.bestSource
  })).sort((a, b) => a.bucketTs - b.bucketTs)
}

export async function fetchManualSpo2(startTs, endTs) {
  const raw = await fetchOwnedHealthRows('spo2', startTs, endTs, { manualOnly: true })
  return raw.map(r => ({ ts: r.ts, dateKey: r.dateKey, spo2: r.spo2 || 0, heartRate: 0, source: r.source }))
}

export async function fetchSpo2Latest() {
  let list = await fetchOwnedHealthRows('spo2', Date.now() - 86400000, Date.now() + 86400000, { validOnly: true, descending: true })
  if (!list.length) list = await fetchOwnedHealthRows('spo2', 0, Date.now() + 86400000, { validOnly: true, descending: true })
  if (!list.length) return null
  let best = list[0]
  for (const row of list.slice(0, 50)) {
    if (spo2Rank(row.source) > spo2Rank(best.source) || (spo2Rank(row.source) === spo2Rank(best.source) && row.ts > best.ts)) best = row
  }
  return { spo2: best.spo2, recvTs: best.ts, source: best.source || '0x66' }
}

/* ================= 体温 ================= */
export async function fetchTemperatureAggregated(startTs, endTs, granularity) {
  const raw = await fetchOwnedHealthRows('temperature', startTs, endTs)
  const buckets = {}
  for (const r of raw) {
    const { key, bucketTs, dateKey } = bucketKey(r.ts, granularity)
    if (!buckets[key]) buckets[key] = { sum: 0, count: 0, bucketTs, dateKey }
    buckets[key].sum += Number(r.temperature) || 0
    buckets[key].count++
  }
  return Object.values(buckets).map(b => ({
    bucketTs: b.bucketTs, dateKey: b.dateKey,
    value: b.count > 0 ? +(b.sum / b.count).toFixed(1) : null,
    sampleCount: b.count, isMeasured: true
  })).sort((a, b) => a.bucketTs - b.bucketTs)
}

/* ================= 步数日汇总（走 stepSync 云函数） ================= */
async function fetchStepDailyChunk(startKey, endKey, uid, firmwareMac, profileId) {
  const res = await callCloud('stepSync', { action:'queryDaily', payload:{ userId:uid, firmwareMac, profileId, startKey, endKey } })
  const r = (res && res.result) || {}
  if (r.code !== 0) throw new Error(r.msg || 'queryDaily failed')
  return (r.data || []).map(row => ({
    dateKey: row.dateKey,
    steps: row.totalSteps != null ? row.totalSteps : (row.steps || 0),
    distanceKm: row.totalDistanceKm != null ? row.totalDistanceKm : (row.distanceKm || 0),
    caloriesKcal: row.totalCaloriesKcal != null ? row.totalCaloriesKcal : (row.caloriesKcal || 0),
    activeMinutes: row.activeMinutes || 0,
    firstActiveTs: row.firstActiveTs || 0,
    lastActiveTs: row.lastActiveTs || 0,
    exerciseSec: row.exerciseSec || 0,
    exerciseMinutes: row.exerciseMinutes || 0,
    goal: row.goal || 0, source: row.source || ''
  }))
}

export async function fetchStepDaily(startKey, endKey, userId) {
  const ctx = getCtx()
  const uid = userId || ctx.uid
  if (!uid || uid === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return []
  if (!startKey || !endKey || startKey > endKey) return []
  const cacheGeneration = _stepCacheGeneration
  const allKeys = enumerateDateKeys(startKey, endKey)
  const resultMap = new Map()
  const tk = todayKeyStr()
  for (const k of allKeys) {
    const cached = getCachedDaily(k)
    if (cached) resultMap.set(k, cached)
  }
  const missingKeys = allKeys.filter(k => !resultMap.has(k))
  if (missingKeys.length) {
    let chunkStart = missingKeys[0], chunkEnd = missingKeys[0]
    const chunks = []
    for (let i = 1; i < missingKeys.length; i++) {
      if (missingKeys[i] === addDays(chunkEnd, 1)) chunkEnd = missingKeys[i]
      else { chunks.push({ startKey: chunkStart, endKey: chunkEnd }); chunkStart = missingKeys[i]; chunkEnd = missingKeys[i] }
    }
    chunks.push({ startKey: chunkStart, endKey: chunkEnd })
    for (const chunk of chunks) {
      let curStart = chunk.startKey
      while (curStart <= chunk.endKey) {
        const capKey = addDays(curStart, STEP_DAILY_CHUNK_DAYS - 1)
        const curEnd = capKey < chunk.endKey ? capKey : chunk.endKey
        const reqKey = `${cacheGeneration}|${uid}|${ctx.firmwareMac}|${ctx.profileId}|${curStart}|${curEnd}`
        let p = _stepDailyInFlight.get(reqKey)
        if (!p) {
          p = fetchStepDailyChunk(curStart, curEnd, uid, ctx.firmwareMac, ctx.profileId).finally(() => {
            if (_stepDailyInFlight.get(reqKey) === p) _stepDailyInFlight.delete(reqKey)
          })
          _stepDailyInFlight.set(reqKey, p)
        }
        try {
          const list = await p
          const gotMap = new Map()
          for (const item of list) {
            gotMap.set(item.dateKey, item)
            if (item.dateKey !== tk && cacheGeneration === _stepCacheGeneration) {
              _stepDailyCache.set(item.dateKey, { data: item, at: Date.now(), isEmpty: false })
            }
          }
          for (const k of enumerateDateKeys(curStart, curEnd)) {
            if (gotMap.has(k)) resultMap.set(k, gotMap.get(k))
            else if (k !== tk) {
              const empty = emptyDailyRecord(k)
              resultMap.set(k, empty)
              if (cacheGeneration === _stepCacheGeneration) _stepDailyCache.set(k, { data: empty, at: Date.now(), isEmpty: true })
            } else resultMap.set(k, emptyDailyRecord(k))
          }
        } catch (e) { console.warn('[fetchStepDaily] chunk fail', curStart, curEnd, e); throw e }
        curStart = addDays(curEnd, 1)
      }
    }
  }
  return allKeys.map(k => resultMap.get(k) || emptyDailyRecord(k))
}

/* ★ 已改：fetchStepMinute 走 getStepMinute 云函数 */
export async function fetchStepMinute(startTs, endTs, limit = 5000) {
  const ctx = getCtx()
  if (!ctx.uid || ctx.uid === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return []
  const PAGE = 500
  let all = []
  let cursorTs = 0
  const maxPages = Math.max(1, Math.ceil(limit / PAGE))
  for (let page = 0; page < maxPages; page++) {
    try {
      const res = await callCloud('getStepMinute', { userId:ctx.uid, firmwareMac:ctx.firmwareMac, profileId:ctx.profileId, startTs, endTs, pageSize:PAGE, cursorTs:page===0?0:cursorTs })
      const r = (res && res.result) || {}
      if (r.code !== 0) throw new Error(r.msg || 'getStepMinute failed')
      const batch = r.data || []
      if (!batch.length) break
      all = all.concat(batch)
      if (all.length >= limit) break
      if (r.hasMore === false) break
      if (r.hasMore === undefined && batch.length < PAGE) break
      const next = Number(r.cursorTs) || 0
      if (next <= cursorTs) break
      cursorTs = next
      if (cursorTs >= endTs) break
    } catch (e) {
      console.warn('[fetchStepMinute] 云函数调用失败', e)
      throw e
    }
  }
  return all
}

export async function fetchStepHourly(dateKey, userId) {
  const ctx = getCtx()
  const uid = userId || ctx.uid
  if (!uid || uid === 'anonymous' || !ctx.firmwareMac || !ctx.profileId) return Array(24).fill(0)
  if (!dateKey) return Array(24).fill(0)
  const cacheGeneration = _stepCacheGeneration
  const tk = todayKeyStr()
  if (dateKey !== tk) {
    const cached = getCachedHourly(dateKey)
    if (cached) return cached.slice()
  }
  try {
    const res = await callCloudFunction({
      name: 'stepSync',
      data: { action: 'queryHourly', payload: { userId: uid, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, dateKey } }
    })
    const r = (res && res.result) || {}
    if (r.code !== 0) return Array(24).fill(0)
    const arr = Array(24).fill(0)
    if (r.rawCount === 0 && dateKey === tk) return arr
    for (const item of (r.data || [])) {
      const h = Number(item.hour)
      if (Number.isFinite(h) && h >= 0 && h < 24) arr[h] = Math.max(0, Number(item.steps) || 0)
    }
    if (dateKey !== tk && cacheGeneration === _stepCacheGeneration) _stepHourlyCache.set(dateKey, { data: arr.slice(), at: Date.now() })
    return arr
  } catch (e) { return Array(24).fill(0) }
}

/* ================= 睡眠 ================= */
export async function fetchSleepHistory(startTs, endTs, userId, firmwareMac, profileId) {
  if (!userId || userId === 'anonymous' || !firmwareMac || !profileId) return []
  try {
    const res = await callCloud('sleepQuery', { action:'history', userId, firmwareMac, profileId, startTs, endTs })
    const r = (res && res.result) || {}
    if (r.code !== 0) throw new Error(r.msg || 'sleepQuery failed')
    return Array.isArray(r.data) ? r.data : []
  } catch (e) { throw e }
}

export async function fetchSleepMinute(startTs, endTs, userId, firmwareMac, profileId) {
  if (!userId || userId === 'anonymous' || !firmwareMac || !profileId) return []
  try {
    const res = await callCloudFunction({ name: 'sleepQuery', data: { action: 'minute', userId, firmwareMac, profileId, startTs, endTs } })
    const r = (res && res.result) || {}
    if (r.code !== 0) return []
    return Array.isArray(r.data) ? r.data : []
  } catch (e) { return [] }
}