// utils/bleWrite.js
let _deviceId = ''
let _reporter = null

export function setBleDeviceId(id) { _deviceId = id }
export function setErrorReporter(fn) { _reporter = fn }

const SERVICE_UUID = '0000FFF0-0000-1000-8000-00805F9B34FB'
const TX_UUID      = '0000FFF6-0000-1000-8000-00805F9B34FB'

// 设备响应慢时 3 秒不够；8 秒兼顾等待与队列阻塞
const WRITE_TIMEOUT_MS = 8000

let _taskQueue = []
let _isWriting = false

function _getCmd(buffer) {
  try {
    if (!buffer) return -1
    const u8 = new Uint8Array(buffer)
    return u8.length > 0 ? u8[0] : -1
  } catch (e) { return -1 }
}

function _processQueue() {
  if (_isWriting || _taskQueue.length === 0 || !_deviceId) return
  _isWriting = true

  const task = _taskQueue.shift()
  
  const execute = async () => {
    let ok = await _writeOnce(task.buffer)
    let attempts = 0
    while (!ok && attempts < task.retry) {
      attempts++
      await new Promise(r => setTimeout(r, 150))
      ok = await _writeOnce(task.buffer)
    }
    if (ok) {
      task.resolve(true)
    } else {
      // ★ 核心修复：重试耗尽后，抛出异常，让上层能捕获
      task.reject(new Error('BLE_WRITE_FAILED'))
    }
  }

  execute().catch(e => {
    task.reject(e)
  }).finally(() => {
    _isWriting = false
    _processQueue()
  })
}

function _writeOnce(buffer) {
  return new Promise((resolve) => {
    let done = false
    const cmd = _getCmd(buffer)
    const timer = setTimeout(() => {
      if (done) return
      done = true
      if (_reporter) _reporter('ble.write.timeout', { errMsg: `write timeout` }, { cmd, deviceId: _deviceId })
      resolve(false)
    }, WRITE_TIMEOUT_MS)

    try {
      uni.writeBLECharacteristicValue({
        deviceId: _deviceId,
        serviceId: SERVICE_UUID,
        characteristicId: TX_UUID,
        value: buffer,
        success: () => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve(true)
        },
        fail: (err) => {
          if (done) return
          done = true
          clearTimeout(timer)
          if (_reporter) _reporter('ble.write', err, { cmd })
          resolve(false)
        }
      })
    } catch (e) {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(false)
    }
  })
}

export function writeBLE(buffer, retry = 2) {
  if (!_deviceId) return Promise.reject(new Error('BLE_NO_DEVICE'))
  const buf = buffer && buffer.slice ? buffer.slice(0) : buffer
  
  return new Promise((resolve, reject) => {
    _taskQueue.push({ buffer: buf, retry, resolve, reject })
    _processQueue()
  })
}

/**
 * 清空当前未发送的 BLE 任务队列
 */
export function clearBleWriteQueue() {
  while (_taskQueue.length > 0) {
    const task = _taskQueue.shift()
    if (task.reject) task.reject(new Error('BLE_QUEUE_CLEARED'))
  }
}