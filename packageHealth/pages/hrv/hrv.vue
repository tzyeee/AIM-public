<template>
  <view class="hrv-page">
    <view class="sky-bg">
      <view class="purple-gradient"></view>
      <view class="star-field">
        <view
          class="star"
          v-for="i in 20"
          :key="i"
          :style="{
            left: (i * 5 + (i % 3) * 3) + '%',
            top: (10 + (i % 7) * 12) + '%',
            width: (2 + (i % 3)) + 'rpx',
            height: (2 + (i % 3)) + 'rpx',
            opacity: 0.3 + (i % 5) * 0.1
          }"
        ></view>
      </view>
    </view>

    <view class="top-bar">
      <view class="left-section">
        <view class="back-row" @click="goBack">
          <uni-icons type="arrowleft" size="22" color="#ffffff" />
          <text class="page-title">心率变异性</text>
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

    <view class="content">
      <view class="chart-area">
        <scroll-view
          scroll-x
          class="chart-scroll"
          :show-scrollbar="false"
          :enhanced="true"
          :bounces="false"
          scroll-with-animation
        >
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

            <view class="no-data" v-if="loading">
              <text class="no-data-text">加载中...</text>
            </view>
            <view class="no-data" v-else-if="!hasData">
              <text class="no-data-text">暂无数据</text>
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
            <text class="stat-label">最大</text>
            <text class="stat-value">{{ stats.max }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">最小</text>
            <text class="stat-value">{{ stats.min }}</text>
          </view>
        </view>

        <view class="measure-btn" @click="goMeasureDetail">
          <text class="btn-text">测量详细数据</text>
          <uni-icons type="arrowright" size="16" color="#ffffff" />
        </view>

        <view class="measure-btn" @click="goPpi">
          <text class="btn-text">PPI 脉搏间期</text>
          <uni-icons type="arrowright" size="16" color="#ffffff" />
        </view>
      </view>

      <view class="reference-text">
        <text>参考数据来源：心率变异性(HRV)医学参考标准</text>
        <text>本应用仅作为健康参考，不能替代专业医疗设备</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { onShow, onUnload } from '@dcloudio/uni-app'
import {
  setUserId as setQueryUserId,
  fetchHrvAggregated
} from '@/utils/cloudQuery.js'

const period = ref('day')
const currentDate = ref(new Date())
const chartData = ref([])
const loading = ref(false)

let _loadTimer = null
let _loadSeq = 0
let _lastLoadAt = 0
let _lastLoadKey = ''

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

function scheduleLoad(force = false) {
  const key = `${period.value}|${currentDate.value.getTime()}`
  const now = Date.now()

  if (!force && key === _lastLoadKey && now - _lastLoadAt < 5000) {
    console.log('HRV: 5秒内相同参数，跳过请求')
    return
  }
  _lastLoadKey = key
  _lastLoadAt = now

  if (_loadTimer) clearTimeout(_loadTimer)
  _loadTimer = setTimeout(() => {
    _loadTimer = null
    loadData()
  }, 100)
}

async function loadData() {
  const seq = ++_loadSeq
  loading.value = true
  try {
    const uid = uni.getStorageSync('userInfo')?._id
    if (!uid) { chartData.value = []; return }
    setQueryUserId(uid)

    const { start, end, granularity } = range.value
    const raw = await fetchHrvAggregated(start, end, granularity)

    if (seq !== _loadSeq) return
    chartData.value = buildChartData(raw)
  } catch (e) {
    if (seq === _loadSeq) {
      console.error('HRV loadData 失败', e)
      chartData.value = []
      _lastLoadKey = ''
    }
  } finally {
    if (seq === _loadSeq) loading.value = false
    if (chartData.value.length === 0) {
      _lastLoadKey = ''
    }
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
      sampleCount: item.sampleCount || 0,
      isMeasured: item.isMeasured,
      dateKey: item.dateKey,
      bucketTs: item.bucketTs
    }
  })
}

const hasData = computed(() => chartData.value.some(x => x.value != null))

const chartMax = computed(() => {
  const valid = chartData.value.filter(x => x.value != null).map(x => x.value)
  if (!valid.length) return 100
  return Math.max(...valid, 20) * 1.1
})

const stats = computed(() => {
  const valid = chartData.value.filter(x => x.value != null && x.sampleCount > 0)
  if (!valid.length) {
    const fallback = chartData.value.filter(x => x.value != null).map(x => x.value)
    if (!fallback.length) return { avg: '--', max: '--', min: '--' }
    return {
      avg: String(Math.round(fallback.reduce((a, b) => a + b, 0) / fallback.length)),
      max: String(Math.max(...fallback)),
      min: String(Math.min(...fallback))
    }
  }

  let sum = 0, cnt = 0, mx = -Infinity, mn = Infinity
  for (const x of valid) {
    sum += x.value * x.sampleCount
    cnt += x.sampleCount
    if (x.value > mx) mx = x.value
    if (x.value < mn) mn = x.value
  }
  return {
    avg: cnt > 0 ? String(Math.round(sum / cnt)) : '--',
    max: String(mx),
    min: String(mn)
  }
})

const mainValue = computed(() => {
  if (period.value === 'day') {
    const now = new Date()
    const isToday = currentDate.value.toDateString() === now.toDateString()
    if (isToday) {
      const h = now.getHours()
      const item = chartData.value[h]
      if (item && item.value != null) return `${item.value} ms`
    }
  }
  const valid = chartData.value.filter(x => x.value != null)
  if (!valid.length) return '-- ms'
  return `${valid[valid.length - 1].value} ms`
})

function barHeight(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  const pct = Math.max(0.05, Math.min(1, n / chartMax.value)) * 100
  return pct
}

const chartInnerWidth = computed(() => {
  const count = chartData.value.length || 1
  let perItem = 60
  if (period.value === 'day')   perItem = 60
  if (period.value === 'week')  perItem = 100
  if (period.value === 'month') perItem = 60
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

function onHrvSyncDone() { scheduleLoad(true) }
function onBleConnected() { scheduleLoad(true) }

onMounted(() => {
  // ★ 先清空同名监听，再注册，避免多次进出页面导致监听泄漏
  uni.$off('hrv-sync-done')
  uni.$off('ble-connected')
  uni.$on('hrv-sync-done', onHrvSyncDone)
  uni.$on('ble-connected', onBleConnected)
})

onUnload(() => {
  uni.$off('hrv-sync-done', onHrvSyncDone)
  uni.$off('ble-connected', onBleConnected)
  if (_loadTimer) { clearTimeout(_loadTimer); _loadTimer = null }
})

onUnmounted(() => {
  uni.$off('hrv-sync-done', onHrvSyncDone)
  uni.$off('ble-connected', onBleConnected)
  if (_loadTimer) { clearTimeout(_loadTimer); _loadTimer = null }
})

onShow(() => {
  const uid = uni.getStorageSync('userInfo')?._id
  if (uid) setQueryUserId(uid)
  scheduleLoad()
})

watch([period, currentDate], () => { scheduleLoad() })

const goBack = () => uni.navigateBack()
const goMeasureDetail = () => uni.navigateTo({ url: '/pages/measure-detail/measure-detail' })
const goPpi = () => uni.navigateTo({ url: '/pages/ppi-detail/ppi-detail' })
</script>

<style scoped lang="scss">
.hrv-page {
  position: relative;
  width: 100%;
  height: 100vh;
  background-color: #0a0618;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sky-bg { position: absolute; top: 0; left: 0; width: 100%; height: 45%; z-index: 0; }
.purple-gradient {
  position: absolute; top: 0; left: 0; width: 100%; height: 100%;
  background: linear-gradient(180deg, #2a1a3b 0%, #1a0e2a 60%, #0a0618 100%);
}
.star-field {
  position: absolute;
  top: 0; left: 0; width: 100%; height: 100%;
}
.star {
  position: absolute;
  border-radius: 50%;
  background: #ffffff;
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
  background: #ffffff; color: #2a1a3b; font-weight: 600;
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
  background: #1a0e2a; border-radius: 24rpx;
  height: 420rpx; position: relative;
  margin-bottom: 50rpx; overflow: hidden;
  padding-bottom: 30rpx; box-sizing: border-box;
}

.chart-scroll {
  width: 100%;
  height: 100%;
  white-space: nowrap;
}
.chart-inner {
  height: 100%;
  position: relative;
}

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
  width: 50%;
  max-width: 40rpx;
  min-height: 6rpx;
  background: linear-gradient(180deg, #a78bfa 0%, #8b5cf6 100%);
  border-radius: 6rpx 6rpx 0 0;
  transition: height 0.3s ease;
}
.bar-placeholder {
  width: 50%;
  max-width: 40rpx;
  height: 2rpx;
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
  flex: 1; background: rgba(167, 139, 250, 0.22);
  border-radius: 20rpx; padding: 28rpx 16rpx;
  display: flex; flex-direction: column;
  align-items: center; gap: 12rpx;
  border: 1rpx solid rgba(167, 139, 250, 0.4);
}
.stat-label { font-size: 24rpx; color: #ffffff; font-weight: 600; }
.stat-value { font-size: 38rpx; font-weight: 700; color: #ffffff; }

.measure-btn {
  background: rgba(167, 139, 250, 0.15);
  border-radius: 16rpx; padding: 26rpx 30rpx;
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 20rpx;
}
.btn-text { font-size: 30rpx; color: #ffffff; font-weight: 600; }

.reference-text {
  display: flex; flex-direction: column; align-items: center;
  gap: 8rpx; margin-top: auto; margin-bottom: 40rpx;
}
.reference-text text { font-size: 18rpx; color: rgba(255, 255, 255, 0.5); }
</style>