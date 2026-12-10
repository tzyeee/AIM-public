<script>
import { speak, stopVoice } from '@/utils/voice.js'
import { vibrateShort, vibrateLong } from '@/utils/bleShared.js'
import { setUserId as setCloudSyncUserId } from '@/utils/cloudSync.js'
import { setUserId as setHistoryUserId } from '@/utils/cloudHistorySync.js'
import { setUserId as setQueryUserId } from '@/utils/cloudQuery.js'
import { setUserId as setSportLiveUserId } from '@/utils/sportLive.js'
import { setUserId as setSportHistoryUserId } from '@/utils/cloudSportHistorySync.js'
import { setUserId as setErrUserId } from '@/utils/errorReport.js'
import { setSharedDeviceId } from '@/utils/bleShared.js'
import { initializeBle, resumeBoundDevice, setAppForeground } from '@/utils/bleManager.js'
import { initializeAccountSession, refreshAccountSession, backfillOwnerLabels } from '@/utils/accountSession.js'
import { refreshVo2maxHistory, invalidateVo2History } from '@/utils/vo2HistoryCache.js'
import { invalidateMetParamsCache } from '@/utils/metHelper.js'

const USER_CTX_KEY = '__user_ctx_cache__'

export default {
  onLaunch() {
    console.log('AIM-20261127-RELIABILITY-v16')
    initializeAccountSession()
    initializeBle()

    // ★ 初始化所有模块的 userId
    this.initUserContext()

    this._onVoiceSpeak = ({ text, voice, vibrate }) => {
      speak(text, { voice }).catch(err => console.warn('[Voice]', err))
      if (vibrate === 'long') vibrateLong()
      else if (vibrate === 'short') vibrateShort()
    }

    this._onVoiceStop = () => stopVoice()

    uni.$on('voice-speak', this._onVoiceSpeak)
    uni.$on('voice-stop', this._onVoiceStop)

    // ★ 监听用户上下文切换（登录、切换档案、登出）
    this._onUserContextChanged = () => {
      this.initUserContext()
      if (this._onVo2History) this._onVo2History()
      backfillOwnerLabels().catch(e => console.warn('[数据归属标签]', e.message || e.errMsg))
    }
    uni.$on('user-context-changed', this._onUserContextChanged)
    this._onVo2History = () => refreshVo2maxHistory().catch(e => console.warn('[最大摄氧量历史]', e.message || e.errMsg))
    for (const event of ['ble-connected','sport-history-sync-done']) uni.$on(event, this._onVo2History)
    this._onVo2Saved = () => {
      invalidateVo2History()
      refreshVo2maxHistory(true).catch(e => console.warn('[最大摄氧量历史]', e.message || e.errMsg))
    }
    uni.$on('vo2max-saved', this._onVo2Saved)

    // ★ 新增：全局登出终极兜底清理（防止50台并发时，切换账号残留旧状态）
    this._onUserLogout = () => {
      stopVoice()
      console.log('[App] 收到 user-logout，执行全局深度清理');
      // 强制断开底层蓝牙
      try {
        const deviceId = uni.getStorageSync('deviceId');
        if (deviceId) {
          uni.closeBLEConnection({ deviceId });
        }
        uni.removeStorageSync('deviceId');
      } catch (e) {}
      
      // 触发全局停止信号（你可以在其他页面监听此事件以停止定时器）
      uni.$emit('force-stop-all-sync');

      // 彻底重置底层模块的身份，防止下一个人拿到上一个人的数据
      setCloudSyncUserId('anonymous');
      setHistoryUserId('anonymous');
      setQueryUserId('anonymous');
      setSportLiveUserId('anonymous');
      setSportHistoryUserId('anonymous');
      setErrUserId('anonymous');
      setSharedDeviceId('');
    }
    uni.$on('user-logout', this._onUserLogout)
  },

  async onShow() {
    this._appForeground = true
    setAppForeground(true)
    try { await refreshAccountSession() } catch (e) { console.warn('[登录状态刷新]', e.message || e.errMsg) }
    if (!this._appForeground) return
    // ★ 每次回到前台都重新检测用户上下文，防止 reLaunch 后 initUserContext 没再触发
    this.initUserContext()
    resumeBoundDevice().catch(e => console.warn('[BLE reconnect]', e.message || e.errMsg))
    backfillOwnerLabels().catch(e => console.warn('[数据归属标签]', e.message || e.errMsg))
    refreshVo2maxHistory().catch(e => console.warn('[最大摄氧量历史]', e.message || e.errMsg))
  },

  onHide() {
    this._appForeground = false
    setAppForeground(false)
    stopVoice()
  },

  onUnload() {
    if (this._onVoiceSpeak) uni.$off('voice-speak', this._onVoiceSpeak)
    if (this._onVoiceStop) uni.$off('voice-stop', this._onVoiceStop)
    if (this._onUserContextChanged) uni.$off('user-context-changed', this._onUserContextChanged)
    if (this._onUserLogout) uni.$off('user-logout', this._onUserLogout)
    if (this._onVo2History) for (const event of ['ble-connected','sport-history-sync-done']) uni.$off(event, this._onVo2History)
    if (this._onVo2Saved) uni.$off('vo2max-saved', this._onVo2Saved)
    stopVoice()
  },

  methods: {
    initUserContext() {
      const user = uni.getStorageSync('userInfo') || {}
      const uid = user._id || user.userId || 'anonymous'
      const pid = user.activeProfileId || ''
      const mac = (uni.getStorageSync('firmwareMac') || '').toUpperCase()
      const newCtxKey = `${uid}_${pid}_${mac}`
      if ((uni.getStorageSync(USER_CTX_KEY) || {}).key !== newCtxKey) invalidateMetParamsCache()

      const prevCtx = uni.getStorageSync(USER_CTX_KEY) || {}
      if (prevCtx.key && prevCtx.key !== newCtxKey) {
        stopVoice()
        this.cleanupOldCache(prevCtx)
      }
      uni.setStorageSync(USER_CTX_KEY, { key: newCtxKey, uid, pid, mac })

      setCloudSyncUserId(uid)
      setHistoryUserId(uid)
      setQueryUserId(uid)
      setSportLiveUserId(uid)
      setSportHistoryUserId(uid)
      setErrUserId(uid)

      const deviceId = uni.getStorageSync('deviceId') || ''
      if (deviceId) setSharedDeviceId(deviceId)
    },

    cleanupOldCache(prevCtx) {
      if (!prevCtx || !prevCtx.uid) return
      const oldUid = prevCtx.uid
      if (oldUid === 'anonymous') return
      const prefixes = [
        `hrd_${oldUid}_`,
        `sleep_sess_${oldUid}_`,
        `sport_records_${oldUid}_`,
        `sport_goal_${oldUid}_`,
        `selected_sport_${oldUid}_`,
        `sport_settings_${oldUid}_`
      ]
      try {
        const info = uni.getStorageInfoSync()
        const keys = (info && info.keys) || []
        for (const k of keys) {
          if (prefixes.some(p => k.startsWith(p))) {
            try { uni.removeStorageSync(k) } catch (e) {}
          }
        }
      } catch (e) {}
    }
  }
}
</script>

<style>
/* 全局样式保持不动 */
</style>