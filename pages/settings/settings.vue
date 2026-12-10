<template>
  <view class="page">
    <view class="settings-card">
      <view class="setting-row">
        <text class="label">温度单位</text>
        <view class="segment-control">
          <view class="seg-btn" :class="{ active: settings.temp === '°C' }" @click="setSetting('temp', '°C')">°C</view>
          <view class="seg-btn" :class="{ active: settings.temp === '°F' }" @click="setSetting('temp', '°F')">°F</view>
        </view>
      </view>
      <view class="setting-row">
        <text class="label">距离单位</text>
        <view class="segment-control">
          <view class="seg-btn" :class="{ active: settings.distance === '公里' }" @click="setSetting('distance', '公里')">公里</view>
          <view class="seg-btn" :class="{ active: settings.distance === '英里' }" @click="setSetting('distance', '英里')">英里</view>
        </view>
      </view>
      <view class="setting-row">
        <text class="label">身高单位</text>
        <view class="segment-control">
          <view class="seg-btn" :class="{ active: settings.height === '厘米' }" @click="setSetting('height', '厘米')">厘米</view>
          <view class="seg-btn" :class="{ active: settings.height === '英尺' }" @click="setSetting('height', '英尺')">英尺</view>
        </view>
      </view>
      <view class="setting-row">
        <text class="label">体重单位</text>
        <view class="segment-control">
          <view class="seg-btn" :class="{ active: settings.weight === '公斤' }" @click="setSetting('weight', '公斤')">公斤</view>
          <view class="seg-btn" :class="{ active: settings.weight === '磅' }" @click="setSetting('weight', '磅')">磅</view>
        </view>
      </view>
      <view class="setting-row last-row">
        <text class="label">血糖单位</text>
        <view class="segment-control">
          <view class="seg-btn" :class="{ active: settings.bloodSugar === 'mg/dL' }" @click="setSetting('bloodSugar', 'mg/dL')">mg/dL</view>
          <view class="seg-btn" :class="{ active: settings.bloodSugar === 'mmol/L' }" @click="setSetting('bloodSugar', 'mmol/L')">mmol/L</view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'

const settings = ref({
  temp: '°C',
  distance: '公里',
  height: '厘米',
  weight: '公斤',
  bloodSugar: 'mg/dL'
})

onShow(() => {
  const cachedSettings = uni.getStorageSync('unitSettings')
  if (cachedSettings) settings.value = { ...settings.value, ...cachedSettings }
})

const setSetting = (key, value) => {
  settings.value[key] = value
  uni.setStorageSync('unitSettings', settings.value)
  uni.showToast({ title: '设置已更新', icon: 'none', duration: 1000 })
}
</script>

<style scoped>
.page { background-color: #0b0f1a; min-height: 100vh; padding: 40rpx 32rpx; box-sizing: border-box; }
.settings-card { background-color: #1E1E1E; border-radius: 24rpx; padding: 10rpx 32rpx; }
.setting-row { display: flex; justify-content: space-between; align-items: center; padding: 32rpx 0; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
.last-row { border-bottom: none; }
.label { font-size: 30rpx; color: #ffffff; }
.segment-control { display: flex; background-color: #2A2A2A; border-radius: 12rpx; padding: 4rpx; width: 280rpx; }
.seg-btn { flex: 1; text-align: center; font-size: 24rpx; color: #888888; padding: 12rpx 0; border-radius: 8rpx; transition: all 0.2s; }
.seg-btn.active { background-color: #C6FF00; color: #000000; font-weight: 600; }
</style>