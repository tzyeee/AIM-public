// utils/cloudSync.js
let userId = 'anonymous'
let autoTimer = null

export function setUserId(id) {
  userId = id || 'anonymous'
}

export function startAutoUpload() {
  if (autoTimer) return
  autoTimer = setInterval(() => {
    flushMinuteData()
  }, 60000)
}

export function stopAutoUpload() {
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null }
}

// 方案 A：pushSample 保留接口兼容，不再累计/写入步数分钟
// 步数分钟统一由配对页 handleRealtimeSteps -> flushRealtimeMinute -> stepSync.syncRealtimeMinute 写入
export function pushSample(sample) {
  return new Promise((resolve) => {
    resolve()
  })
}

// 方案 A：flushMinuteData 不再写 step_minute，保留空实现兼容 flushNow 调用
export function flushMinuteData() {
  return
}

export async function flushNow() {
  flushMinuteData()
}