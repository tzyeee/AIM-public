<template>
  <view class="more-page">
    <!-- 顶部导航栏 -->
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="24" color="#ffffff" />
      </view>
      <text class="nav-title">选择运动</text>
      <view class="nav-right"></view>
    </view>

    <!-- 搜索栏 -->
    <view class="search-wrapper">
      <view class="search-bar">
        <uni-icons type="search" size="18" color="#888888" />
        <input
          class="search-input"
          v-model="keyword"
          placeholder="搜索更多"
          placeholder-style="color:#666666"
        />
      </view>
    </view>

    <!-- 运动列表容器 -->
    <scroll-view class="list-container" scroll-y :show-scrollbar="false">
      <view
        class="list-item"
        v-for="(sport, idx) in filteredSports"
        :key="idx"
        @click="selectSport(sport.name)"
      >
        <view class="icon-box">
          <uni-icons type="person-filled" size="22" color="#ffffff" />
        </view>
        <text class="item-name">{{ sport.name }}</text>
        <view class="check-icon" v-if="selectedSport === sport.name">
          <view class="check-inner"></view>
        </view>
      </view>
      <view style="height: 80rpx;"></view>
    </scroll-view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'

const keyword = ref('')
const selectedSport = ref('步行')

// ★ 按三元组隔离运动项目 Key
function getSelectedSportKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = (uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return `selected_sport_${uid}_${pid}_${mac}`
}

const sports = [
  { name: '双人划船' }, { name: '帆船' }, { name: '划船' }, { name: '平衡木' },
  { name: '艺术体操' }, { name: '跳远' }, { name: '铅球' }, { name: '链球' },
  { name: '蹦床' }, { name: '吊环' }, { name: '鞍马' }, { name: '单杠' },
  { name: '羽毛球' }, { name: '足球' }, { name: '网球' }, { name: '跳舞' },
  { name: '篮球' }, { name: '步行' }, { name: '举重' }, { name: '板球' },
  { name: '徒步' }, { name: '自由锻炼' }, { name: '乒乓球' }, { name: '跳绳' },
  { name: '仰卧起坐' }, { name: '排球' }, { name: '手球' }, { name: '棒球' },
  { name: '曲棍球' }, { name: '击剑' }, { name: '拳击' }, { name: '自由搏击' },
  { name: '摔跤' }, { name: '标枪' }, { name: '撑杆跳' }, { name: '跳高' },
  { name: '铁人三项' }, { name: '保龄球' }, { name: '滑雪' }, { name: '滑冰' },
  { name: '跑步机' }, { name: '动感单车' }
]

onMounted(() => {
  const saved = uni.getStorageSync(getSelectedSportKey())
  if (saved) selectedSport.value = saved
})

const filteredSports = computed(() => {
  if (!keyword.value) return sports
  return sports.filter(s => s.name.includes(keyword.value))
})

const goBack = () => uni.navigateBack()

const selectSport = (name) => {
  selectedSport.value = name
  uni.setStorageSync(getSelectedSportKey(), name)
  setTimeout(() => {
    uni.navigateBack()
  }, 200)
}
</script>

<style scoped>
.more-page {
  width: 100%;
  min-height: 100vh;
  background-color: #000000;
  display: flex;
  flex-direction: column;
}
.nav-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 88rpx;
  padding: 0 24rpx;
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
.search-wrapper {
  padding: 0 24rpx;
  margin-bottom: 24rpx;
}
.search-bar {
  width: 100%;
  height: 88rpx;
  background: #1C1C1E;
  border: 1px solid #333333;
  border-radius: 44rpx;
  display: flex;
  align-items: center;
  padding: 0 28rpx;
  gap: 12rpx;
  box-sizing: border-box;
}
.search-input {
  flex: 1;
  font-size: 28rpx;
  color: #ffffff;
}
.list-container {
  flex: 1;
  margin: 0 24rpx;
  background: #1C1C1E;
  border-radius: 24rpx;
  overflow: hidden;
}
.list-item {
  display: flex;
  align-items: center;
  padding: 24rpx;
  border-bottom: 1px solid #2C2C2E;
}
.list-item:last-child {
  border-bottom: none;
}
.icon-box {
  width: 72rpx;
  height: 72rpx;
  background: #2C2C2E;
  border-radius: 16rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.item-name {
  flex: 1;
  margin-left: 24rpx;
  font-size: 30rpx;
  color: #ffffff;
}
.check-icon {
  width: 40rpx;
  height: 40rpx;
  border-radius: 50%;
  border: 3rpx solid #00C853;
  display: flex;
  align-items: center;
  justify-content: center;
}
.check-inner {
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  background: #00C853;
}
</style>