import { callCloud, isCloudAuthError } from './cloudCall.js'

let checking = null
let initialized = false
export function initializeAccountSession() {
  if(initialized)return
  initialized=true
  uni.$on('cloud-auth-expired', expireAccountSession)
}
export function expireAccountSession({userId, token} = {}) {
  const user=uni.getStorageSync('userInfo')||{}
  if((user._id||user.userId||'')!==(userId||'')||(uni.getStorageSync('authToken')||'')!==(token||''))return false
  // Flush listeners checkpoint under the old identity before it is removed.
  uni.$emit('user-logout')
  for(const key of ['authToken','userInfo','personalInfo','firmwareMac'])uni.removeStorageSync(key)
  uni.$emit('user-context-changed')
  if(userId)uni.showToast?.({title:'登录已失效，请重新登录',icon:'none',duration:2500})
  return true
}
export function applyAccountSession(data, token = '') {
  if (!data || !data.userId) throw Error('INVALID_ACCOUNT_SESSION')
  const previous = uni.getStorageSync('userInfo') || {}
  if ((previous._id || previous.userId) !== data.userId) {
    for (const key of ['personalInfo', 'userAvatar', 'deviceId', 'bleConnected', 'device_info_cache']) uni.removeStorageSync(key)
  }
  const account = { _id: data.userId, userId: data.userId, username: data.username || '', nickname: data.nickname || '',
    activeProfileId: data.activeProfileId || '', boundDeviceMac: data.boundDeviceMac || '' }
  uni.setStorageSync('userInfo', account)
  if (token || data.token) uni.setStorageSync('authToken', token || data.token)
  if (account.boundDeviceMac) uni.setStorageSync('firmwareMac', account.boundDeviceMac)
  else uni.removeStorageSync('firmwareMac')
  if (data.profile) uni.setStorageSync('personalInfo', data.profile)
  uni.setStorageSync('personalInfo_last_user', data.userId)
  uni.$emit('user-context-changed')
  return account
}

// Network errors preserve the existing login. Only an explicit authentication
// rejection expires this phone's session; another phone can remain logged in.
export function refreshAccountSession() {
  if (checking) return checking
  const token = uni.getStorageSync('authToken')
  if (!token) return Promise.resolve(null)
  checking = (async () => {
    const response = await callCloud('userAuth', { action: 'verify', token }, { timeoutMs: 10000 })
    if (token !== uni.getStorageSync('authToken')) return null
    const result = response.result || {}
    if (result.code === 401) {
      const user=uni.getStorageSync('userInfo')||{}
      expireAccountSession({userId:user._id||user.userId||'',token})
      return null
    }
    if (result.code !== 0) throw Error(result.msg || 'ACCOUNT_REFRESH_FAILED')
    return applyAccountSession(result.data, token)
  })().catch(error => {
    if (token !== uni.getStorageSync('authToken')) return null
    if(isCloudAuthError(error))return null
    throw error
  }).finally(() => { checking = null })
  return checking
}

const labelRequests = new Map()
export function backfillOwnerLabels() {
  const user = uni.getStorageSync('userInfo') || {}, token = uni.getStorageSync('authToken') || ''
  const uid = user._id || user.userId, pid = user.activeProfileId, mac = user.boundDeviceMac
  if (!uid || !pid || !mac || !token) return Promise.resolve()
  const key = `owner_labels_v1_${uid}_${pid}_${mac}`
  if (labelRequests.has(key)) return labelRequests.get(key)
  const profile = uni.getStorageSync('personalInfo') || {}
  const signature = JSON.stringify([user.username, user.nickname, profile.name])
  const old = uni.getStorageSync(key) || {}
  const cursor = old.signature === signature ? old : { tableIndex: 0, afterId: '' }
  if (cursor.done) return Promise.resolve()
  const task = (async () => {
    for (let page = 0; page < 120; page++) {
      const current = uni.getStorageSync('userInfo') || {}
      if ((current._id || current.userId) !== uid || current.activeProfileId !== pid || current.boundDeviceMac !== mac || uni.getStorageSync('authToken') !== token) return
      const response = await callCloud('healthOwnerLabels', { userId: uid, profileId: pid, firmwareMac: mac, token,
        tableIndex: cursor.tableIndex, afterId: cursor.afterId })
      const r = response.result || {}
      if (r.code !== 0) throw Error(r.msg || 'LABEL_BACKFILL_FAILED')
      Object.assign(cursor, { tableIndex: r.tableIndex, afterId: r.afterId, done: r.done === true, signature })
      uni.setStorageSync(key, cursor)
      if (cursor.done) return
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  })().finally(() => { if (labelRequests.get(key) === task) labelRequests.delete(key) })
  labelRequests.set(key, task)
  return task
}