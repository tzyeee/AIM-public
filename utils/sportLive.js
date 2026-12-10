import { callCloudFunction } from './cloudCall.js'

// utils/sportLive.js
let userId = 'anonymous'
export function setUserId(id) {
  const next = id || 'anonymous'
  userId = next
}

const SESSION_KEY = 'sport_active_session'
const GPS_PREFIX = 'sport_gps_'

const GPS_CLOUD_BATCH = 20
const GPS_CLOUD_FLUSH_INTERVAL = 30 * 1000
let _gpsCloudQueue = []
let _gpsCloudFlushTimer = null
let _gpsSeqMap = {}
let _lastGpsSessionId = ''

const LIVE_CLOUD_BATCH = 20
const LIVE_CLOUD_FLUSH_INTERVAL = 30 * 1000
let _liveCloudQueue = []
let _liveCloudFlushTimer = null

function getCtx() {
  const user = uni.getStorageSync('userInfo') || {}
  return { uid: user._id || user.userId || userId || 'anonymous', profileId: user.activeProfileId || '', firmwareMac: String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase() }
}

function getBaseKey(ctx) { return `${ctx.uid}_${ctx.profileId}_${ctx.firmwareMac}` }
function readDailySteps() { try { const n = Number(uni.getStorageSync('live_steps')); return Number.isFinite(n) && n > 0 ? n : 0 } catch (e) { return 0 } }
function readDailyCalories() { try { const n = Number(uni.getStorageSync('live_calories')); return Number.isFinite(n) && n > 0 ? n : 0 } catch (e) { return 0 } }
function readDailyDistance() { try { const n = Number(uni.getStorageSync('live_distance')); return Number.isFinite(n) && n > 0 ? n : 0 } catch (e) { return 0 } }

export function getSessionId() { try { const s = uni.getStorageSync(SESSION_KEY); return s && s.sessionId ? s.sessionId : '' } catch (e) { return '' } }

let gpsFlushing=null,liveFlushing=null
const QUEUE_KEY='sport_upload_queue_v3'
let restoredQueue=false
function restoreQueue() {
  if(restoredQueue)return
  restoredQueue=true
  const q=uni.getStorageSync(QUEUE_KEY)||{}
  _gpsCloudQueue=Array.isArray(q.gps)?q.gps:[]
  _liveCloudQueue=Array.isArray(q.live)?q.live:[]
}
function persistQueue(){uni.setStorageSync(QUEUE_KEY,{gps:_gpsCloudQueue,live:_liveCloudQueue})}
function scheduleGpsCloudFlush(){if(!_gpsCloudFlushTimer)_gpsCloudFlushTimer=setTimeout(()=>{_gpsCloudFlushTimer=null;flushGpsCloud().catch(()=>{})},GPS_CLOUD_FLUSH_INTERVAL)}
function scheduleLiveCloudFlush(){if(!_liveCloudFlushTimer)_liveCloudFlushTimer=setTimeout(()=>{_liveCloudFlushTimer=null;flushSportLiveCloud().catch(()=>{})},LIVE_CLOUD_FLUSH_INTERVAL)}
async function uploadQueue(gps){
  restoreQueue()
  const ctx=getCtx(),key=getBaseKey(ctx)
  const queue=gps?_gpsCloudQueue:_liveCloudQueue
  const list=queue.filter(x=>x.contextKey===key).slice(0,100)
  if(!list.length||ctx.uid==='anonymous'||!ctx.profileId||!ctx.firmwareMac)return
  const response=await callCloudFunction({name:'sportLiveSync',data:{action:gps?'syncGps':'syncLive',userId:ctx.uid,firmwareMac:ctx.firmwareMac,profileId:ctx.profileId,records:list.map(({contextKey,...doc})=>doc)}})
  if(response.result?.code!==0)throw new Error(response.result?.msg||'sport upload failed')
  const sent=new Set(list)
  if(gps)_gpsCloudQueue=_gpsCloudQueue.filter(x=>!sent.has(x))
  else _liveCloudQueue=_liveCloudQueue.filter(x=>!sent.has(x))
  persistQueue()
}
export function flushGpsCloud(){
  if(gpsFlushing)return gpsFlushing
  gpsFlushing=uploadQueue(true).finally(()=>{gpsFlushing=null;if(_gpsCloudQueue.length)scheduleGpsCloudFlush()})
  return gpsFlushing
}
export function flushSportLiveCloud(){
  if(liveFlushing)return liveFlushing
  liveFlushing=uploadQueue(false).finally(()=>{liveFlushing=null;if(_liveCloudQueue.length)scheduleLiveCloudFlush()})
  return liveFlushing
}

export function startSession(sport, sportCode, startedAt, mode = 'gps', isSportMode = false, skipLiveCloud = false) {
  restoreQueue()
  const ctx = getCtx()
  if (!ctx.uid || ctx.uid === 'anonymous' || !ctx.profileId || !ctx.firmwareMac) return ''
  const existing=uni.getStorageSync(SESSION_KEY)
  if(existing?.sessionId)throw new Error('SPORT_SESSION_ALREADY_RUNNING')
  const sessionId = `sp_${ctx.firmwareMac}_${startedAt}_${Date.now()}`
  const session = {
    sessionId, userId: ctx.uid, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
    sport, sportCode, mode, startedAt, lastSampleAt: Date.now(), samples: [], gapCount: 0,
    isSportMode: isSportMode === true, skipLiveCloud: skipLiveCloud === true,
    baselineSteps: readDailySteps(), baselineCalories: readDailyCalories(), baselineDistance: readDailyDistance()
  }
  try { uni.setStorageSync(SESSION_KEY, session) } catch (e) {}
  try { uni.removeStorageSync(GPS_PREFIX + getBaseKey(ctx) + '_' + sessionId) } catch (e) {}
  if (_lastGpsSessionId && _lastGpsSessionId !== sessionId) {
    flushGpsCloud().catch(() => {})
    _gpsSeqMap = {}
  }
  _lastGpsSessionId = sessionId
  _gpsSeqMap[sessionId] = 0
  return sessionId
}

export function restoreSession({ sessionId, sport, sportCode, devStartTs, paused }) {
  const ctx = getCtx()
  if (!ctx.uid || !ctx.profileId || !ctx.firmwareMac) return ''
  const sid = sessionId || `sp_restore_${ctx.firmwareMac}_${devStartTs}_${Date.now()}`
  const session = {
    sessionId: sid, userId: ctx.uid, firmwareMac: ctx.firmwareMac, profileId: ctx.profileId,
    sport, sportCode, mode: 'gps', startedAt: devStartTs, lastSampleAt: Date.now(), samples: [], gapCount: 0,
    isSportMode: false, skipLiveCloud: false,
    baselineSteps: readDailySteps(), baselineCalories: readDailyCalories(), baselineDistance: readDailyDistance()
  }
  try { uni.setStorageSync(SESSION_KEY, session) } catch (e) {}
  _lastGpsSessionId = sid
  if (!_gpsSeqMap[sid]) _gpsSeqMap[sid] = 0
  return sid
}

export function setSessionStartAt(devStartTs) { try { const s = uni.getStorageSync(SESSION_KEY); if (!s) return; s.startedAt = devStartTs; uni.setStorageSync(SESSION_KEY, s) } catch (e) {} }
export function setSessionSportMode(isSportMode) { try { const s = uni.getStorageSync(SESSION_KEY); if (!s) return; s.isSportMode = isSportMode === true; uni.setStorageSync(SESSION_KEY, s) } catch (e) {} }
export function pauseSession() { const s=uni.getStorageSync(SESSION_KEY);if(s){s.paused=true;uni.setStorageSync(SESSION_KEY,s)} }
export function resumeSession() { const s=uni.getStorageSync(SESSION_KEY);if(s){s.paused=false;uni.setStorageSync(SESSION_KEY,s)} }

export function pushGpsPoint(point) {
  const ctx = getCtx()
  const s = getSessionId()
  if (!ctx.uid || !ctx.profileId || !ctx.firmwareMac || !s) return
  const key = GPS_PREFIX + getBaseKey(ctx) + '_' + s
  const now = Date.now()
  const seq = (_gpsSeqMap[s] || 0) + 1
  _gpsSeqMap[s] = seq
  const rec = { lat: Number(point.lat) || 0, lng: Number(point.lng) || 0, accuracy: Number(point.accuracy) || 0, speed: Number(point.speed) || 0, ts: now }
  try {
    const list = uni.getStorageSync(key) || []
    list.push(rec)
    if (list.length > 5000) list.splice(0, list.length - 5000)
    uni.setStorageSync(key, list)
  } catch (e) {}
  restoreQueue()
  _gpsCloudQueue.push({ contextKey:getBaseKey(ctx), sessionId: s, seq, ts: now, lat: rec.lat, lng: rec.lng, accuracy: rec.accuracy, speed: rec.speed })
  persistQueue()
  if (_gpsCloudQueue.length >= GPS_CLOUD_BATCH) flushGpsCloud().catch(() => {})
  else scheduleGpsCloudFlush()
}

export function push(sample) {
  const ctx = getCtx()
  if (!ctx.uid || !ctx.profileId || !ctx.firmwareMac) return
  let session
  try { session = uni.getStorageSync(SESSION_KEY) } catch (e) { return }
  if (!session || session.userId !== ctx.uid || session.profileId !== ctx.profileId || session.firmwareMac !== ctx.firmwareMac || session.paused) return
  const now = Date.now()
  const last = session.lastSampleAt || now
  if (now - last > 15000) session.gapCount = (session.gapCount || 0) + 1
  session.lastSampleAt = now
  const finalSteps = Number(sample.steps) || 0
  const finalCalories = Number(sample.calories) || 0
  const finalDistance = Number(sample.distance) || 0
  const finalHr = Number(sample.hr) || 0
  const finalElapsed = Number(sample.elapsed) || 0
  session.samples.push({ ts: now, hr: finalHr, steps: finalSteps, calories: finalCalories, distance: finalDistance, elapsed: finalElapsed, source:sample.source||'0x18',hrSource:sample.hrSource||'0x18',stepsSource:sample.stepsSource||'0x18' })
  if (session.samples.length > 5000) session.samples.splice(0, 1000)
  try { uni.setStorageSync(SESSION_KEY, session) } catch (e) {}
  if (!session.skipLiveCloud) {
    restoreQueue()
    _liveCloudQueue.push({ contextKey:getBaseKey(ctx), sessionId: session.sessionId, ts: now, hr: finalHr, steps: finalSteps, calories: finalCalories, distance: finalDistance, elapsed: finalElapsed, source:sample.source||'0x18',hrSource:sample.hrSource||'0x18',stepsSource:sample.stepsSource||'0x18' })
    persistQueue()
    if (_liveCloudQueue.length >= LIVE_CLOUD_BATCH) flushSportLiveCloud().catch(() => {})
    else scheduleLiveCloudFlush()
  }
}

export async function summarizeSession(sessionId) {
  let session
  try { session = uni.getStorageSync(SESSION_KEY) } catch (e) { return null }
  if (!session || session.sessionId !== sessionId) return null
  const samples = session.samples || []
  const validHr = samples.map(s => s.hr).filter(h => h > 0 && h <= 250)
  const lastSample = samples[samples.length - 1] || {}
  const duration = lastSample.elapsed || Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000))
  const hrAvg = validHr.length ? Math.round(validHr.reduce((a, b) => a + b, 0) / validHr.length) : 0
  const hrMax = validHr.length ? Math.max(...validHr) : 0
  const hrMin = validHr.length ? Math.min(...validHr) : 0
  let steps = 0, distance = 0, calories = 0
  for (const s of samples) {
    if (s.steps > steps) steps = s.steps
    if (s.distance > distance) distance = s.distance
    if (s.calories > calories) calories = s.calories
  }
  const has09=samples.some(s=>s.hrSource==='0x09'||s.stepsSource==='0x09')
  const has18=samples.some(s=>(s.hr>0&&s.hrSource==='0x18')||s.stepsSource==='0x18')
  return {
    sessionId, duration, steps, distance, calories, source:has09?(has18?'0x18+0x09':'0x09-fallback'):has18?'0x18':'unknown',
    speed: duration > 0 ? Number(((distance || 0) / (duration / 3600)).toFixed(2)) : 0,
    mets: 0, hrAvg, hrMax, hrMin, gapCount: session.gapCount || 0,
    startAt: session.startedAt, endAt: session.startedAt + duration * 1000,
    isSportMode: session.isSportMode === true, skipLiveCloud: session.skipLiveCloud === true
  }
}

export async function markGaps(sessionId) {}

export async function stopSession() {
  // Samples are journaled on push. Detach the exact local session before any
  // network wait so a late upload cannot remove a newly started workout.
  restoreQueue()
  persistQueue()
  try {
    const s = uni.getStorageSync(SESSION_KEY)
    if (s) {
      const ctx = {uid:s.userId,profileId:s.profileId,firmwareMac:s.firmwareMac}
      const key = GPS_PREFIX + getBaseKey(ctx) + '_' + s.sessionId
      uni.removeStorageSync(key)
      if (_gpsSeqMap[s.sessionId]) delete _gpsSeqMap[s.sessionId]
    }
  } catch (e) {}
  try { uni.removeStorageSync(SESSION_KEY) } catch (e) {}
  _lastGpsSessionId = ''
  flushGpsCloud().catch(()=>{})
  flushSportLiveCloud().catch(()=>{})
}

export async function flushNow() {
  try { await flushGpsCloud() } catch (e) {}
  try { await flushSportLiveCloud() } catch (e) {}
}
export function retryOnBoot() {restoreQueue();flushNow().catch(()=>{})}