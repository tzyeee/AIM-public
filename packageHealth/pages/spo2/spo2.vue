<template>
  <view class="spo2-page">
    <view class="sky-bg">
      <view class="green-gradient"></view>
      <view class="pine-silhouette">
        <view
          class="pine-tree"
          v-for="i in 10"
          :key="i"
          :style="{ left: (i * 10 - 5) + '%', height: (40 + Math.random() * 30) + 'rpx' }"
        ></view>
      </view>
    </view>

    <view class="top-bar">
      <view class="left-section">
        <view class="back-row" @click="goBack">
          <uni-icons type="arrowleft" size="22" color="#ffffff" />
          <text class="page-title">血氧饱和度</text>
        </view>
        <view class="value-row">
          <text class="main-value">{{ mainValue }}</text>
          <view v-if="spo2Alert" class="alert-tag" :class="'alert-' + spo2Alert.level">
            <text class="alert-text">{{ spo2Alert.text }}</text>
          </view>
        </view>
        <text class="main-hint" v-if="realtimeValid">
          实时 {{ realtimeSpo2.recvTimeText }} 测量
        </text>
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
                @click="onBarTap(item)"
              >
                <text
                  v-if="item.value != null"
                  class="bar-value-text"
                  :class="{ 'text-low': item.value < 90, 'text-mid': item.value >= 90 && item.value < 95 }"
                  :style="{ bottom: 'calc(' + barHeight(item.value) + '% + 6rpx)' }"
                >{{ item.value }}</text>
                <view
                  v-if="item.value != null"
                  class="bar"
                  :class="{ 'bar-low': item.value < 90, 'bar-mid': item.value >= 90 && item.value < 95 }"
                  :style="{ height: barHeight(item.value) + '%' }"
                ></view>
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
            <view class="no-data" v-if="loading && !hasData">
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
      </view>

      <view class="reference-text">
        <text>参考数据来源：世界卫生组织(WHO)血氧标准</text>
        <text>本应用仅作为健康参考，不能替代专业医疗设备</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { fetchSpo2Aggregated, fetchSpo2Latest } from '@/utils/cloudQuery.js'
import { ref, computed, watch, onUnmounted } from 'vue'
import { onShow, onUnload } from '@dcloudio/uni-app'

const period = ref('day')
const currentDate = ref(new Date())
const chartData = ref([])
const loading = ref(false)
const realtimeSpo2 = ref(null)

const REALTIME_VALID_MS = 60 * 60 * 1000
const TZ_OFFSET_MS = 8 * 3600 * 1000

let _reqId = 0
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

const realtimeValid = computed(() => {
  if (!realtimeSpo2.value || !realtimeSpo2.value.recvTs) return false
  return (Date.now() - realtimeSpo2.value.recvTs) < REALTIME_VALID_MS
})

async function loadData() {
  const myId = ++_reqId
  loading.value = true
  try {
    const account = uni.getStorageSync('userInfo') || {}
    const uid = account._id || account.userId
    const firmwareMac = String(account.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()
    const profileId = account.activeProfileId || ''
    if (!uid || !firmwareMac || !profileId) {
      chartData.value = []
      realtimeSpo2.value = null
      return
    }
    const { start, end, granularity } = range.value

    const [raw, latest] = await Promise.all([
      fetchSpo2Aggregated(start, end, granularity),
      fetchSpo2Latest()
    ])

    if (myId !== _reqId) return

    chartData.value = buildChartData(raw)

    if (latest && latest.spo2) {
      const d = new Date(latest.recvTs + TZ_OFFSET_MS)
      realtimeSpo2.value = {
        spo2: latest.spo2,
        recvTs: latest.recvTs,
        source: latest.source,
        recvTimeText: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
      }
    } else {
      realtimeSpo2.value = null
    }
  } catch (e) {
    if (myId !== _reqId) return
    console.error('🫁 loadData 失败', e)
    chartData.value = []
    realtimeSpo2.value = null
    uni.showToast({ title: '数据加载失败', icon: 'none' })
  } finally {
    if (myId === _reqId) loading.value = false
  }
}

function buildChartData(raw) {
  if (!Array.isArray(raw) || !raw.length) return []
  return raw.map(item => {
    let label = ''
    if (period.value === 'day') {
      // ★ 云函数已保证 bucketTs = 本地 hh 点真实时间戳
      //   加回 tz 就是 UTC hh 点，直接读 getUTCHours 就是 0-23
      const d = new Date(item.bucketTs + TZ_OFFSET_MS)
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
      label, value: item.value,
      isMeasured: item.isMeasured,
      dateKey: item.dateKey,
      bucketTs: item.bucketTs,
      source: item.source
    }
  })
}

const hasData = computed(() => chartData.value.some(x => x.value != null))

const stats = computed(() => {
  const valid = chartData.value.filter(x => x.value != null).map(x => x.value)
  if (!valid.length) return { avg: '--', max: '--', min: '--' }
  return {
    avg: String(Math.round(valid.reduce((a, b) => a + b, 0) / valid.length)),
    max: String(Math.max(...valid)),
    min: String(Math.min(...valid))
  }
})

const mainValue = computed(() => {
  if (realtimeValid.value && realtimeSpo2.value) {
    return `${realtimeSpo2.value.spo2} %`
  }
  const valid = chartData.value.filter(x => x.value != null)
  if (!valid.length) return '-- %'
  return `${valid[valid.length - 1].value} %`
})

const spo2Alert = computed(() => {
  let v = null
  if (realtimeValid.value && realtimeSpo2.value) {
    v = realtimeSpo2.value.spo2
  } else {
    const valid = chartData.value.filter(x => x.value != null)
    if (valid.length) v = valid[valid.length - 1].value
  }
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  if (n < 88) return { level: 'danger', text: '过低' }
  if (n < 90) return { level: 'warn', text: '偏低' }
  return null
})

function barHeight(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  const minV = 80, maxV = 100
  let ratio = (n - minV) / (maxV - minV)
  ratio = Math.max(0.05, Math.min(1, ratio))
  return ratio * 100
}

function onBarTap(item) {
  if (item.value == null) return
  const srcMap = { '0x66': '自动', '0x67': '设备手动', '0x28': '手动', '0x09': '实时' }
  const srcText = srcMap[item.source] || '历史'
  let prefix = ''
  if (period.value === 'day') prefix = `${item.label}时`
  else if (period.value === 'week') prefix = item.label
  else prefix = `${item.label}日`
  uni.showToast({ title: `${prefix} ${item.value}% (${srcText})`, icon: 'none' })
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

function onSpo2SyncDone() { loadData() }
function onBleConnected() { loadData() }

uni.$off('spo2-sync-done')
uni.$off('ble-connected')
uni.$on('spo2-sync-done', onSpo2SyncDone)
uni.$on('ble-connected', onBleConnected)

onShow(() => { loadData() })

watch([period, currentDate], () => { loadData() })

onUnload(() => {
  uni.$off('spo2-sync-done', onSpo2SyncDone)
  uni.$off('ble-connected', onBleConnected)
})

onUnmounted(() => {
  uni.$off('spo2-sync-done', onSpo2SyncDone)
  uni.$off('ble-connected', onBleConnected)
})

const goBack = () => uni.navigateBack()
const goMeasureDetail = () => uni.navigateTo({ url: '/pages/measure-detail/measure-detail?type=spo2' })
</script>

<style scoped lang="scss">
.spo2-page {
  position: relative;
  width: 100%;
  height: 100vh;
  background-color: #0a1a20;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sky-bg { position: absolute; top: 0; left: 0; width: 100%; height: 45%; z-index: 0; }
.green-gradient {
  position: absolute; top: 0; left: 0; width: 100%; height: 100%;
  background: linear-gradient(180deg, #1a3b32 0%, #0e2a24 60%, #0a1a20 100%);
}
.pine-silhouette {
  position: absolute;
  bottom: -20rpx;
  left: 0;
  width: 100%;
  height: 120rpx;
  display: flex;
  align-items: flex-end;
}
.pine-tree {
  position: absolute;
  bottom: 0;
  width: 30rpx;
  background-color: #0a1a20;
  clip-path: polygon(50% 0%, 0% 100%, 100% 100%);
  transform-origin: bottom center;
}
.pine-tree:nth-child(2n) { height: 60rpx; width: 24rpx; }
.pine-tree:nth-child(3n) { height: 80rpx; width: 28rpx; }

.top-bar {
  position: relative; z-index: 2;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 20rpx 24rpx 0;
  margin-top: env(safe-area-inset-top);
}
.left-section { display: flex; flex-direction: column; gap: 6rpx; }
.back-row { display: flex; align-items: center; gap: 8rpx; }
.page-title { font-size: 30rpx; font-weight: 600; color: #ffffff; }
.value-row {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  margin-left: 30rpx;
}
.main-value {
  font-size: 56rpx; font-weight: 700; color: #ffffff;
  margin-top: 4rpx;
}
.alert-tag {
  padding: 4rpx 12rpx;
  border-radius: 8rpx;
  font-size: 20rpx;
}
.alert-warn {
  background: rgba(251, 191, 36, 0.2);
  border: 1rpx solid #fbbf24;
}
.alert-danger {
  background: rgba(248, 113, 113, 0.2);
  border: 1rpx solid #f87171;
}
.alert-text { color: #ffffff; font-weight: 600; }

.main-hint {
  font-size: 20rpx;
  color: rgba(255, 255, 255, 0.6);
  margin-left: 30rpx;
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
  background: #ffffff; color: #1a3b32; font-weight: 600;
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
  background: #152530; border-radius: 24rpx;
  height: 360rpx; position: relative;
  margin-bottom: 50rpx; overflow: hidden;
  padding-bottom: 30rpx; box-sizing: border-box;
}
.chart-scroll { width: 100%; height: 100%; }
.chart-inner { height: 100%; position: relative; min-width: 100%; }
.chart-grid {
  position: absolute; top: 44rpx; left: 20rpx; right: 20rpx; bottom: 50rpx;
}
.grid-line {
  position: absolute; left: 0; right: 0;
  height: 1rpx; background: rgba(255, 255, 255, 0.1);
}
.chart-bars {
  position: absolute; top: 44rpx; left: 20rpx; right: 20rpx; bottom: 50rpx;
}
.bar-wrap {
  position: absolute; top: 0; bottom: 0;
  display: flex; align-items: flex-end; justify-content: center;
}
.bar-value-text {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font-size: 18rpx;
  font-weight: 600;
  color: #4ade80;
  white-space: nowrap;
  pointer-events: none;
}
.bar-value-text.text-mid { color: #fbbf24; }
.bar-value-text.text-low { color: #f87171; }

.bar {
  width: 60%; max-width: 24rpx; min-height: 6rpx;
  background: linear-gradient(180deg, #4ade80 0%, #22c55e 100%);
  border-radius: 6rpx 6rpx 0 0;
  transition: height 0.3s ease;
}
.bar-mid {
  background: linear-gradient(180deg, #fbbf24 0%, #f59e0b 100%);
}
.bar-low {
  background: linear-gradient(180deg, #f87171 0%, #dc2626 100%);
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
  flex: 1; background: rgba(255, 255, 255, 0.22);
  border-radius: 20rpx; padding: 28rpx 16rpx;
  display: flex; flex-direction: column;
  align-items: center; gap: 12rpx;
  border: 1rpx solid rgba(255, 255, 255, 0.3);
}
.stat-label { font-size: 24rpx; color: #ffffff; font-weight: 600; }
.stat-value { font-size: 38rpx; font-weight: 700; color: #ffffff; }

.measure-btn {
  background: rgba(255, 255, 255, 0.15);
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