<template>
  <view class="page">
    <view class="user-header" @click="goToPersonalInfo">
      <view class="avatar-wrap">
        <image v-if="avatarUrl" :src="avatarUrl" class="avatar-img" mode="aspectFill" />
        <text v-else class="avatar-text">{{ displayName.charAt(0) }}</text>
      </view>
      <view class="user-info">
        <text class="nickname">{{ displayName }}</text>
        <text class="sub-text">点击管理账号与佩戴者信息</text>
      </view>
      <view class="arrow-right">→</view>
    </view>

    <view class="menu-card">
      <view class="menu-item" @click="handleSwitchAccount">
        <text class="menu-text">切换账号</text>
        <view class="arrow-right">→</view>
      </view>

      <view class="menu-item" @click="goToSettings">
        <text class="menu-text">通用设置</text>
        <view class="arrow-right">→</view>
      </view>

      <view class="menu-item" v-if="userInfo._id || userInfo.userId" @click="handleBandBinding">
        <view class="binding-info">
          <text class="menu-text" :style="{ color: userInfo.boundDeviceMac ? '#ff4d4f' : '#C6FF00' }">{{ unbindingBand ? '处理中...' : (userInfo.boundDeviceMac ? '解绑手环' : '绑定手环') }}</text>
          <text class="sub-text">{{ userInfo.boundDeviceMac || '未绑定手环' }}</text>
        </view>
        <view class="arrow-right">→</view>
      </view>

      <view class="menu-item last-item" @click="handleLogout">
        <text class="menu-text" style="color: #ff4d4f;">退出登录</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { refreshAccountSession } from '@/utils/accountSession.js'
import { requestUnbindBand } from '@/utils/deviceBinding.js'

const userInfo = ref({})
const avatarUrl = ref('')
const unbindingBand = ref(false)
const handleBandBinding = async () => {
  if (unbindingBand.value) return
  if (!userInfo.value.boundDeviceMac) return uni.navigateTo({ url: '/pages/pair-device/pair-device?from=bind' })
  unbindingBand.value = true
  try {
    const r = await requestUnbindBand()
    userInfo.value = uni.getStorageSync('userInfo') || {}
    if (!r.cancelled) uni.showToast({ title: r.unbound ? '手环已解绑' : '当前未绑定手环', icon: 'none' })
  } catch (e) { uni.showToast({ title: e.message || '解绑未完成，请重试', icon: 'none' }) }
  finally { unbindingBand.value = false }
}

const displayName = computed(() => {
  if (!userInfo.value || !userInfo.value.userId) return '点击登录'
  return userInfo.value.nickname || userInfo.value.username || '未登录'
})

onShow(async () => {
  userInfo.value = uni.getStorageSync('userInfo') || {}
  avatarUrl.value = uni.getStorageSync('userAvatar') || ''
  try { await refreshAccountSession() } catch (e) { /* preserve cached state while offline */ }
  userInfo.value = uni.getStorageSync('userInfo') || {}
})

const goToPersonalInfo = () => {
  // 如果没登录，引导去登录
  if (!userInfo.value || !userInfo.value.userId) {
    uni.navigateTo({ url: '/pages/login/login' })
    return
  }
  // 已登录则去个人信息页
  uni.navigateTo({ url: '/pages/login/login?view=info&edit=true' })
}

const goToSettings = () => {
  if (!userInfo.value || !userInfo.value.userId) {
    uni.navigateTo({ url: '/pages/login/login' })
    return
  }
  uni.navigateTo({ url: '/pages/settings/settings' })
}

const clearAndGoLogin = async () => {
  // 1. 广播退出事件，让全局断开蓝牙并停止同步
  uni.$emit('user-logout')

  // 2. ★ 强制物理断开蓝牙连接，防止底层挂起导致串号
  try {
    const deviceId = uni.getStorageSync('deviceId');
    if (deviceId) {
      uni.closeBLEConnection({ deviceId });
    }
  } catch (e) {}

  // 3. 清理本地缓存
  const keys = [
    'userInfo', 'authToken', 'personalInfo', 'userAvatar', 'personalInfo_last_user',
    'deviceId', 'bleConnected', 'device_info_cache', 'firmwareMac',
    'live_steps', 'live_steps_date', 'live_calories', 'live_distance',
    'live_hr', 'live_hr_ts', 'live_spo2', 'live_temperature',
    'sleep_sessions', 'step_daily_history', 'sport_records', 'sport_synced_ids',
    'sport_active_session', 'sport_ui_state', 'selected_sport', 'sport_goal',
    'active_minutes_retry', 'alarms', 'hr_detail_history'
  ]
  for (const k of keys) {
    try { uni.removeStorageSync(k) } catch (e) {}
  }

  try {
    const info = uni.getStorageInfoSync()
    const allKeys = (info && info.keys) || []
    for (const k of allKeys) {
      if (k.startsWith('hrd_') || k.startsWith('sleep_sess_') || k.startsWith('sport_records_') || k.startsWith('sport_goal_') || k.startsWith('selected_sport_') || k.startsWith('sport_settings_') || k.startsWith('spo2_first_sync')) {
        try { uni.removeStorageSync(k) } catch (e) {}
      }
    }
  } catch (e) {}

  // 4. 通知用户上下文已变化，让 App.vue 和各模块重置 userId
  uni.$emit('user-context-changed')

  // 5. 重启回到首页（因为首页现在是游客模式，更符合审核要求）
  uni.reLaunch({ url: '/pages/index/index' })
}

const handleSwitchAccount = () => {
  if (!userInfo.value || !userInfo.value.userId) {
    uni.navigateTo({ url: '/pages/login/login' })
    return
  }
  uni.showModal({
    title: '切换账号',
    content: '确定要切换账号吗？当前账号未同步的数据将丢失。',
    success: (res) => { if (res.confirm) clearAndGoLogin() }
  })
}

const handleLogout = () => {
  if (!userInfo.value || !userInfo.value.userId) {
    uni.navigateTo({ url: '/pages/login/login' })
    return
  }
  uni.showModal({
    title: '提示',
    content: '确定要退出登录吗？',
    success: (res) => { if (res.confirm) clearAndGoLogin() }
  })
}
</script>

<style scoped>
.page { background-color: #0b0f1a; min-height: 100vh; padding: 40rpx 32rpx; box-sizing: border-box; }
.user-header { display: flex; align-items: center; background-color: #1E1E1E; border-radius: 24rpx; padding: 32rpx; margin-bottom: 40rpx; }
.avatar-wrap { width: 100rpx; height: 100rpx; border-radius: 50%; background-color: #333; display: flex; align-items: center; justify-content: center; margin-right: 24rpx; border: 2rpx solid rgba(198, 255, 0, 0.3); overflow: hidden; }
.avatar-img { width: 100%; height: 100%; }
.avatar-text { color: #C6FF00; font-size: 40rpx; font-weight: bold; }
.user-info { flex: 1; display: flex; flex-direction: column; }
.nickname { font-size: 36rpx; font-weight: 600; color: #ffffff; }
.sub-text { font-size: 24rpx; color: #888; margin-top: 8rpx; }
.arrow-right { color: #C6FF00; font-size: 40rpx; font-weight: bold; margin-left: 16rpx; }
.menu-card { background-color: #1E1E1E; border-radius: 24rpx; padding: 0 32rpx; }
.menu-item { display: flex; justify-content: space-between; align-items: center; padding: 32rpx 0; border-bottom: 1rpx solid rgba(255, 255, 255, 0.05); }
.last-item { border-bottom: none; }
.menu-text { font-size: 30rpx; color: #ffffff; }
.binding-info { display: flex; flex-direction: column; }
</style>