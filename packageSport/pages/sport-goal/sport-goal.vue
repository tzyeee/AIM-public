<template>
  <view class="goal-page">
    <!-- 顶部导航栏 -->
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">目标设置</text>
      <view class="nav-right"></view>
    </view>

    <!-- 模式切换栏 -->
    <view class="mode-tabs">
      <view
        v-for="tab in modes"
        :key="tab"
        class="tab-item"
        :class="{ active: currentMode === tab }"
        @click="switchMode(tab)"
      >
        <text class="tab-text" :class="{ active: currentMode === tab }">{{ tab }}</text>
      </view>
    </view>

    <!-- 核心数值展示区 -->
    <view class="value-display">
      <text class="big-value">{{ displayValue }}</text>
      <view class="value-divider"></view>
      <text class="value-unit">{{ currentUnit }}</text>
    </view>

    <!-- 九宫格快捷选择区 -->
    <view class="grid-area">
      <view
        class="grid-item"
        v-for="(item, idx) in currentGridData"
        :key="idx"
        @click="selectGridItem(item)"
      >
        <text class="grid-value">{{ item.value }}</text>
        <text class="grid-label" v-if="item.label">{{ item.label }}</text>
      </view>
    </view>

    <!-- 底部确认按钮 -->
    <view class="confirm-btn" @click="confirmGoal">
      <text class="confirm-text">确认</text>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'

const modes = ['距离', '时长', '卡路里']
const currentMode = ref('时长')

// 各模式下的默认大数值
const valueMap = {
  '距离': '0.80',
  '时长': '00.15',
  '卡路里': '100'
}

const selectedValue = ref('00.15')

// 各模式对应的单位
const unitMap = {
  '距离': '公里',
  '时长': '小时：分钟',
  '卡路里': '千卡'
}

// 九宫格数据
const gridDataMap = {
  '距离': [
    { value: '0.80' }, { value: '1.00' }, { value: '3.00' }, { value: '4.00' }, { value: '5.00' }, { value: '10.00' }, { value: '21.0975', label: '半马' }, { value: '42.195', label: '全马' }, { value: '3.890', label: '最高记录' }
  ],
  '时长': [
    { value: '00:15' }, { value: '00:30' }, { value: '01:00' }, { value: '01:30' }, { value: '02:00' }, { value: '02:30' }, { value: '03:00' }, { value: '03:30' }, { value: '04:00' }
  ],
  '卡路里': [
    { value: '100', label: '饼干' }, { value: '150', label: '鸡腿' }, { value: '200', label: '奶油馅饼' }, { value: '250', label: '甜甜圈' }, { value: '300', label: '薯条' }, { value: '350', label: '爆米花' }, { value: '400', label: '牛肉汉堡' }, { value: '450', label: '豚骨拉面' }, { value: '500', label: '猪肉咖喱饭' }
  ]
}

// 根据模式切换的当前数值
const displayValue = computed(() => selectedValue.value)
const currentUnit = computed(() => unitMap[currentMode.value])
const currentGridData = computed(() => gridDataMap[currentMode.value])

// ★ 按三元组隔离目标 Key
function getGoalKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = (uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return `sport_goal_${uid}_${pid}_${mac}`
}

onMounted(() => {
  const savedGoal = uni.getStorageSync(getGoalKey())
  if (savedGoal && savedGoal.mode) {
    currentMode.value = savedGoal.mode
    selectedValue.value = savedGoal.value
  }
})

const switchMode = (tab) => {
  currentMode.value = tab
  selectedValue.value = valueMap[tab]
}

const selectGridItem = (item) => {
  selectedValue.value = item.value
}

const confirmGoal = () => {
  uni.setStorageSync(getGoalKey(), {
    mode: currentMode.value,
    value: selectedValue.value,
    unit: currentUnit.value
  })
  uni.showToast({ title: '目标已设置', icon: 'success' })
  setTimeout(() => {
    uni.navigateBack()
  }, 800)
}

const goBack = () => uni.navigateBack()
</script>

<style scoped>
.goal-page {
  position: relative;
  width: 100%;
  min-height: 100vh;
  background-color: #000000;
  display: flex;
  flex-direction: column;
  padding: 0 24rpx 40rpx;
  box-sizing: border-box;
}
.nav-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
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
  font-weight: 600;
  color: #ffffff;
  flex: 1;
  text-align: center;
}
.mode-tabs {
  display: flex;
  width: 100%;
  background: #1C1C1E;
  border-radius: 20rpx;
  padding: 6rpx;
  margin-top: 24rpx;
  box-sizing: border-box;
}
.tab-item {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16rpx 0;
  border-radius: 16rpx;
  transition: all 0.2s;
}
.tab-item.active {
  background: #3A3A3C;
}
.tab-text {
  font-size: 26rpx;
  color: rgba(255, 255, 255, 0.5);
}
.tab-text.active {
  color: #ffffff;
  font-weight: 600;
}
.value-display {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 80rpx;
}
.big-value {
  font-size: 160rpx;
  font-weight: 800;
  color: #ffffff;
  line-height: 1;
  letter-spacing: -4rpx;
}
.value-divider {
  width: 300rpx;
  height: 1px;
  background: rgba(255, 255, 255, 0.4);
  margin-top: 32rpx;
}
.value-unit {
  margin-top: 20rpx;
  font-size: 26rpx;
  color: rgba(255, 255, 255, 0.6);
}
.grid-area {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 20rpx;
  margin-top: 60rpx;
}
.grid-item {
  background: #1A1A1C;
  border-radius: 20rpx;
  padding: 32rpx 8rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
}
.grid-item:active {
  background: #2C2C2E;
}
.grid-value {
  font-size: 28rpx;
  font-weight: 600;
  color: #ffffff;
  text-align: center;
}
.grid-label {
  font-size: 20rpx;
  color: rgba(255, 255, 255, 0.5);
}
.confirm-btn {
  position: fixed;
  bottom: 60rpx;
  left: 50%;
  transform: translateX(-50%);
  width: 600rpx;
  height: 96rpx;
  background: #ffffff;
  border-radius: 48rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8rpx 24rpx rgba(255, 255, 255, 0.15);
}
.confirm-btn:active {
  transform: translateX(-50%) scale(0.97);
}
.confirm-text {
  font-size: 32rpx;
  font-weight: 600;
  color: #000000;
}
</style>