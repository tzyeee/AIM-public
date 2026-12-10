import { callCloudFunction } from './cloudCall.js'

// utils/cloudHistorySync.js
let userId = 'anonymous'
export function setUserId(id) { userId = id || 'anonymous' }

const pad = (n) => String(n).padStart(2, '0')
const dateKeyFromTs = (ts) => {
  const d = new Date(ts + 8 * 3600000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export function makeSessionId(mac, startAt, dataId1, dataId2) {
  if (dataId1 != null && dataId2 != null) return `sp5C_${(mac || '').toUpperCase()}_${dataId1}_${dataId2}`
  return `sp_${startAt || Date.now()}`
}

function getCtx() {
  const user = uni.getStorageSync('userInfo') || {}
  return {
    firmwareMac: (user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase(),
    profileId: user.activeProfileId || '',
    token: uni.getStorageSync('authToken') || ''
  }
}

/* ================= 多设备切换防污染清理 ================= */
let _stepSegmentChain = Promise.resolve()
let _sleepSyncChain = Promise.resolve()
let _hrvPageChain = Promise.resolve()
let _spo2PageChain = Promise.resolve()
let _manualSpo2PageChain = Promise.resolve()
let _spo2RealtimeQueue = []
let _spo2RealtimeFlushChain = Promise.resolve()

export function abortAllSyncTasks() {
  _stepSegmentChain = Promise.resolve()
  _sleepSyncChain = Promise.resolve()
  _hrvPageChain = Promise.resolve()
  _spo2PageChain = Promise.resolve()
  _manualSpo2PageChain = Promise.resolve()
  _spo2RealtimeQueue = []
  _spo2RealtimeFlushChain = Promise.resolve()
}

/* ================= 步数分段 ================= */
export async function syncStepSegments(records) {
  if (!Array.isArray(records) || !records.length) return
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId || !userId || userId === 'anonymous') return

  const payloadRecords = records.map(r => ({
    startTs: r.startTs,
    arraySteps: Array.isArray(r.minutes) ? r.minutes : [],
    block_total_steps: Number(r.block_total_steps) || 0,
    block_calories_kcal: Number(r.block_calories_kcal) || 0,
    block_distance_km: Number(r.block_distance_km) || 0,
    dataId1: r.dataId1 != null ? r.dataId1 : 0,
    dataId2: r.dataId2 != null ? r.dataId2 : 0,
    deviceTimeHex: r.deviceTimeHex || '',
    decoderVersion: r.decoderVersion || '',
    exportTime: Date.now()
  }))

  // 锁定当前的上下文，防止异步执行时被新设备数据污染
  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  _stepSegmentChain = _stepSegmentChain.catch(() => {}).then(async () => {
    const BATCH = 5
    for (let i = 0; i < payloadRecords.length; i += BATCH) {
      const chunk = payloadRecords.slice(i, i + BATCH)
      try {
        const response = await callCloudFunction({
          name: 'stepSync',
          data: { action: 'syncSegment', payload: { userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, records: chunk } }
        })
        if (response.result?.code !== 0) throw new Error(response.result?.msg || '步数上传失败')
      } catch (e) { throw e }
    }
  })
  return _stepSegmentChain
}

/* ================= 睡眠 ================= */
export async function repairSleepFromRaw(startTs,endTs) {
  const ctx=getCtx(),uid=userId
  if(!ctx.firmwareMac||!ctx.profileId||!uid||uid==='anonymous')return {code:400,msg:'missing sleep identity'}
  if(!Number.isSafeInteger(startTs)||!Number.isSafeInteger(endTs)||endTs<startTs)throw Error('invalid sleep repair range')
  endTs=Math.min(endTs,Date.now()+86400000)
  const task=async()=>{
  const results=[]
  for(let from=startTs;from<=endTs;from+=2*86400000){
    const current=getCtx()
    if(uid!==userId||current.profileId!==ctx.profileId||current.firmwareMac!==ctx.firmwareMac)throw Error('SLEEP_REPAIR_CONTEXT_CHANGED')
    const response=await callCloudFunction({name:'sleepSync',data:{action:'rebuildFromRaw',userId:uid,firmwareMac:ctx.firmwareMac,profileId:ctx.profileId,
      startTs:from,endTs:Math.min(endTs,from+2*86400000-1)}})
    const after=getCtx()
    if(uid!==userId||after.profileId!==ctx.profileId||after.firmwareMac!==ctx.firmwareMac)throw Error('SLEEP_REPAIR_CONTEXT_CHANGED')
    const r=response.result||{}
    if(r.code!==0)throw Error(r.msg||'sleep raw repair failed')
    results.push(r)
  }
  if(results.some(r=>(r.minuteInserted||0)+(r.minuteUpdated||0)>0))uni.$emit?.('sleep-raw-rebuilt',{userId:uid,firmwareMac:ctx.firmwareMac,profileId:ctx.profileId})
  return {code:0,results}
  }
  _sleepSyncChain=_sleepSyncChain.catch(()=>{}).then(task)
  return _sleepSyncChain
}

export async function syncSleep(records) {
  if (!Array.isArray(records) || !records.length) return
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId || !userId || userId === 'anonymous') return

  const payload = []
  for (const r of records) {
    if (!r || !r.startTs) continue
    const len = Array.isArray(r.qualities) ? r.qualities.length
      : (Array.isArray(r.activityData) ? r.activityData.length
      : (Array.isArray(r.sleepLevels) ? r.sleepLevels.length : 0))
    if (len <= 0) continue
    const endTs = r.endTs || (Number(r.startTs) + len * 60000)
    payload.push({
      source: r.source || 'history',
      startTs: Number(r.startTs),
      endTs,
      len,
      dataId: r.id,
      protocolCmd: r.protocolCmd,
      rawFrameHex: r.rawFrameHex || '',
      qualities: Array.isArray(r.qualities) ? r.qualities : null,
      sleepLevels: Array.isArray(r.sleepLevels) ? r.sleepLevels : null,
      activityData: Array.isArray(r.activityData) ? r.activityData : null
    })
  }
  if (!payload.length) return

  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  _sleepSyncChain = _sleepSyncChain.catch(() => {}).then(async () => {
    const BATCH = 4
    for (let i = 0; i < payload.length; i += BATCH) {
      const chunk = payload.slice(i, i + BATCH)
      try {
        const response = await callCloudFunction({
          name: 'sleepSync',
          data: { userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, records: chunk }
        })
        if (response.result?.code !== 0 || response.result?.errors?.length) throw new Error(response.result?.msg || '睡眠上传不完整')
      } catch (e) { throw e }
    }
    uni.$emit('sleep-sync-done', { total: payload.length })
  })
  return _sleepSyncChain
}

/* ================= 运动记录 ================= */
export async function syncSportRecord(record) {
  if (!record) return
  const currentUserId = userId
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId || !currentUserId || currentUserId === 'anonymous') return
  if (!ctx.token) {
    console.warn('[syncSportRecord] 缺少 token，跳过同步')
    return
  }

  let durationSec = 0
  if (typeof record.duration === 'string' && record.duration.includes(':')) {
    const parts = record.duration.split(':')
    if (parts.length === 3) durationSec = (+parts[0]) * 3600 + (+parts[1]) * 60 + (+parts[2])
    else if (parts.length === 2) durationSec = (+parts[0]) * 60 + (+parts[1])
  } else {
    durationSec = Number(record.duration) || 0
  }

  const localSessionId = record.sessionId || makeSessionId(ctx.firmwareMac, record.startAt)
  const doc = {
    sport: record.sport || '跑步',
    sportCode: record.sportCode != null ? record.sportCode : 0,
    mode: record.mode || 'gps',
    duration: durationSec,
    steps: Number(record.steps) || 0,
    distance: Number(record.distance) || 0,
    calories: Number(record.calories) || 0,
    speed: Number(record.speed) || 0,
    mets: Number(record.mets) || 0,
    hrAvg: Number(record.hrAvg) || 0,
    hrMax: Number(record.hrMax) || 0,
    hrMin: Number(record.hrMin) || 0,
    startAt: record.startAt || Date.now(),
    endAt: record.endAt || Date.now(),
    endReason: record.endReason != null ? record.endReason : null,
    status: record.status || 'finished',
    autoEnded: !!record.autoEnded,
    isSportMode: record.isSportMode === true,
    gapCount: Number(record.gapCount) || 0,
    source: record.source || 'local',
    sessionId: localSessionId
  }

  try {
    const res = await callCloudFunction({
      name: 'sportHistorySync',
      data: {
        action: 'syncLocalRecord',
        userId: currentUserId,
        token: ctx.token,
        firmwareMac: ctx.firmwareMac,
        profileId: ctx.profileId,
        record: doc
      }
    })
    if (!res.result || res.result.code !== 0) throw new Error(res.result?.msg || '运动记录上传失败')
    if (res.result && res.result.code === 0) {
      try {
        const key = `sport_records_${currentUserId}_${ctx.profileId}_${ctx.firmwareMac}`
        const list = uni.getStorageSync(key) || []
        for (const row of list) if (row.sessionId === localSessionId) row._synced = true
        uni.setStorageSync(key, list)
        uni.$emit('sport-records-synced', {
          sessionId: localSessionId,
          startAt: doc.startAt,
          endAt: doc.endAt
        })
      } catch (e) {}
    }
  } catch (e) {
    console.warn('[syncSportRecord] 云函数调用失败', e)
    throw e
  }
}

/* ================= HRV ================= */
export function waitHrvPageChain() { return _hrvPageChain }

function normalizeHrvRecord(r) {
  if (!r) return null
  const bpSys = Number(r.bpSystolic != null ? r.bpSystolic : (r.systolicBP != null ? r.systolicBP : (r.highBP != null ? r.highBP : 0))) || 0
  const bpDia = Number(r.bpDiastolic != null ? r.bpDiastolic : (r.diastolicBP != null ? r.diastolicBP : (r.lowBP != null ? r.lowBP : 0))) || 0
  return {
    dataId1: r.dataId1 != null ? r.dataId1 : 0,
    dataId2: r.dataId2 != null ? r.dataId2 : 0,
    packetSeq: r.packetSeq != null ? r.packetSeq : 0,
    ts: r.ts,
    hrv: Number(r.hrv) || 0,
    heartRate: Number(r.heartRate) || 0,
    stress: Number(r.stress != null ? r.stress : r.fatigue) || 0,
    fatigue: Number(r.fatigue != null ? r.fatigue : r.stress) || 0,
    bpSystolic: bpSys,
    bpDiastolic: bpDia,
    vascularAging: r.vascularAging != null ? r.vascularAging : null
  }
}

export async function syncHrvPage(records, cursor) {
  if (!Array.isArray(records) || !records.length) return { code: 0, added: 0 }
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return { code: 1, msg: 'missing id' }
  const normalized = records.map(normalizeHrvRecord).filter(Boolean)

  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  _hrvPageChain = _hrvPageChain.then(async () => {
    try {
      const res = await callCloudFunction({
        name: 'hrvSync',
        data: { action: 'syncPage', userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, records: normalized, cursor }
      })
      return (res && res.result) || { code: 1 }
    } catch (e) { return { code: 1, msg: e.message || String(e) } }
  })
  return _hrvPageChain
}

export async function getHrvCursor() {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return null
    const res = await callCloudFunction({
      name: 'hrvSync',
      data: { action: 'getCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId }
    })
    const r = (res && res.result) || {}
    if (r.code !== 0) return null
    const doc = r.data || null
    if (!doc) return null
    let parsed = {}
    try { parsed = doc.cursor ? JSON.parse(doc.cursor) : {} } catch (e) { parsed = {} }
    return { ...doc, ...parsed, lastDataId1: parsed.id1 || 0, lastDataId2: parsed.id2 || 0, lastRecordTs: parsed.recordTs || 0 }
  } catch (e) { return null }
}

export async function updateHrvCursor(cursor) {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return
    await callCloudFunction({
      name: 'hrvSync',
      data: { action: 'updateCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, cursor }
    })
  } catch (e) {}
}

export async function syncHrv(records) {
  if (!Array.isArray(records) || !records.length) return
  return syncHrvPage(records, null)
}

/* ================= 自动血氧 0x66 ================= */
export async function syncSpo2Page(records, cursor) {
  if (!Array.isArray(records) || !records.length) return { code: 0, added: 0 }
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return { code: 1, msg: 'missing id' }

  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  _spo2PageChain = _spo2PageChain.then(async () => {
    try {
      const res = await callCloudFunction({
        name: 'spo2Sync',
        data: { action: 'syncPage', userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, records, cursor }
      })
      return (res && res.result) || { code: 1 }
    } catch (e) { return { code: 1, msg: e.message || String(e) } }
  })
  return _spo2PageChain
}

export async function getSpo2Cursor() {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return null
    const res = await callCloudFunction({
      name: 'spo2Sync',
      data: { action: 'getCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId }
    })
    const r = (res && res.result) || {}
    if (r.code !== 0) return null
    const doc = r.data || null
    if (!doc) return null
    let parsed = {}
    try { parsed = doc.cursor ? JSON.parse(doc.cursor) : {} } catch (e) { parsed = {} }
    return { ...doc, ...parsed, lastDataId1: parsed.id1 || 0, lastDataId2: parsed.id2 || 0, lastDataNo: parsed.dataNo || 0, lastRecordTs: parsed.measureTs || 0 }
  } catch (e) { return null }
}

export async function updateSpo2Cursor(cursor) {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return
    await callCloudFunction({
      name: 'spo2Sync',
      data: { action: 'updateCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, cursor }
    })
  } catch (e) {}
}

export async function syncSpo2(records) {
  if (!Array.isArray(records) || !records.length) return
  const normalized = records.map(r => ({
    dataId1: 0, dataId2: 0, dataNo: r.dataNo != null ? r.dataNo : -1, ts: r.ts, spo2: Number(r.spo2) || 0, rawHex: null
  }))
  return syncSpo2Page(normalized, null)
}

/* ================= 0x09 实时血氧 ================= */
const SPO2_REALTIME_MAX = 240

export function enqueueRealtimeSpo2(ts, spo2) {
  const sp = Number(spo2)
  if (!Number.isFinite(sp) || sp <= 0 || sp > 100) return
  const minuteTs = Math.floor(Number(ts) / 60000) * 60000
  const exist = _spo2RealtimeQueue.find(x => x.ts === minuteTs)
  if (exist) exist.spo2 = sp
  else _spo2RealtimeQueue.push({ ts: minuteTs, spo2: sp })
  if (_spo2RealtimeQueue.length > SPO2_REALTIME_MAX) _spo2RealtimeQueue.splice(0, _spo2RealtimeQueue.length - SPO2_REALTIME_MAX)
}

export function flushRealtimeSpo2() {
  if (!_spo2RealtimeQueue.length) return Promise.resolve()
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId || !userId || userId === 'anonymous') return Promise.resolve()

  const list = _spo2RealtimeQueue.splice(0)
  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  _spo2RealtimeFlushChain = _spo2RealtimeFlushChain.then(async () => {
    try {
      const res = await callCloudFunction({
        name: 'spo2Sync',
        data: { action: 'syncRealtime', userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, records: list.map(x => ({ ts: x.ts, spo2: x.spo2, source: '0x09' })) }
      })
      const r = (res && res.result) || {}
      if (r.code !== 0) { for (const x of list) enqueueRealtimeSpo2(x.ts, x.spo2) }
    } catch (e) { for (const x of list) enqueueRealtimeSpo2(x.ts, x.spo2) }
  })
  return _spo2RealtimeFlushChain
}

/* ================= 0x28 APP 手动血氧 ================= */
export async function syncManualSpo2Record(record) {
  if (!record || !record.ts) return { code: 1 }
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return { code: 1, msg: 'missing id' }
  const spo2 = Number(record.spo2)
  if (!Number.isFinite(spo2) || spo2 <= 0 || spo2 > 100) return { code: 1, msg: 'invalid spo2' }
  try {
    const res = await callCloudFunction({
      name: 'spo2Sync',
      data: {
        action: 'syncManual', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
        record: { ts: Number(record.ts), spo2, mode: Number(record.mode) || 0x03, durationSec: Number(record.durationSec) || 30, measureType: record.measureType || 'spo2', source: record.source || '0x28' }
      }
    })
    return (res && res.result) || { code: 1 }
  } catch (e) { return { code: 1, msg: e.message || String(e) } }
}

/* ================= 0x67 设备手动血氧 ================= */
export async function syncManualSpo2(records, cursor) {
  if (!Array.isArray(records) || !records.length) return { code: 0, added: 0 }
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return { code: 1, msg: 'missing id' }

  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  _manualSpo2PageChain = _manualSpo2PageChain.then(async () => {
    let added = 0, updated = 0
    const payloadRecords = records.map(r => ({
      ts: Number(r.ts), spo2: Number(r.spo2) || 0, mode: Number(r.mode) || 0,
      durationSec: Number(r.durationSec) || 0, measureType: r.measureType || 'spo2', source: '0x67'
    }))
    const concurrency = 3
    for (let i = 0; i < payloadRecords.length; i += concurrency) {
      const chunk = payloadRecords.slice(i, i + concurrency)
      await Promise.all(chunk.map(async (r) => {
        try {
          const res = await callCloudFunction({
            name: 'spo2Sync',
            data: { action: 'syncManual', userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, record: r }
          })
          const rr = (res && res.result) || {}
          if (rr.code === 0) { added += rr.added || 0; updated += rr.updated || 0 }
        } catch (e) {}
      }))
    }
    if (cursor) { try { await updateManualSpo2Cursor(cursor) } catch (e) {} }
    return { code: 0, added, updated }
  })
  return _manualSpo2PageChain
}

export async function getManualSpo2Cursor() {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return null
    const res = await callCloudFunction({
      name: 'spo2Sync',
      data: { action: 'getCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, cursorType: '0x67' }
    })
    const r = (res && res.result) || {}
    if (r.code !== 0) return null
    const doc = r.data || null
    if (!doc) return null
    let parsed = {}
    try { parsed = doc.cursor ? JSON.parse(doc.cursor) : {} } catch (e) { parsed = {} }
    return { ...doc, ...parsed, lastDataId1: parsed.id1 || 0, lastDataId2: parsed.id2 || 0, lastRecordTs: parsed.recordTs || 0 }
  } catch (e) { return null }
}

export async function updateManualSpo2Cursor(cursor) {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return
    await callCloudFunction({
      name: 'spo2Sync',
      data: { action: 'updateCursor', userId, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, cursor, cursorType: '0x67' }
    })
  } catch (e) {}
}

/* ================= 体温 ================= */
export async function syncTemperature(records) {
  if (!Array.isArray(records) || !records.length) return
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return

  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  const payloadRecords = records.map(r => ({
    ts: r.ts, dateKey: dateKeyFromTs(r.ts),
    dataId1: r.dataId1 != null ? r.dataId1 : 0,
    dataId2: r.dataId2 != null ? r.dataId2 : 0,
    temperature: Number(r.temperature) || 0,
    temperatureRaw: Number(r.temperatureRaw) || 0, source: '0x62'
  }))
  const concurrency = 3
  for (let i = 0; i < payloadRecords.length; i += concurrency) {
    const chunk = payloadRecords.slice(i, i + concurrency)
    await Promise.all(chunk.map(async (r) => {
      try {
        await callCloudFunction({
          name: 'healthRecords',
          data: { kind: 'temperature', action: 'upsert', userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, record: r }
        })
      } catch (e) {}
    }))
  }
}

/* ================= PPI ================= */
export async function syncPpi(records) {
  if (!Array.isArray(records) || !records.length) return
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return

  const currentMac = ctx.firmwareMac
  const currentProfileId = ctx.profileId
  const currentUserId = userId

  const payloadRecords = records.map(r => ({
    ts: r.ts, dateKey: dateKeyFromTs(r.ts),
    dataId1: r.dataId1 != null ? r.dataId1 : 0,
    dataId2: r.dataId2 != null ? r.dataId2 : 0,
    dataNo: r.dataNo != null ? r.dataNo : 0,
    cc: Number(r.cc) || 0, idSeq: Number(r.idSeq) || 0,
    samples: Array.isArray(r.samples) ? r.samples : [], source: '0x63'
  }))
  const concurrency = 3
  for (let i = 0; i < payloadRecords.length; i += concurrency) {
    const chunk = payloadRecords.slice(i, i + concurrency)
    await Promise.all(chunk.map(async (r) => {
      try {
        await callCloudFunction({
          name: 'healthRecords',
          data: { kind: 'ppi', action: 'upsert', userId: currentUserId, firmwareMac: currentMac, profileId: currentProfileId, record: r }
        })
      } catch (e) {}
    }))
  }
}

/* ================= 运动历史 0x5C ================= */
export async function syncSportHistoryPage(records, cursor) {
  if (!Array.isArray(records) || !records.length) return { code: 0, added: 0 }
  const ctx = getCtx()
  if (!ctx.firmwareMac || !ctx.profileId) return { code: 1, msg: 'missing id' }
  try {
    const res = await callCloudFunction({
      name: 'sportHistorySync',
      data: { action: 'syncPage', userId, token: ctx.token, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, records, cursor }
    })
    return (res && res.result) || { code: 1 }
  } catch (e) { return { code: 1, msg: e.message || String(e) } }
}

export async function getSportHistoryCursor() {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return null
    const res = await callCloudFunction({
      name: 'sportHistorySync',
      data: { action: 'getCursor', userId, token: ctx.token, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId }
    })
    const r = (res && res.result) || {}
    return r.code === 0 ? (r.data || null) : null
  } catch (e) { return null }
}

export async function updateSportHistoryCursor(cursor) {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return
    await callCloudFunction({
      name: 'sportHistorySync',
      data: { action: 'updateCursor', userId, token: ctx.token, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId, cursor }
    })
  } catch (e) {}
}

export async function resetSportHistoryCursor() {
  try {
    const ctx = getCtx()
    if (!ctx.firmwareMac || !ctx.profileId) return
    await callCloudFunction({
      name: 'sportHistorySync',
      data: { action: 'resetCursor', userId, token: ctx.token, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId }
    })
  } catch (e) {}
}
let _retrySportAt = 0
let _retrySportCtx = ''
export async function retryPendingSportRecords() {
  const ctx = getCtx()
  const key = `sport_records_${userId}_${ctx.profileId}_${ctx.firmwareMac}`
  if (!ctx.token || !ctx.profileId || !ctx.firmwareMac || userId === 'anonymous') return
  if (_retrySportCtx === key && Date.now() - _retrySportAt < 30000) return
  _retrySportCtx = key; _retrySportAt = Date.now()
  const list = uni.getStorageSync(key) || []
  for (const row of list.filter(r => !r._synced).slice(0, 30)) {
    const current = getCtx()
    if (`sport_records_${userId}_${current.profileId}_${current.firmwareMac}` !== key) break
    await syncSportRecord(row)
  }
}