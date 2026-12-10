<template>
  <view class="settings-page">
    <!-- 顶部导航栏 -->
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">运动设置</text>
      <view class="nav-right"></view>
    </view>

    <!-- 分组标题 -->
    <text class="group-title">常规设置</text>

    <!-- 设置卡片 -->
    <view class="settings-card">
      <view class="setting-item">
        <text class="setting-label">语音播报</text>
        <view class="toggle-switch" :class="{ active: voiceEnabled }" @click="toggleVoice">
          <view class="toggle-thumb"></view>
        </view>
      </view>

      <view class="divider"></view>

      <view class="setting-item">
        <text class="setting-label">屏幕常亮</text>
        <view class="toggle-switch" :class="{ active: screenEnabled }" @click="toggleScreen">
          <view class="toggle-thumb"></view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, onMounted } from 'vue'

const voiceEnabled = ref(true)
const screenEnabled = ref(true)

// ★ 按三元组隔离配置 Key
function getSettingsKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = (uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return `sport_settings_${uid}_${pid}_${mac}`
}

onMounted(() => {
  const settings = uni.getStorageSync(getSettingsKey()) || {}
  voiceEnabled.value = settings.voice !== false
  screenEnabled.value = settings.screen !== false
})

const saveSettings = () => {
  uni.setStorageSync(getSettingsKey(), {
    voice: voiceEnabled.value,
    screen: screenEnabled.value
  })
}

const goBack = () => uni.navigateBack()
const toggleVoice = () => { voiceEnabled.value = !voiceEnabled.value; saveSettings() }
const toggleScreen = () => { screenEnabled.value = !screenEnabled.value; saveSettings() }
</script>

<style scoped>
.settings-page {
  position: relative;
  width: 100%;
  min-height: 100vh;
  background-color: #000000;
  display: flex;
  flex-direction: column;
  padding: 0 24rpx;
  box-sizing: border-box;
}
.nav-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8rpx;
  height: 88rpx;
  margin-top: env(safe-area-inset-top);
}
.nav-left, .nav-right {
  width: 70rpx;
  height: 70rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.nav-title {
  font-size: 32rpx;
  font-weight: 500;
  color: #ffffff;
  flex: 1;
  text-align: center;
}
.group-title {
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.45);
  margin-bottom: 16rpx;
  margin-left: 8rpx;
}
.settings-card {
  background: #1C1C1E;
  border-radius: 24rpx;
  overflow: hidden;
}
.setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 32rpx 28rpx;
}
.setting-label {
  font-size: 30rpx;
  color: #ffffff;
}
.divider {
  height: 1px;
  background: #333333;
  margin: 0 28rpx;
}
.toggle-switch {
  width: 96rpx;
  height: 56rpx;
  background: #E0E0E0;
  border-radius: 28rpx;
  padding: 4rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  transition: all 0.3s;
}
.toggle-switch.active {
  justify-content: flex-end;
}
.toggle-thumb {
  width: 48rpx;
  height: 48rpx;
  background: #ffffff;
  border-radius: 50%;
  box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.15);
}
</style>