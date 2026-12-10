// utils/bleShared.js

let _writeFn = null
let _connectedCheckerFn = null

export function getSharedDeviceId() {
  return uni.getStorageSync('deviceId') || ''
}
export function setSharedDeviceId(id) {
  if (id) { try { uni.setStorageSync('deviceId', id) } catch (e) {} }
  else { try { uni.removeStorageSync('deviceId') } catch (e) {} }
}
export function setBleWriter(fn) {
  _writeFn = fn
  try { uni.__bleWriter = fn } catch (e) {}
}
export function getBleWriter() {
  if (typeof _writeFn === 'function') return _writeFn
  try { return uni.__bleWriter || null } catch (e) { return null }
}
export function isBleWriterReady() {
  return typeof getBleWriter() === 'function' && !!getSharedDeviceId()
}

/* BLE 运行时连接状态检查（供 vo2max 冷启动检测用） */
export function setBleConnectedChecker(fn) { _connectedCheckerFn = fn }
export function isBleConnected() {
  if (typeof _connectedCheckerFn === 'function') {
    try { return !!_connectedCheckerFn() } catch (e) { return false }
  }
  return false
}

function calcCrc(dv) {
  let c = 0
  for (let i = 0; i < 15; i++) c += dv.getUint8(i)
  return c & 0xFF
}
function build16(cmd, payload = []) {
  const buf = new ArrayBuffer(16)
  const dv = new DataView(buf)
  dv.setUint8(0, cmd)
  payload.forEach((b, i) => { if (i + 1 < 15) dv.setUint8(i + 1, b) })
  dv.setUint8(15, calcCrc(dv))
  return buf
}
function num2bcd(n) {
  return ((Math.floor(n / 10) & 0x0F) << 4) | (n % 10 & 0x0F)
}

export const buildStartRealtime = () => build16(0x09, [0x01, 0x01])
export const buildStopRealtime  = () => build16(0x09, [0x00])

export const buildStartSportMode = (mode = 0, cc = 0, dd = 0) =>
  build16(0x19, [0x01, mode & 0xFF, cc & 0xFF, dd & 0xFF])
export const buildPauseSportMode = (mode = 0) => build16(0x19, [0x02, mode & 0xFF])
export const buildResumeSportMode = (mode = 0) => build16(0x19, [0x03, mode & 0xFF])
export const buildStopSportMode  = () => build16(0x19, [0x04])
export const buildQuerySportMode = () => build16(0x19, [0x05])

export function buildManualMeasure({ type = 0x02, open = true, durationSec = 30 } = {}) {
  const dur = Math.max(30, durationSec)
  return build16(0x28, [type, open ? 0x01 : 0x00, 0x00, 0x00, dur & 0xFF, (dur >> 8) & 0xFF])
}
export const buildQueryMeasureStatus = () => build16(0x28, [0x80, 0x00])

export function buildSetAutoMonitoring({
  workMode = 2,
  startHH = 0, startMM = 0,
  endHH = 23, endMM = 59,
  weeks = 0x7F, intervalMin = 1, dataType = 1
} = {}) {
  return build16(0x2A, [
    workMode,
    num2bcd(startHH), num2bcd(startMM),
    num2bcd(endHH), num2bcd(endMM),
    weeks & 0x7F,
    (intervalMin >> 8) & 0xFF, intervalMin & 0xFF,
    dataType
  ])
}
export function buildGetAutoMonitoring(dataType = 1) { return build16(0x2B, [dataType]) }

export function buildSetDeviceBasicParams({ sportLight = false, hrHighLight = false, allDayHr = false } = {}) {
  const payload = new Array(14).fill(0)
  payload[4] = sportLight ? 0x81 : 0x80
  payload[5] = hrHighLight ? 0x81 : 0x80
  payload[12] = allDayHr ? 0x81 : 0x80
  return build16(0x03, payload)
}
export const buildReadDeviceBasicParams = () => build16(0x04)

export function buildReadHrDetail({ mode = 0x00, ts = 0 } = {}) {
  const payload = [mode, 0x00, 0x00]
  if (mode === 0x00 && ts > 0) {
    const t = new Date(ts + 8 * 3600000)
    payload.push(num2bcd(t.getUTCFullYear() % 100), num2bcd(t.getUTCMonth() + 1), num2bcd(t.getUTCDate()))
    payload.push(num2bcd(t.getUTCHours()), num2bcd(t.getUTCMinutes()), num2bcd(t.getUTCSeconds()))
  }
  return build16(0x54, payload)
}
export function buildReadStaticHr({ mode = 0x00, ts = 0 } = {}) {
  const payload = [mode, 0x00, 0x00]
  if (mode === 0x00 && ts > 0) {
    const t = new Date(ts + 8 * 3600000)
    payload.push(num2bcd(t.getUTCFullYear() % 100), num2bcd(t.getUTCMonth() + 1), num2bcd(t.getUTCDate()))
    payload.push(num2bcd(t.getUTCHours()), num2bcd(t.getUTCMinutes()), num2bcd(t.getUTCSeconds()))
  }
  return build16(0x55, payload)
}

export async function sendBle(buffer, retry = 2) {
  const writer = getBleWriter()
  if (typeof writer !== 'function') { throw new Error('BLE_WRITER_NOT_READY') }
  return writer(buffer, retry)
}

/* ============ 手动心率测量 ============ */
let _autoMeasureTimer = null
let _manualHrOwned = false, _manualHrGeneration = 0, _manualHrStarting = null
export function startManualHrMeasure(durationSec = 30) {
  if (_manualHrStarting) return _manualHrStarting
  _manualHrOwned = true
  const mine = _manualHrGeneration
  const task = (async () => {
    await sendBle(buildStartRealtime())
    await new Promise(r => setTimeout(r, 300))
    if (!_manualHrOwned || mine !== _manualHrGeneration) return
    await sendBle(buildManualMeasure({ type: 0x02, open: true, durationSec }))
    if (!_manualHrOwned || mine !== _manualHrGeneration) return
    if (_autoMeasureTimer) clearTimeout(_autoMeasureTimer)
    const renewMs = Math.max(5000, (durationSec - 5) * 1000)
    _autoMeasureTimer = setTimeout(() => {
      _autoMeasureTimer = null
      if (_manualHrOwned && mine === _manualHrGeneration) startManualHrMeasure(durationSec).catch(() => {})
    }, renewMs)
  })()
  _manualHrStarting = task.finally(() => { _manualHrStarting = null })
  return _manualHrStarting
}
export async function stopManualHrMeasure({ onlyIfOwned = false } = {}) {
  const owned = _manualHrOwned
  _manualHrOwned = false
  ++_manualHrGeneration
  if (_autoMeasureTimer) { clearTimeout(_autoMeasureTimer); _autoMeasureTimer = null }
  if (_manualHrStarting) await _manualHrStarting.catch(() => {})
  if (onlyIfOwned && !owned) return { stopped:false, reason:'no app-owned manual measurement' }
  await sendBle(buildManualMeasure({ type: 0x02, open: false, durationSec: 30 }))
  return { stopped:true }
}

/* ============ 手动血氧测量 ============ */
export async function startManualSpo2Measure(durationSec = 30) {
  await sendBle(buildStartRealtime())
  await new Promise(r => setTimeout(r, 300))
  await sendBle(buildManualMeasure({ type: 0x03, open: true, durationSec }))
}
export async function stopManualSpo2Measure() {
  await sendBle(buildManualMeasure({ type: 0x03, open: false, durationSec: 30 }))
}

/* ============ 全天心率监测：先发 0x09 再发 0x2A ============ */
export async function enableAutoHrMonitoring(intervalMin = 1) {
  await sendBle(buildStartRealtime())
  await new Promise(r => setTimeout(r, 300))
  await sendBle(buildSetAutoMonitoring({
    workMode: 2, startHH: 0, startMM: 0, endHH: 23, endMM: 59,
    weeks: 0x7F, intervalMin, dataType: 1
  }))
}

export function vibrateShort() { try { uni.vibrateShort({ fail: () => {} }) } catch (e) {} }
export function vibrateLong()  { try { uni.vibrateLong({ fail: () => {} }) } catch (e) {} }

export default {
  setSharedDeviceId, getSharedDeviceId, setBleWriter, getBleWriter, isBleWriterReady, sendBle,
  setBleConnectedChecker, isBleConnected,
  buildStartRealtime, buildStopRealtime,
  buildStartSportMode, buildStopSportMode, buildQuerySportMode,
  buildManualMeasure, buildQueryMeasureStatus,
  buildSetAutoMonitoring, buildGetAutoMonitoring,
  buildSetDeviceBasicParams, buildReadDeviceBasicParams,
  buildReadHrDetail, buildReadStaticHr,
  startManualHrMeasure, stopManualHrMeasure,
  startManualSpo2Measure, stopManualSpo2Measure,
  enableAutoHrMonitoring,
  vibrateShort, vibrateLong
}