// utils/cloudCleanup.js
let _userId = 'anonymous'
export const setUserId = (id) => { _userId = id || 'anonymous' }

// ★ 24 小时节流：连蓝牙再频繁，一天最多触发一次清理
const CLEANUP_INTERVAL = 24 * 3600 * 1000
const CLEANUP_KEY = 'cleanup_last_run_at'

export async function cleanupOldData(uid) {
  const userId = uid || _userId || 'anonymous'
  if (!userId || userId === 'anonymous') return

  // ★ 24h 节流
  const lastAt = Number(uni.getStorageSync(CLEANUP_KEY)) || 0
  if (Date.now() - lastAt < CLEANUP_INTERVAL) return
  try { uni.setStorageSync(CLEANUP_KEY, Date.now()) } catch (e) {}

  // ★ 必须带 token，云函数会校验
  const token = uni.getStorageSync('authToken') || ''
  if (!token) return

  try {
    const res = await uniCloud.callFunction({
      name: 'cleanupOldData',
      data: {
        userId,
        token,
        tables: [
          'hr_minute',
          'hr_raw_0x54',
          'step_minute',
          'step_segment',
          'sport_records',
          'sport_live',
          'sport_gps_point',
          'sleep_sessions',
          'sleep_raw',
          'sleep_minute',
          'vo2max_tests',
          'temperature_history',
          'hrv_records',
          'spo2_records',
          'ppi_records',
          'ecg_raw'
        ]
      }
    })
    const r = (res && res.result) || {}
    if (r.code !== 0) {
      console.warn('🧹 cleanupOldData 云函数返回错误:', r.msg)
      return
    }
    const summary = (r.results || [])
      .filter(x => x.ok && x.removed > 0)
      .map(x => `${x.table}: 清理 ${x.removed} 条`)
      .join(' | ')
    if (summary) {
      console.log('🧹 cleanupOldData 完成:', summary)
    } else {
      console.log('🧹 cleanupOldData 完成: 无数据需要清理')
    }
  } catch (e) {
    console.error('🧹 cleanupOldData 调用失败', e)
  }
}