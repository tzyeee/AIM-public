// Deadlines release application queues; a timed-out cloud write can still
// commit. Uploaders retain the original identity and idempotency key on retry.
const protectedFunctions = new Set(['deviceBind','profileManage','connectionLog','getHrMinute','getStepMinute',
  'getVo2maxHistory','getRun2kmMonthlyVo2max','getSportRecords','getSportGpsPoints',
  'computeRestingHR','backfillHrMinute','sleepQuery','fillHrMinuteFrom09','hrRaw54Sync',
  'stepSync','sleepSync','sportLiveSync','sportHistorySync','saveVo2maxTest','syncLogWrite',
  'healthOwnerLabels','hrvSync','hrvQuery','spo2Sync','spo2Query','temperatureQuery',
  'ecgRawSync','healthRecords','getHistoryCursors'])
const expiredSessions = new Set()
const account = () => {
  const user = typeof uni !== 'undefined' ? uni.getStorageSync('userInfo') || {} : {}
  return { uid:user._id || user.userId || '', token:typeof uni !== 'undefined' ? uni.getStorageSync('authToken') || '' : '' }
}
export function isCloudAuthError(error) { return !!error && (error.code === 401 || error.name === 'CloudAuthError') }
function authError(message = '登录已失效，请重新登录') {
  const error = new Error(message)
  error.name = 'CloudAuthError'; error.code = 401; error.retryable = false; error.noReport = true
  return error
}
function changedError() {
  const error = new Error('CLOUD_ACCOUNT_CHANGED'); error.noReport = true; return error
}
function expireSession(start, token) {
  const current = account(), key = `${start.uid}|${token}`
  if (current.uid !== start.uid || current.token !== token || expiredSessions.has(key)) return
  expiredSessions.add(key)
  if (expiredSessions.size > 32) expiredSessions.delete(expiredSessions.values().next().value)
  if (typeof uni !== 'undefined' && typeof uni.$emit === 'function') uni.$emit('cloud-auth-expired', {userId:start.uid,token})
}
export function callCloud(name, data, { timeoutMs = 45000 } = {}) {
  let request, start, token, needsAuth
  try {
    request = { ...(data || {}) }; start = account()
    const claimed = [request.userId, request.payload?.userId, request.query?.userId].filter(Boolean)
    if (claimed.some(id => start.uid && id !== start.uid)) throw changedError()
    token = request.token || request.uniIdToken || start.token
    if (!request.token && !request.uniIdToken) request.token = token
    needsAuth = protectedFunctions.has(name) || name === 'userAuth' && !['login','register'].includes(request.action)
    if(needsAuth&&token&&token!==start.token)throw changedError()
    if (needsAuth && (!token || expiredSessions.has(`${start.uid}|${token}`))) {
      expireSession(start, token); throw authError()
    }
  } catch (error) { return Promise.reject(error) }
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true; clearTimeout(timer); fn(value)
    }
    const timer = setTimeout(() => {
      const error = new Error(`CLOUD_TIMEOUT: ${name}`)
      error.retryable = true; finish(reject, error)
    }, Math.max(1, Number(timeoutMs) || 45000))
    try {
      Promise.resolve(uniCloud.callFunction({ name, data: request })).then(value => {
        if (settled) return
        const current = account()
        if (start.uid && current.uid !== start.uid || needsAuth && token !== current.token) return finish(reject, changedError())
        if (needsAuth && Number(value?.result?.code) === 401) {
          expireSession(start, token)
          return finish(reject, authError(value.result.msg))
        }
        finish(resolve, value)
      }, error => finish(reject, error)).catch(error => finish(reject, error))
    } catch (error) { finish(reject, error) }
  })
}
export const callCloudFunction = ({ name, data, timeoutMs }) => callCloud(name, data, {timeoutMs})