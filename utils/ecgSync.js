import { callCloudFunction } from './cloudCall.js'
// utils/ecgSync.js
const FLUSH_SIZE = 20
const FLUSH_INTERVAL = 3000
const MAX_BUF = 200

let _buf = []
let _chain = Promise.resolve()
let _timer = null

const _uid = () => uni.getStorageSync('userInfo')?._id || 'anonymous'
const _mac = () => (uni.getStorageSync('deviceId') || '').toUpperCase()
const pad = (n) => String(n).padStart(2, '0')
const dateKeyFromTs = (ts) => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function packDoc(sessionId, seq, points) {
  const ts = Date.now()
  const d = new Date(ts)
  return {
    userId: _uid(),
    deviceMac: _mac(),
    sessionId,
    ts,
    dateKey: dateKeyFromTs(ts),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),   // ← 保证 0-59，不再出现 60
    sequence: seq,
    samples: points,
    sampleCount: points.length,
    source: '0x07',
    updatedAt: ts
  }
}

export function pushEcgPacket({ sessionId, seq, points }) {
  if (!sessionId || !Array.isArray(points) || !points.length) return
  const userId = _uid()
  const deviceMac = _mac()
  if (!userId || userId === 'anonymous' || !deviceMac) return

  _buf.push(packDoc(sessionId, seq, points))
  if (_buf.length > MAX_BUF) _buf.splice(0, _buf.length - MAX_BUF)

  if (_buf.length >= FLUSH_SIZE) {
    flushEcg()
  } else if (!_timer) {
    _timer = setTimeout(() => { _timer = null; flushEcg() }, FLUSH_INTERVAL)
  }
}

export function flushEcg() {
  if (_timer) { clearTimeout(_timer); _timer = null }
  if (!_buf.length) return _chain

  const docs = _buf.splice(0)
  const userId = docs[0].userId
  const deviceMac = docs[0].deviceMac

  _chain = _chain.then(async () => {
    try {
      const res = await callCloudFunction({
        name: 'ecgRawSync',
        data: { docs, query: { userId, deviceMac } }
      })
      const r = (res && res.result) || {}
      if (r.code !== 0) {
        console.warn('❌ ecgRawSync:', r.msg)
        _buf = docs.concat(_buf).slice(0, MAX_BUF)
      }
    } catch (e) {
      console.warn('❌ ecgRawSync 异常:', e)
      _buf = docs.concat(_buf).slice(0, MAX_BUF)
    }
  })
  return _chain
}

export function resetEcgSync() {
  if (_timer) { clearTimeout(_timer); _timer = null }
  _buf = []
  _chain = Promise.resolve()
}

export default { pushEcgPacket, flushEcg, resetEcgSync }