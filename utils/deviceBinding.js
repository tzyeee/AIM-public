import { callCloud } from './cloudCall.js'
import { refreshAccountSession } from './accountSession.js'
import { disconnectBle, getBleState } from './bleManager.js'

let unbinding = null
const current = () => {
  const user = uni.getStorageSync('userInfo') || {}
  return { user, uid: user._id || user.userId || '', token: uni.getStorageSync('authToken') || '' }
}
const sameAccount = c => {
  const now = current()
  return now.uid === c.uid && now.token === c.token
}
function assertIdle() {
  const state = getBleState(), session = uni.getStorageSync('sport_active_session')
  if (state.sport || state.sportActive || state.startingSport || session?.sessionId) {
    throw Error('请先结束并保存当前运动或最大摄氧量测试，再解绑手环')
  }
  if (state.connecting) throw Error('正在连接手环，请等待连接完成后再解绑')
}
const confirm = mac => new Promise((resolve, reject) => {
  uni.showModal({ title: '解绑手环',
    content: `确定解绑 ${mac}？账号、个人资料和已上传历史数据会保留；重新绑定同一手环后可继续查看。换手机登录同一账号无需解绑。`,
    confirmText: '解绑', confirmColor: '#ff4d4f',
    success: r => resolve(r.confirm === true), fail: reject })
})

// Both entry points use the same authenticated operation. A late reply from
// a previous login must never clear the next account's local binding.
export function requestUnbindBand() {
  if (unbinding) return unbinding
  unbinding = (async () => {
    const c = current()
    if (!c.uid || !c.token) throw Error('请先登录')
    assertIdle()
    const user = await refreshAccountSession()
    if (!sameAccount(c) || !user) throw Error('登录状态已变化，请重新打开页面')
    const mac = user.boundDeviceMac || ''
    if (!mac) return { unbound: false, alreadyUnbound: true, user }
    if (!await confirm(mac)) return { unbound: false, cancelled: true }
    if (!sameAccount(c)) throw Error('登录状态已变化，请重新打开页面')
    assertIdle()
    uni.showLoading({ title: '解绑中', mask: true })
    try {
      // Disconnect while the old owner context is intact so received data can
      // be flushed. Durable upload journals are retained for a later retry.
      await disconnectBle()
      if (!sameAccount(c)) throw Error('登录状态已变化，请重新打开页面')
      let response
      try { response = await callCloud('deviceBind', { action: 'unbind', userId: c.uid, token: c.token, firmwareMac: mac }) }
      catch (error) {
        if (!sameAccount(c)) return { unbound: false, contextChanged: true }
        throw error
      }
      const r = response.result || {}
      if (r.code !== 0) throw Error(r.msg || '解绑未完成，请重试')
      if (!sameAccount(c)) return { unbound: true, contextChanged: true }
      const latest = current().user
      // Do not erase another band selected while this request was in flight.
      if (latest.boundDeviceMac === mac) {
        uni.setStorageSync('userInfo', { ...latest, boundDeviceMac: '' })
        const profile = uni.getStorageSync('personalInfo')
        if (profile?.firmwareMac === mac) uni.setStorageSync('personalInfo', { ...profile, firmwareMac: '' })
        for (const key of ['firmwareMac', 'deviceId', 'device_info_cache', 'live_hr', 'live_hr_ts', 'live_steps', 'live_steps_date', 'live_distance', 'live_calories', `ble_device_${c.uid}_${mac}`]) uni.removeStorageSync(key)
        uni.$emit('user-context-changed')
      }
      let refreshed = current().user
      try { refreshed = await refreshAccountSession() || refreshed } catch (e) { /* retry refresh on next foreground */ }
      return { unbound: true, user: sameAccount(c) ? refreshed : null }
    } finally { uni.hideLoading() }
  })().finally(() => { unbinding = null })
  return unbinding
}