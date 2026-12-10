<template>
  <view class="home-page">
    <image class="bg-img" src="/static/2.png" mode="aspectFill" />
    <view class="overlay"></view>

    <view class="nav-bar" :style="navBarStyle">
      <image class="nav-logo" src="/static/1.png" mode="aspectFit" />

      <view class="nav-actions">
        <uni-icons
          type="refresh"
          size="22"
          color="#ffffff"
          @click="refreshData"
        />

        <view class="plus-btn-wrapper">
          <uni-icons
            type="plus"
            size="24"
            color="#ffffff"
            @click="toggleMenu"
          />

          <view class="dropdown-menu" v-if="showMenu">
            <view
              class="menu-item"
              @click="goPairDevice('scale')"
            >
              <text class="menu-text">配对体脂秤管理</text>
            </view>

            <view class="menu-divider"></view>

            <view
              class="menu-item"
              @click="goPairDevice('wearable')"
            >
              <text class="menu-text">配对可穿戴设备</text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="date-bar">
      <scroll-view
        scroll-x
        class="date-scroll"
        :show-scrollbar="false"
      >
        <view class="date-list">
          <view
            v-for="(item, index) in weekDates"
            :key="index"
            class="date-item"
            :class="{ active: dateIndex === index }"
            @click="selectDate(index)"
          >
            <text class="date-label">{{ item.label }}</text>
            <text class="date-date">{{ item.date }}</text>
          </view>
        </view>
      </scroll-view>
    </view>

    <scroll-view
      class="main-scroll"
      scroll-y
      :style="{ height: mainScrollHeight + 'px' }"
      :show-scrollbar="false"
    >
      <view class="card-wrapper">
        <!-- 所有卡片都通过 requireLogin 检查使用条件 -->

        <view class="dark-card" @click="requireLogin(goHeartRate)">
          <view class="card-header">
            <text class="card-title">心率</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons
                type="heart-filled"
                size="28"
                color="#ffffff"
              />
            </view>
            <text class="hint-text">
              请全天佩戴设备，以了解自己的心率状态。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goSleep)">
          <view class="card-header">
            <text class="card-title">睡眠</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons
                type="moon-filled"
                size="28"
                color="#ffffff"
              />
            </view>
            <text class="hint-text">
              请睡前佩戴设备，以了解自己的睡眠质量。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goSteps)">
          <view class="card-header">
            <text class="card-title">步数</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="steps-icon-area">
            <view class="steps-running-animation">
              <uni-icons
                type="person-filled"
                size="28"
                color="#ffffff"
              />
            </view>
          </view>

          <text class="steps-hint-text">
            请全天佩戴设备，记录您的运动数据。
          </text>
        </view>

        <view class="dark-card" @click="requireLogin(goSpO2)">
          <view class="card-header">
            <text class="card-title">血氧饱和度</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <text class="o2-text">O₂</text>
            </view>
            <text class="hint-text">
              请全天佩戴智能设备，以了解自己的血氧状态。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goEcg)">
          <view class="card-header">
            <text class="card-title">心电</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons
                type="heart-filled"
                size="28"
                color="#ffffff"
              />
            </view>
            <text class="hint-text">
              请佩戴设备测量心电图数据。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goHrv)">
          <view class="card-header">
            <text class="card-title">心率变异性</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons type="pulse" size="28" color="#ffffff" />
            </view>
            <text class="hint-text">
              请全天佩戴设备，以了解自己的 HRV 状态。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goTemperature)">
          <view class="card-header">
            <text class="card-title">体温</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons
                type="fire-filled"
                size="28"
                color="#ffffff"
              />
            </view>
            <text class="hint-text">
              请全天佩戴设备，记录您的体温变化。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goPpi)">
          <view class="card-header">
            <text class="card-title">PPI 脉搏间期</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons type="pulse" size="28" color="#ffffff" />
            </view>
            <text class="hint-text">
              请全天佩戴设备，查看脉搏间期数据。
            </text>
          </view>
        </view>

        <view
          class="dark-card"
          @click="requireLogin(goPrescription)"
          style="border: 1rpx solid #00E5FF;"
        >
          <view class="card-header">
            <text class="card-title" style="color: #00E5FF;">
              运动处方
            </text>

            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#00E5FF" />
            </view>
          </view>

          <view class="hint-row" style="margin-top: 10rpx;">
            <view
              class="icon-circle"
              style="background: rgba(0, 229, 255, 0.2);"
            >
              <uni-icons
                type="vip-filled"
                size="28"
                color="#00E5FF"
              />
            </view>

            <text class="hint-text">
              根据您的PA数据，生成专属的运动阶段判定与处方建议。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goDailyMPA)">
          <view class="card-header">
            <text class="card-title">每日MPA</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>00:00</text>
              <text>06:00</text>
              <text>12:00</text>
              <text>18:00</text>
              <text>24:00</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons
                type="calendar-filled"
                size="28"
                color="#ffffff"
              />
            </view>
            <text class="hint-text">
              请全天佩戴设备，查看今日MPA活动数据。
            </text>
          </view>
        </view>

        <view class="dark-card" @click="requireLogin(goWeeklyMPA)">
          <view class="card-header">
            <text class="card-title">每周MPA</text>
            <view class="arrow-btn">
              <uni-icons type="right" size="20" color="#ffffff" />
            </view>
          </view>

          <view class="timeline-section">
            <view class="dash-line"></view>
            <view class="time-labels">
              <text>周一</text>
              <text>周三</text>
              <text>周五</text>
              <text>周日</text>
            </view>
          </view>

          <view class="hint-row">
            <view class="icon-circle">
              <uni-icons
                type="calendar-filled"
                size="28"
                color="#ffffff"
              />
            </view>
            <text class="hint-text">
              请持续佩戴设备，查看本周MPA活动趋势。
            </text>
          </view>
        </view>

        <view style="height: 140rpx;"></view>
      </view>
    </scroll-view>

    <view class="bottom-bar">
      <view class="tab-item" @click="switchTab(0)">
        <view class="tab-icon active-ring">
          <uni-icons
            type="home-filled"
            size="20"
            color="#00E5FF"
          />
        </view>
        <text class="tab-text active">首页</text>
      </view>

      <view
        class="tab-item"
        @click="requireLogin(() => switchTab(1))"
      >
        <view class="tab-icon">
          <uni-icons
            type="heart-filled"
            size="20"
            color="#888888"
          />
        </view>
        <text class="tab-text">健康</text>
      </view>

      <view class="tab-item" @click="requireLogin(goSport)">
        <view class="tab-icon">
          <uni-icons
            type="flag-filled"
            size="20"
            color="#888888"
          />
        </view>
        <text class="tab-text">运动</text>
      </view>

      <view class="tab-item" @click="goToUserCenter">
        <view class="tab-icon">
          <uni-icons
            type="person-filled"
            size="20"
            color="#888888"
          />
        </view>
        <text class="tab-text">我的</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getBleState, syncHistory } from '@/utils/bleManager.js'

const calendarAnchor = ref(new Date())
const refreshing = ref(false)

const weekDays = [
  '周日',
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六'
]

const weekDates = computed(() => {
  const today = calendarAnchor.value
  const dates = []

  for (let i = 6; i >= 0; i--) {
    const date = new Date(today)
    date.setDate(today.getDate() - i)

    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')

    let label = weekDays[date.getDay()]

    if (i === 0) {
      label = '今天'
    } else if (i === 1) {
      label = '昨天'
    }

    dates.push({
      label,
      date: `${month}/${day}`,
      dateKey: `${year}-${month}-${day}`
    })
  }

  return dates
})

const dateIndex = ref(6)
const currentTab = ref(0)
const mainScrollHeight = ref(0)
const showMenu = ref(false)
const navBarStyle = ref({})

let _lastContextKey = ''

onMounted(() => {
  const systemInfo = uni.getSystemInfoSync()

  let navMarginTop = uni.upx2px(80)

  if (
    typeof uni.getMenuButtonBoundingClientRect === 'function'
  ) {
    try {
      const menuButtonInfo =
        uni.getMenuButtonBoundingClientRect()

      if (menuButtonInfo && menuButtonInfo.bottom) {
        navMarginTop = menuButtonInfo.bottom + 8
      }
    } catch (e) {}
  }

  navBarStyle.value = {
    marginTop: navMarginTop + 'px'
  }

  const navBarHeight = uni.upx2px(88)
  const dateBarHeight = uni.upx2px(90)
  const bottomBarHeight = uni.upx2px(100)

  const safeAreaBottom = systemInfo.safeAreaInsets
    ? systemInfo.safeAreaInsets.bottom
    : 0

  mainScrollHeight.value = Math.max(
    100,
    systemInfo.windowHeight -
      navMarginTop -
      navBarHeight -
      dateBarHeight -
      bottomBarHeight -
      safeAreaBottom
  )

  _lastContextKey = getContextKey()
})

function getContextKey() {
  const user = uni.getStorageSync('userInfo') || {}

  return `${user._id || user.userId || ''}|${user.activeProfileId || ''}|${String(user.boundDeviceMac || '').toUpperCase()}`
}

function refreshCalendar() {
  const followsToday = dateIndex.value === 6
  const selectedKey =
    weekDates.value[dateIndex.value]?.dateKey

  calendarAnchor.value = new Date()

  const found = weekDates.value.findIndex(
    item => item.dateKey === selectedKey
  )

  dateIndex.value = followsToday || found < 0
    ? 6
    : found
}

onShow(() => {
  refreshCalendar()
  showMenu.value = false

  const key = getContextKey()

  if (_lastContextKey !== key) {
    _lastContextKey = key
    uni.$emit('user-context-changed')
  }
})

// 登录、绑定和个人资料检查。
const requireLogin = (action, needsBinding = true) => {
  const token = uni.getStorageSync('authToken')
  const user = uni.getStorageSync('userInfo')

  if (!token || !user || !(user._id || user.userId)) {
    uni.showModal({
      title: '提示',
      content: '请先登录后使用该功能',
      confirmText: '去登录',

      success: (res) => {
        if (res.confirm) {
          uni.navigateTo({
            url: '/pages/login/login'
          })
        }
      }
    })

    return
  }

  if (needsBinding && !user.boundDeviceMac) {
    uni.showModal({
      title: '提示',
      content: '您还未绑定手环设备，请先前往绑定',
      confirmText: '去绑定',

      success: (res) => {
        if (res.confirm) {
          uni.navigateTo({
            url: '/pages/pair-device/pair-device'
          })
        }
      }
    })

    return
  }

  if (needsBinding && !user.activeProfileId) {
    uni.showModal({
      title: '完善个人信息',
      content: '手环已绑定，请填写个人信息后使用该功能。',
      confirmText: '去填写',

      success: res => {
        if (res.confirm) {
          uni.navigateTo({
            url: '/pages/login/login?view=info'
          })
        }
      }
    })

    return
  }

  if (typeof action === 'function') {
    return action()
  }
}

const selectDate = (i) => {
  if (
    Number.isInteger(i) &&
    i >= 0 &&
    i < weekDates.value.length
  ) {
    dateIndex.value = i
  }
}

const switchTab = (i) => {
  currentTab.value = i

  if (i === 1) {
    uni.navigateTo({
      url: '/packageHealth/pages/health/health'
    })
  }
}

// 手动刷新只进入一次统一同步流程。
const refreshData = () => {
  if (refreshing.value) return

  return requireLogin(async () => {
    const state = getBleState()

    if (!state.ready) {
      uni.showModal({
        title: '设备未连接',
        content: '请先连接手环，再读取设备中的最新和离线历史数据。',
        confirmText: '去连接',
        cancelText: '取消',

        success: res => {
          if (res.confirm) {
            uni.navigateTo({
              url: '/pages/pair-device/pair-device'
            })
          }
        }
      })

      return
    }

    if (state.sport) {
      uni.showToast({
        title: '运动进行中，请结束运动后再同步历史',
        icon: 'none'
      })

      return
    }

    refreshing.value = true

    uni.showToast({
      title: state.syncing
        ? '正在等待本轮同步...'
        : '正在读取设备数据...',
      icon: 'none'
    })

    try {
      await syncHistory({
        force: true
      })

      uni.showToast({
        title: '本轮同步已结束，请进入详情页查看数据',
        icon: 'none'
      })
    } catch (e) {
      console.error('[首页] 刷新失败', e)

      uni.showToast({
        title: '同步未完成，请检查手环连接',
        icon: 'none'
      })
    } finally {
      refreshing.value = false
    }
  })
}

const toggleMenu = () => {
  showMenu.value = !showMenu.value
}

const goPairDevice = (type) => {
  showMenu.value = false

  requireLogin(() => {
    const title = type === 'scale'
      ? '配对体脂秤管理'
      : '配对可穿戴设备'

    uni.navigateTo({
      url: `/pages/pair-device/pair-device?type=${type}&title=${encodeURIComponent(title)}`
    })
  }, false)
}

const goHeartRate = () => uni.navigateTo({
  url:
    '/packageHealth/pages/heartrate/heartrate?date=' +
    weekDates.value[dateIndex.value].dateKey
})

const goSpO2 = () => uni.navigateTo({
  url: '/packageHealth/pages/spo2/spo2'
})

const goEcg = () => uni.navigateTo({
  url: '/packageHealth/pages/ecg/ecg'
})

const goSteps = () => uni.navigateTo({
  url:
    '/packageHealth/pages/steps/steps?date=' +
    weekDates.value[dateIndex.value].dateKey
})

const goSleep = () => uni.navigateTo({
  url:
    '/packageHealth/pages/sleep/sleep?date=' +
    weekDates.value[dateIndex.value].dateKey
})

const goHrv = () => uni.navigateTo({
  url: '/packageHealth/pages/hrv/hrv'
})

const goTemperature = () => uni.navigateTo({
  url: '/packageHealth/pages/temperature/temperature'
})

const goPpi = () => uni.navigateTo({
  url: '/packageHealth/pages/ppi/ppi'
})

const goDailyMPA = () => uni.navigateTo({
  url: '/packageSport/pages/mpa-daily/mpa-daily'
})

const goWeeklyMPA = () => uni.navigateTo({
  url: '/packageSport/pages/mpa-weekly/mpa-weekly'
})

const goSport = () => uni.navigateTo({
  url: '/packageSport/pages/sport/sport'
})

const goPrescription = () => {
  uni.navigateTo({
    url: '/packageHealth/pages/prescription/prescription',

    fail: () => uni.showToast({
      title: '请检查 pages.json 是否配置了运动处方页',
      icon: 'none'
    })
  })
}

// 点击底部“我的”Tab，跳转到 about 页面。
const goToUserCenter = () => {
  uni.navigateTo({
    url: '/pages/about/about',

    fail: () => uni.showToast({
      title: '请检查 about 页路由',
      icon: 'none'
    })
  })
}
</script>

<style scoped lang="scss">
.home-page {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background-color: #0a1a3a;
}

.bg-img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
}

.overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: linear-gradient(
    180deg,
    rgba(0, 20, 60, 0.08) 0%,
    rgba(0, 40, 80, 0.1) 100%
  );
  z-index: 1;
}

.nav-bar {
  position: relative;
  z-index: 3;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 32rpx;
  height: 88rpx;
  box-sizing: border-box;
}

.nav-logo {
  width: 180rpx;
  height: 72rpx;
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: 36rpx;
}

.plus-btn-wrapper {
  position: relative;
}

.dropdown-menu {
  position: absolute;
  top: 50rpx;
  right: 0;
  width: 340rpx;
  background: rgba(30, 30, 30, 0.95);
  backdrop-filter: blur(10px);
  border-radius: 20rpx;
  border: 1rpx solid rgba(255, 255, 255, 0.2);
  padding: 8rpx 0;
  z-index: 20;
}

.menu-item {
  padding: 24rpx 28rpx;
  display: flex;
  align-items: center;
}

.menu-item:active {
  background: rgba(255, 255, 255, 0.1);
}

.menu-text {
  font-size: 26rpx;
  color: #ffffff;
  white-space: nowrap;
}

.menu-divider {
  height: 1rpx;
  background: rgba(255, 255, 255, 0.1);
  margin: 0 20rpx;
}

.date-bar {
  position: relative;
  z-index: 2;
  margin-top: 8rpx;
  padding: 0 20rpx;
}

.date-scroll {
  white-space: nowrap;
  width: 100%;
}

.date-list {
  display: flex;
  align-items: center;
  gap: 28rpx;
  padding: 0 12rpx;
}

.date-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-bottom: 10rpx;
  border-bottom: 4rpx solid transparent;
  min-width: 100rpx;
}

.date-item.active {
  border-bottom-color: #ffffff;
}

.date-label {
  font-size: 26rpx;
  color: rgba(255, 255, 255, 0.6);
}

.date-item.active .date-label {
  color: #ffffff;
  font-weight: bold;
}

.date-date {
  font-size: 20rpx;
  color: rgba(255, 255, 255, 0.5);
  margin-top: 2rpx;
}

.date-item.active .date-date {
  color: rgba(255, 255, 255, 0.9);
}

.main-scroll {
  position: relative;
  z-index: 2;
  margin-top: 12rpx;
  padding: 0 20rpx;
  box-sizing: border-box;
}

.card-wrapper {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.dark-card {
  background: rgba(0, 0, 0, 0.35);
  border-radius: 24rpx;
  padding: 32rpx 24rpx 24rpx;
  border: 1rpx solid rgba(255, 255, 255, 0.15);
  box-sizing: border-box;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20rpx;
}

.card-title {
  font-size: 34rpx;
  font-weight: 700;
  color: #ffffff;
  letter-spacing: 2rpx;
}

.arrow-btn {
  width: 60rpx;
  height: 60rpx;
  border-radius: 30rpx;
  background: rgba(255, 255, 255, 0.15);
  display: flex;
  align-items: center;
  justify-content: center;
}

.timeline-section {
  margin-bottom: 24rpx;
}

.dash-line {
  width: 100%;
  border-bottom: 2rpx dashed rgba(255, 255, 255, 0.5);
  margin-bottom: 16rpx;
}

.time-labels {
  display: flex;
  justify-content: space-between;
  padding: 0 10rpx;
}

.time-labels text {
  font-size: 20rpx;
  color: #ffffff;
}

.hint-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
}

.icon-circle {
  width: 64rpx;
  height: 64rpx;
  border-radius: 32rpx;
  background: rgba(255, 255, 255, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.hint-text {
  font-size: 24rpx;
  color: #ffffff;
  line-height: 1.5;
}

.steps-icon-area {
  height: 66rpx;
  display: flex;
  justify-content: center;
  align-items: center;
  margin-bottom: 24rpx;
  overflow: visible;
}

.runner-icon {
  width: 50rpx;
  height: 50rpx;
}

.steps-running-animation {
  animation:
    dynamicRunning 0.8s
    cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
}

@keyframes dynamicRunning {
  0% {
    transform: translateY(0px) rotate(0deg);
  }

  25% {
    transform: translateY(-8px) rotate(-8deg);
  }

  50% {
    transform: translateY(0px) rotate(0deg);
  }

  75% {
    transform: translateY(-8px) rotate(8deg);
  }

  100% {
    transform: translateY(0px) rotate(0deg);
  }
}

.steps-hint-text {
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.8);
  text-align: center;
  display: block;
  padding-bottom: 8rpx;
}

.o2-text {
  font-size: 28rpx;
  font-weight: 700;
  color: #ffffff;
}

.bottom-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  width: 100%;
  background: rgba(0, 0, 0, 0.85);
  border-top: 1rpx solid rgba(255, 255, 255, 0.1);
  display: flex;
  justify-content: space-around;
  align-items: center;
  height: 100rpx;
  padding-bottom: env(safe-area-inset-bottom);
  box-sizing: border-box;
  z-index: 10;
}

.tab-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4rpx;
  flex: 1;
}

.tab-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
  border: 2rpx solid transparent;
  padding: 6rpx;
  box-sizing: border-box;
}

.tab-icon.active-ring {
  border-color: #00E5FF;
}

.tab-text {
  font-size: 20rpx;
  color: #888888;
}

.tab-text.active {
  color: #00E5FF;
}
</style>