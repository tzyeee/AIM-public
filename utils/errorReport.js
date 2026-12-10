import { callCloud } from './cloudCall.js'
// Normal production error reporting only; no diagnostic UI or probe commands.
let _userId = 'anonymous'

const FLUSH_INTERVAL = 3000
const MAX_BATCH = 20
const MAX_BUFFER = 200

const QUEUE_KEY = 'error_report_pending_v16'
function restore() {try {const q=uni.getStorageSync(QUEUE_KEY);return Array.isArray(q)?q.slice(-MAX_BUFFER):[]}catch(e){return []}}
let _buffer = restore()
let _inflight = []
let _flushTimer = null
let _flushing = false
let _failures = 0, _serial = 0
function persist() {try {uni.setStorageSync(QUEUE_KEY,_inflight.concat(_buffer).slice(-MAX_BUFFER))}catch(e){}}

function nowTs() { return Date.now() }

function getDeviceMac() {
  try {
    // ★ 优先 firmwareMac（真实 MAC），deviceId 兜底
    return (uni.getStorageSync('firmwareMac') || uni.getStorageSync('deviceId') || '').toUpperCase()
  } catch (e) { return '' }
}

function normalizeError(err) {
  if (!err) return { message: '', stack: '' }
  if (typeof err === 'string') return { message: err, stack: '' }
  const message = err.errMsg || err.message || err.msg || (typeof err.toString === 'function' ? err.toString() : String(err))
  const stack = err.stack || ''
  return { message, stack }
}

function buildLog(tag, err, extra) {
  const { message, stack } = normalizeError(err)
  const ts = nowTs()
  const log = {
    logId: `${ts.toString(36)}-${(++_serial).toString(36)}-${Math.random().toString(36).slice(2,10)}`,
    userId: _userId,
    deviceMac: getDeviceMac(),
    tag: tag || 'unknown',
    message: String(message || '').slice(0, 500),
    stack: String(stack || '').slice(0, 2000),
    extra: {},
    ts
  }
  log.extra.clientVersion='AIM-20261127-RELIABILITY-v16'
  log.extra.phoneTimezoneOffsetMinutes=-new Date().getTimezoneOffset()
  if (extra && typeof extra === 'object') {
    for (const k of Object.keys(extra)) log.extra[k] = extra[k]
  }
  if (err && typeof err === 'object') {
    if(err.protocol && typeof err.protocol==='object')log.extra.protocol=err.protocol
    if (err.errCode != null && log.extra.errCode == null) log.extra.errCode = err.errCode
    if (err.code != null && log.extra.code == null) log.extra.code = err.code
  }
  return log
}

function scheduleFlush() {
  if (_flushTimer) return
  _flushTimer = setTimeout(() => {
    _flushTimer = null
    flush()
  }, Math.min(60000, FLUSH_INTERVAL * 2 ** Math.min(_failures, 5)))
}

async function flush() {
  if (_flushing) return
  if (!_buffer.length) return
  _flushing = true
  const batch = _buffer.splice(0, MAX_BATCH)
  _inflight=batch;persist()
  try {
    if (typeof uniCloud !== 'undefined' && uniCloud && typeof uniCloud.callFunction === 'function') {
      const res = await callCloud('reportError', {logs:batch}, {timeoutMs:10000})
      const r = (res && res.result) || {}
      if (r.code !== 0) throw Error(r.msg || 'ERROR_REPORT_REJECTED')
      _failures=0
    } else {
      throw Error('ERROR_REPORT_CLOUD_UNAVAILABLE')
    }
  } catch (e) {
    // ★ 核心修复：上报失败时保留最新产生的错误日志，丢弃最旧的
    const merged = batch.concat(_buffer)
    _buffer = merged.length > MAX_BUFFER ? merged.slice(-MAX_BUFFER) : merged
    _failures++
    console.warn('⚠️ errorReport 上报失败，回滚队列:', e && (e.message || e.errMsg || e))
  } finally {
    _inflight=[];persist()
    _flushing = false
    if (_buffer.length) scheduleFlush()
  }
}

export function setUserId(id) { _userId = id || 'anonymous' }

export function reportError(tag, err, extra) {
  if(err?.noReport===true)return null
  const log = buildLog(tag, err, extra)
  try { console.log('[errorReport] '+JSON.stringify(log)) } catch (e) {}
  _buffer.push(log)
  if (_buffer.length > MAX_BUFFER) {
    const drop = _buffer.length - MAX_BUFFER
    // ★ 缓冲区超限时，丢弃最旧的
    _buffer.splice(0, drop)
    console.warn(`⚠️ errorReport 缓冲超限，丢弃最旧 ${drop} 条`)
  }
  persist()
  if (_buffer.length >= MAX_BATCH) {
    if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null }
    flush()
  } else {
    scheduleFlush()
  }
  return log
}

export function flushErrorReport() {
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null }
  return flush()
}

export default { setUserId, reportError, flushErrorReport }