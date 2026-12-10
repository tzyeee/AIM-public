<template>
  <view class="temp-page">
    <!-- 背景层：深橙红夕阳 -->
    <view class="sky-bg">
      <view class="orange-gradient"></view>
      <view class="sun-glow"></view>
    </view>

    <!-- 顶部区域 -->
    <view class="top-bar">
      <view class="left-section">
        <view class="back-row" @click="goBack">
          <uni-icons type="arrowleft" size="22" color="#ffffff" />
          <text class="page-title">体温</text>
        </view>
        <text class="main-value">{{ mainValue }}</text>
      </view>

      <view class="right-section">
        <view class="period-switch">
          <text :class="{ active: period === 'day' }" @click="switchPeriod('day')">日</text>
          <text :class="{ active: period === 'week' }" @click="switchPeriod('week')">周</text>
          <text :class="{ active: period === 'month' }" @click="switchPeriod('month')">月</text>
        </view>
        <view class="date-picker-row">
          <view class="date-arrow" @click="prevDate">
            <uni-icons type="left" size="16" color="#ffffff" />
          </view>
          <picker mode="date" :value="pickerValue" @change="onDateChange" fields="day">
            <text class="date-range-text">{{ displayDateRange }}</text>
          </picker>
          <view class="date-arrow" @click="nextDate">
            <uni-icons type="right" size="16" color="#ffffff" />
          </view>
        </view>
      </view>
    </view>

    <!-- 内容区 -->
    <view class="content">
      <view class="chart-area">
        <scroll-view scroll-x class="chart-scroll" :show-scrollbar="false">
          <view class="chart-inner" :style="{ width: chartInnerWidth + 'rpx' }">
            <view class="chart-grid">
              <view class="grid-line" v-for="y in 5" :key="'y' + y" :style="{ bottom: (y * 20) + '%' }"></view>
            </view>

            <view class="chart-bars">
              <view
                class="bar-wrap"
                v-for="(item, idx) in chartData"
                :key="idx"
                :style="{
                  left: (idx * 100 / chartData.length) + '%',
                  width: (100 / chartData.length) + '%'
                }"
              >
                <view v-if="item.value != null" class="bar" :style="{ height: barHeight(item.value) + '%' }"></view>
                <view v-else class="bar-placeholder"></view>
              </view>
            </view>

            <view class="x-axis-labels">
              <text
                v-for="(item, idx) in chartData"
                :key="idx"
                :style="{ left: ((idx + 0.5) * 100 / chartData.length) + '%' }"
              >{{ item.label }}</text>
            </view>

            <view class="no-data" v-if="!hasData && !loading">
              <text class="no-data-text">暂无数据</text>
            </view>
            <view class="no-data" v-if="loading">
              <text class="no-data-text">加载中...</text>
            </view>
          </view>
        </scroll-view>
      </view>

      <view class="stat-section">
        <view class="stat-cards">
          <view class="stat-card">
            <text class="stat-label">平均</text>
            <text class="stat-value">{{ stats.avg }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">最高</text>
            <text class="stat-value">{{ stats.max }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">最低</text>
            <text class="stat-value">{{ stats.min }}</text>
          </view>
        </view>

        <view class="measure-btn" @click="goMeasureDetail">
          <text class="btn-text">测量详细数据</text>
          <uni-icons type="arrowright" size="16" color="#ffffff" />
        </view>
      </view>

      <view class="reference-text">
        <text>参考数据来源：人体正常体温参考标准 36.0℃ ~ 37.2℃</text>
        <text>本应用仅作为健康参考，不能替代专业医疗设备</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, watch, onUnmounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import {
  setUserId as setQueryUserId,
  fetchTemperatureAggregated
} from '@/utils/cloudQuery.js'

const period = ref('day')
const currentDate = ref(new Date())
const chartData = ref([])
const loading = ref(false)

const pad = (n) => String(n).padStart(2, '0')
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

const formatDate = (date, format = 'YYYY/MM/DD') => {
  const year = date.getFullYear()
  const month = pad(date.getMonth() + 1)
  const day = pad(date.getDate())
  return format === 'YYYY/MM/DD' ? `${year}/${month}/${day}` : `${year}-${month}-${day}`
}

const getWeekRange = (date) => {
  const d = new Date(date)
  const day = d.getDay() || 7
  const monday = new Date(d)
  monday.setDate(d.getDate() - day + 1)
  monday.setHours(0, 0, 0, 0)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  sunday.setHours(23, 59, 59, 999)
  return { start: monday, end: sunday }
}

const getMonthRange = (date) => {
  const year = date.getFullYear()
  const month = date.getMonth()
  return {
    start: new Date(year, month, 1, 0, 0, 0, 0),
    end: new Date(year, month + 1, 0, 23, 59, 59, 999)
  }
}

const pickerValue = computed(() => formatDate(currentDate.value, 'YYYY-MM-DD'))

const displayDateRange = computed(() => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') return formatDate(d, 'YYYY/MM/DD')
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return `${formatDate(start)} - ${formatDate(end)}`
  }
  if (period.value === 'month') {
    const { start, end } = getMonthRange(d)
    return `${formatDate(start)} - ${formatDate(end)}`
  }
  return ''
})

const range = computed(() => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime()
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime()
    return { start, end, granularity: 'hour' }
  }
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return { start: start.getTime(), end: end.getTime(), granularity: 'day' }
  }
  if (period.value === 'month') {
    const { start, end } = getMonthRange(d)
    return { start: start.getTime(), end: end.getTime(), granularity: 'day' }
  }
  return { start: 0, end: 0, granularity: 'hour' }
})

async function loadData() {
  loading.value = true
  try {
    const uid = uni.getStorageSync('userInfo')?._id
    if (!uid) { chartData.value = []; return }
    setQueryUserId(uid)

    const { start, end, granularity } = range.value
    const raw = await fetchTemperatureAggregated(start, end, granularity)
    chartData.value = buildChartData(raw)
  } catch (e) {
    console.error('体温 loadData 失败', e)
    chartData.value = []
  } finally {
    loading.value = false
  }
}

function buildChartData(raw) {
  if (!Array.isArray(raw) || !raw.length) return []
  return raw.map(item => {
    let label = ''
    if (period.value === 'day') {
      const d = new Date(item.bucketTs + 8 * 3600 * 1000)
      label = String(d.getUTCHours())
    } else if (period.value === 'week') {
      const [y, m, dd] = item.dateKey.split('-').map(Number)
      const d = new Date(y, m - 1, dd)
      label = weekdays[d.getDay()]
    } else {
      const [, , dd] = item.dateKey.split('-').map(Number)
      label = String(dd)
    }
    return {
      label,
      value: item.value,
      isMeasured: item.isMeasured,
      dateKey: item.dateKey,
      bucketTs: item.bucketTs
    }
  })
}

const hasData = computed(() => chartData.value.some(x => x.value != null))

const stats = computed(() => {
  const valid = chartData.value.filter(x => x.value != null).map(x => x.value)
  if (!valid.length) return { avg: '--', max: '--', min: '--' }
  return {
    avg: (valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(1),
    max: Math.max(...valid).toFixed(1),
    min: Math.min(...valid).toFixed(1)
  }
})

const mainValue = computed(() => {
  const valid = chartData.value.filter(x => x.value != null)
  if (!valid.length) return '-- ℃'
  return `${Number(valid[valid.length - 1].value).toFixed(1)} ℃`
})

function barHeight(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  // 34.0℃ → 5%，42.0℃ → 100%
  const ratio = (n - 34) / 8
  const pct = Math.max(0.05, Math.min(1, ratio)) * 100
  return pct
}

const chartInnerWidth = computed(() => {
  const count = chartData.value.length || 1
  let perItem = 50
  if (period.value === 'week') perItem = 100
  if (period.value === 'month') perItem = 30
  return Math.max(count * perItem, 750)
})

const switchPeriod = (p) => {
  if (period.value === p) return
  period.value = p
}

const onDateChange = (e) => {
  const v = e.detail.value
  const [y, m, d] = v.split('-').map(Number)
  currentDate.value = new Date(y, m - 1, d)
}

const prevDate = () => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') d.setDate(d.getDate() - 1)
  else if (period.value === 'week') d.setDate(d.getDate() - 7)
  else if (period.value === 'month') d.setMonth(d.getMonth() - 1)
  currentDate.value = d
}

const nextDate = () => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') d.setDate(d.getDate() + 1)
  else if (period.value === 'week') d.setDate(d.getDate() + 7)
  else if (period.value === 'month') d.setMonth(d.getMonth() + 1)
  if (d > new Date()) return
  currentDate.value = d
}

function onTempSyncDone() { loadData() }
function onBleConnected() { loadData() }

onShow(() => {
  const uid = uni.getStorageSync('userInfo')?._id
  if (uid) setQueryUserId(uid)
  loadData()
})

watch([period, currentDate], () => { loadData() })

uni.$off('temperature-sync-done', onTempSyncDone)
uni.$off('ble-connected', onBleConnected)
uni.$on('temperature-sync-done', onTempSyncDone)
uni.$on('ble-connected', onBleConnected)

onUnmounted(() => {
  uni.$off('temperature-sync-done', onTempSyncDone)
  uni.$off('ble-connected', onBleConnected)
})

const goBack = () => uni.navigateBack()
const goMeasureDetail = () => uni.navigateTo({ url: '/pages/measure-detail/measure-detail' })
</script>

<style scoped lang="scss">
.temp-page {
  position: relative;
  width: 100%;
  height: 100vh;
  background-color: #1a0a0a;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sky-bg { position: absolute; top: 0; left: 0; width: 100%; height: 45%; z-index: 0; }
.orange-gradient {
  position: absolute; top: 0; left: 0; width: 100%; height: 100%;
  background: linear-gradient(180deg, #3b1a1a 0%, #2a0e0e 60%, #1a0a0a 100%);
}
.sun-glow {
  position: absolute;
  top: 15%;
  right: 15%;
  width: 200rpx;
  height: 200rpx;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(251, 146, 60, 0.35) 0%, rgba(251, 146, 60, 0) 70%);
}

.top-bar {
  position: relative; z-index: 2;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 20rpx 24rpx 0;
  margin-top: env(safe-area-inset-top);
}
.left-section { display: flex; flex-direction: column; gap: 8rpx; }
.back-row { display: flex; align-items: center; gap: 8rpx; }
.page-title { font-size: 30rpx; font-weight: 600; color: #ffffff; }
.main-value {
  font-size: 56rpx; font-weight: 700; color: #ffffff;
  margin-left: 30rpx; margin-top: 4rpx;
}
.right-section {
  display: flex; flex-direction: column; align-items: flex-end;
  gap: 8rpx; margin-top: 10rpx;
}
.period-switch {
  display: flex; align-items: center;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 32rpx; padding: 2rpx; gap: 2rpx;
}
.period-switch text {
  font-size: 22rpx; color: rgba(255, 255, 255, 0.8);
  padding: 4rpx 14rpx; border-radius: 32rpx;
}
.period-switch text.active {
  background: #ffffff; color: #3b1a1a; font-weight: 600;
}
.date-picker-row { display: flex; align-items: center; gap: 8rpx; }
.date-arrow {
  width: 40rpx; height: 40rpx; border-radius: 20rpx;
  background: rgba(255, 255, 255, 0.15);
  display: flex; align-items: center; justify-content: center;
}
.date-range-text { font-size: 22rpx; color: #ffffff; padding: 0 8rpx; }

.content {
  position: relative; z-index: 2;
  flex: 1; padding: 0 30rpx; margin-top: 30rpx;
  display: flex; flex-direction: column;
}
.chart-area {
  background: #2a0e0e; border-radius: 24rpx;
  height: 360rpx; position: relative;
  margin-bottom: 50rpx; overflow: hidden;
  padding-bottom: 30rpx; box-sizing: border-box;
}
.chart-scroll { width: 100%; height: 100%; }
.chart-inner { height: 100%; position: relative; min-width: 100%; }
.chart-grid {
  position: absolute; top: 20rpx; left: 20rpx; right: 20rpx; bottom: 50rpx;
}
.grid-line {
  position: absolute; left: 0; right: 0;
  height: 1rpx; background: rgba(255, 255, 255, 0.1);
}
.chart-bars {
  position: absolute; top: 20rpx; left: 20rpx; right: 20rpx; bottom: 50rpx;
}
.bar-wrap {
  position: absolute; top: 0; bottom: 0;
  display: flex; align-items: flex-end; justify-content: center;
}
.bar {
  width: 60%; max-width: 24rpx; min-height: 6rpx;
  background: linear-gradient(180deg, #fb923c 0%, #f97316 100%);
  border-radius: 6rpx 6rpx 0 0;
  transition: height 0.3s ease;
}
.bar-placeholder {
  width: 60%; max-width: 24rpx; height: 2rpx;
  background: rgba(255, 255, 255, 0.1);
}
.x-axis-labels {
  position: absolute; bottom: 20rpx; left: 20rpx; right: 20rpx;
}
.x-axis-labels text {
  position: absolute; font-size: 18rpx;
  color: rgba(255, 255, 255, 0.7); font-weight: 500;
  transform: translateX(-50%); white-space: nowrap; line-height: 1.2;
}
.no-data {
  position: absolute; top: 0; left: 0; right: 0; bottom: 0;
  display: flex; align-items: center; justify-content: center;
}
.no-data-text { font-size: 28rpx; color: rgba(255, 255, 255, 0.5); }

.stat-section { margin-top: 30rpx; }
.stat-cards {
  display: flex; justify-content: space-between;
  gap: 20rpx; margin-bottom: 30rpx;
}
.stat-card {
  flex: 1; background: rgba(251, 146, 60, 0.22);
  border-radius: 20rpx; padding: 28rpx 16rpx;
  display: flex; flex-direction: column;
  align-items: center; gap: 12rpx;
  border: 1rpx solid rgba(251, 146, 60, 0.4);
}
.stat-label { font-size: 24rpx; color: #ffffff; font-weight: 600; }
.stat-value { font-size: 38rpx; font-weight: 700; color: #ffffff; }

.measure-btn {
  background: rgba(251, 146, 60, 0.15);
  border-radius: 16rpx; padding: 26rpx 30rpx;
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 30rpx; margin-top: 30rpx;
}
.btn-text { font-size: 30rpx; color: #ffffff; font-weight: 600; }

.reference-text {
  display: flex; flex-direction: column; align-items: center;
  gap: 8rpx; margin-top: auto; margin-bottom: 40rpx;
}
.reference-text text { font-size: 18rpx; color: rgba(255, 255, 255, 0.5); }
</style>