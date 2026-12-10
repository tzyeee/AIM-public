<template>
  <view class="steps-page">
    <view class="sky-bg">
      <view class="blue-gradient"></view>
      <view class="pine-silhouette">
        <view class="pine-tree" v-for="i in 10" :key="i" :style="{ left: (i * 10 - 5) + '%', height: (40 + (i % 3) * 15) + 'rpx' }"></view>
      </view>
    </view>

    <view class="top-bar">
      <view class="left-section">
        <view class="back-row" @click="goBack">
          <uni-icons type="arrowleft" size="22" color="#ffffff" />
          <text class="page-title">步数</text>
        </view>
        <text class="main-value">{{ displaySteps }} <text style="font-size: 28rpx;">步</text></text>
        <view class="sub-detail">
          <text>{{ displayCalories }} kcal</text>
          <text style="margin-left: 16rpx;">{{ displayDistance }} km</text>
        </view>
      </view>

      <view class="right-section">
        <view class="period-switch">
          <text :class="{ active: period === 'day' }" @click="switchPeriod('day')">日</text>
          <text :class="{ active: period === 'week' }" @click="switchPeriod('week')">周</text>
          <text :class="{ active: period === 'month' }" @click="switchPeriod('month')">月</text>
        </view>

        <view class="date-picker-row">
          <view class="date-arrow" @click.stop="prevDate">
            <uni-icons type="left" size="16" color="#ffffff" />
          </view>
          <picker mode="date" :value="currentDateStr" @change="onDateChange" fields="day">
            <text class="date-range-text">{{ displayDateRange }}</text>
          </picker>
          <view class="date-arrow" @click.stop="nextDate">
            <uni-icons type="right" size="16" color="#ffffff" />
          </view>
        </view>
      </view>
    </view>

    <view class="content">
      <!-- ★ 白底黑框容器 -->
      <view class="chart-area" style="background: #ffffff; border: 2rpx solid #333;">
        <view class="chart-status-badge" v-if="statusBadgeText" style="background: #f5f5f5; border-color: #ccc;">
          <view class="status-spinner" v-if="loading"></view>
          <text class="status-text" style="color: #333;">{{ statusBadgeText }}</text>
        </view>

        <view class="chart-scroll">
          <aim-line-chart 
            type="line" 
            :opts="uchartsOpts" 
            :chartData="uchartsData" 
            :canvas2d="true"
            canvasId="stepChart"
            style="width: 100%; height: 100%;"
          />
        </view>

        <view class="no-data" v-if="!hasChartData && !loading">
          <text class="no-data-text" style="color: #999;">暂无数据</text>
        </view>
      </view>

      <view class="stat-section">
        <view class="stat-cards">
          <view class="stat-card">
            <text class="stat-label">{{ period === 'day' ? '分钟均值' : '日均' }}</text>
            <text class="stat-value">{{ avgSteps }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">{{ period === 'day' ? '峰值' : '最大' }}</text>
            <text class="stat-value">{{ maxSteps }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">{{ period === 'day' ? '合计' : '完成目标' }}</text>
            <text class="stat-value">{{ goalDays }}</text>
          </view>
        </view>
      </view>

      <view class="reference-text">
        <text>参考资料：</text>
        <text>1. 世界卫生组织。(2020年)《关于身体活动与久坐行为的指南》</text>
        <text>2. 久坐超过1小时可能增加健康风险。</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { createHistoryRefresh } from '@/utils/historyRefresh.js'
import AimLineChart from '@/components/aim-line-chart/aim-line-chart.vue'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { 
  setUserId as setQueryUserId, 
  fetchStepDaily, 
  fetchStepMinute, 
  invalidateStepCache 
} from '@/utils/cloudQuery.js'

const HISTORY_DAYS = 365
const MAX_LOCAL_DAYS = 400
const HOURLY_REFRESH_MS = 30 * 1000
const PRELOAD_KEY = 'step_full_preload_at'
const PRELOAD_TTL = 1 * 3600 * 1000
const FULL_SYNC_THROTTLE_MS = 30 * 1000
const FORCE_RELOAD_DAYS = 3

const period = ref('day')
const currentDate = ref(new Date())
onLoad(options => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(options?.date || '')) currentDate.value = new Date(options.date + 'T00:00:00+08:00')
})
const loading = ref(false)

const todaySteps = ref(0)
const todayCalories = ref('0.00')
const todayDistance = ref('0.00')

const dailyHistory = ref({})
const hourlyHistory = ref({})
const targetSteps = ref(10000)

let _hourlyRefreshTimer = null
let _hourlyLoadToken = 0
let _dailyPersistTimer = null
let _dateChangeTimer = null
let _lastNavAt = 0
let _mounted = false
let _lastContextKey = ''
let _loadToken = 0
let _visible = false
let _disposed = false

function getContextKey() {
  const u = uni.getStorageSync('userInfo') || {}
  return `${u._id || u.userId || 'anonymous'}_${u.activeProfileId || ''}_${(u.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()}`
}
function getDailyStorageKey() { return `step_daily_v2_${getContextKey()}` }
let _lastFullSyncAt = 0

const pad = (n) => String(n).padStart(2, '0')
const fmt = (d, f = 'YYYY/MM/DD') => {
  const y = d.getFullYear(), m = pad(d.getMonth() + 1), dd = pad(d.getDate())
  return f === 'YYYY-MM-DD' ? `${y}-${m}-${dd}` : `${y}/${m}/${dd}`
}
const parseLocalDate = (str) => {
  if (!str) return new Date()
  const [y, m, d] = String(str).split('-').map(Number)
  if (!y || !m || !d) return new Date(str)
  return new Date(y, m - 1, d, 0, 0, 0, 0)
}
const getWeekRange = (date) => {
  const d = new Date(date)
  const day = d.getDay() || 7
  const mon = new Date(d); mon.setDate(d.getDate() - day + 1); mon.setHours(0, 0, 0, 0)
  const sun = new Date(mon); sun.setDate(mon.getDate() + 6); sun.setHours(23, 59, 59, 999)
  return { start: mon, end: sun }
}
const getMonthRange = (date) => {
  const y = date.getFullYear(), m = date.getMonth()
  return { start: new Date(y, m, 1), end: new Date(y, m + 1, 0, 23, 59, 59) }
}

const currentDateStr = computed(() => fmt(currentDate.value, 'YYYY-MM-DD'))
const todayKey = ref(fmt(new Date(), 'YYYY-MM-DD'))

const displayDateRange = computed(() => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') return fmt(d)
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return `${fmt(start)} - ${fmt(end)}`
  }
  const { start, end } = getMonthRange(d)
  return `${fmt(start)} - ${fmt(end)}`
})

const chartData = computed(() => {
  if (period.value === 'day') {
    const key = currentDateStr.value
    const arr = hourlyHistory.value[key]
    return (Array.isArray(arr) && arr.length === 1440) ? arr.slice() : new Array(1440).fill(null)
  }
  if (period.value === 'week') {
    const { start } = getWeekRange(currentDate.value)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start); d.setDate(start.getDate() + i)
      const r = dailyHistory.value[fmt(d, 'YYYY-MM-DD')]
      return r && (r.hasData || r.source || Number(r.steps) > 0) ? Number(r.steps) || 0 : null
    })
  }
  const { start, end } = getMonthRange(currentDate.value)
  return Array.from({ length: end.getDate() }, (_, i) => {
    const k = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(i + 1)}`
    const r = dailyHistory.value[k]
    return r && (r.hasData || r.source || Number(r.steps) > 0) ? Number(r.steps) || 0 : null
  })
})

const validChartData = computed(() => chartData.value.filter(v => v != null && Number.isFinite(v)))
const hasChartData = computed(() => validChartData.value.length > 0)

const uchartsData = computed(() => {
  let cats = []
  if (period.value === 'day') {
    cats = Array.from({ length: 1440 }, (_, i) => `${pad(Math.floor(i / 60))}:${pad(i % 60)}`)
  } else if (period.value === 'week') {
    cats = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  } else {
    const { end } = getMonthRange(currentDate.value)
    cats = Array.from({ length: end.getDate() }, (_, i) => `${i + 1}`)
  }
  return {
    categories: cats,
    series: [{ 
      name: '步数', 
      data: chartData.value, 
      color: '#0000FF', // 深蓝色
      type: 'line',
      width: 1.5
    }]
  }
})

// ★ 图表样式配置：白底黑框刻度，尖刺细线
const uchartsOpts = computed(() => ({
  yAxis: { min: 0, title: '步数 (步)', integer: true },
  xAxis: { tickIndices: period.value === 'day' ? [0,360,720,1080,1439] : period.value === 'week' ? [0,1,2,3,4,5,6] : [...new Set([0,4,9,14,19,24,chartData.value.length-1].filter(i=>i<chartData.value.length))] }
}))

const avgSteps = computed(() => {
  const arr = validChartData.value
  return arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : '--'
})

const maxSteps = computed(() => {
  const arr = validChartData.value
  return arr.length ? Math.max(...arr) : '--'
})

const goalDays = computed(() => {
  if (period.value === 'day') {
    if (currentDateStr.value === todayKey.value) return displaySteps.value
    const r = dailyHistory.value[currentDateStr.value]
    return r && (r.hasData || r.source || Number(r.steps) > 0) ? Number(r.steps) || 0 : '--'
  }
  if (!hasChartData.value) return '--'
  const t = Number(targetSteps.value) || 10000
  return chartData.value.filter(v => v != null && v >= t).length
})

const summaryRecords = computed(() => {
  const d = currentDate.value
  if (period.value === 'day') {
    const key = currentDateStr.value
    const r = dailyHistory.value[key]
    if (key === todayKey.value && uni.getStorageSync('live_steps_date') === key) {
      return [{ steps: todaySteps.value, calories: todayCalories.value, distance: todayDistance.value }]
    }
    return r && (r.hasData || r.source || Number(r.steps) > 0) ? [r] : []
  }
  const range = period.value === 'week' ? getWeekRange(d) : getMonthRange(d)
  const rows = []
  const cursor = new Date(range.start)
  while (cursor <= range.end) {
    const r = dailyHistory.value[fmt(cursor, 'YYYY-MM-DD')]
    if (r && (r.hasData || r.source || Number(r.steps) > 0)) rows.push(r)
    cursor.setDate(cursor.getDate() + 1)
  }
  return rows
})
const displaySteps = computed(() => summaryRecords.value.length ? summaryRecords.value.reduce((n, r) => n + (Number(r.steps) || 0), 0) : '--')
const displayCalories = computed(() => summaryRecords.value.length ? summaryRecords.value.reduce((n, r) => n + (Number(r.calories) || 0), 0).toFixed(2) : '--')
const displayDistance = computed(() => summaryRecords.value.length ? summaryRecords.value.reduce((n, r) => n + (Number(r.distance) || 0), 0).toFixed(2) : '--')

const statusBadgeText = computed(() => {
  if (loading.value) return '加载中'
  return ''
})

function scheduleDailyPersist() {
  if (_dailyPersistTimer) return
  const storageKey = getDailyStorageKey()
  _dailyPersistTimer = setTimeout(() => {
    _dailyPersistTimer = null
    try { if (storageKey === getDailyStorageKey()) uni.setStorageSync(storageKey, dailyHistory.value) } catch (e) {}
  }, 2000)
}

function refreshToday() {
  todayKey.value = fmt(new Date(), 'YYYY-MM-DD')
  const key = todayKey.value
  const r = dailyHistory.value[key]
  const liveDate = uni.getStorageSync('live_steps_date')
  const hasLiveToday = liveDate === key
  const liveSteps = hasLiveToday ? Number(uni.getStorageSync('live_steps')) || 0 : 0
  const cloudSteps = r && r.steps != null ? Number(r.steps) || 0 : 0

  todaySteps.value = Math.max(cloudSteps, liveSteps)
  if (hasLiveToday && liveSteps >= cloudSteps) {
    todayCalories.value = Number(uni.getStorageSync('live_calories') || 0).toFixed(2)
    todayDistance.value = Number(uni.getStorageSync('live_distance') || 0).toFixed(2)
    return
  }
  if (r) {
    todayCalories.value = Number(r.calories || 0).toFixed(2)
    todayDistance.value = Number(r.distance || 0).toFixed(2)
    return
  }
  todayCalories.value = '0.00'
  todayDistance.value = '0.00'
}

function mergeDailyList(list) {
  if (!Array.isArray(list) || !list.length) return
  const byDay = {}
  for (const r of list) {
    if (!r || !r.dateKey) continue
    const steps = Number(r.steps) || 0
    const km = Number(r.distanceKm || 0)
    const kcal = Number(r.caloriesKcal || 0)
    const existing = dailyHistory.value[r.dateKey]
    if (r.dateKey === todayKey.value && existing && Number(existing.steps) > steps) continue
    byDay[r.dateKey] = { date: r.dateKey, steps, calories: kcal.toFixed(2), distance: km.toFixed(2), source: r.source || '', hasData: !!r.source || steps > 0 }
  }
  if (!Object.keys(byDay).length) return
  dailyHistory.value = { ...dailyHistory.value, ...byDay }
}

function trimDailyHistory() {
  const keys = Object.keys(dailyHistory.value).sort()
  if (keys.length <= MAX_LOCAL_DAYS) return
  const keep = keys.slice(keys.length - MAX_LOCAL_DAYS)
  const next = {}
  for (const k of keep) next[k] = dailyHistory.value[k]
  dailyHistory.value = next
}

async function preloadFullHistory() {
  const firmwareMac = (uni.getStorageSync('firmwareMac') || '').toUpperCase()
  if (!firmwareMac) return false
  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - 14)
  const contextKey = getContextKey()
  try {
    const list = await fetchStepDaily(fmt(start, 'YYYY-MM-DD'), fmt(end, 'YYYY-MM-DD'))
    if (_disposed || contextKey !== getContextKey()) return false
    mergeDailyList(list)
    trimDailyHistory()
    scheduleDailyPersist()
    refreshToday()
    return true
  } catch (e) {
    return false
  }
}

async function forceReloadRecentDays() {
  const contextKey = getContextKey()
  const firmwareMac = (uni.getStorageSync('firmwareMac') || '').toUpperCase()
  if (!firmwareMac) return false
  try {
    invalidateStepCache()
    const end = new Date()
    const start = new Date()
    start.setDate(end.getDate() - FORCE_RELOAD_DAYS)
    const list = await fetchStepDaily(fmt(start, 'YYYY-MM-DD'), fmt(end, 'YYYY-MM-DD'))
    if (_disposed || contextKey !== getContextKey()) return false
    mergeDailyList(list)
    trimDailyHistory()
    scheduleDailyPersist()
    refreshToday()
    return true
  } catch (e) {
    return false
  }
}

function requestFullStepSync() {
  const now = Date.now()
  if (now - _lastFullSyncAt < FULL_SYNC_THROTTLE_MS) return
  _lastFullSyncAt = now
  try { uni.$emit('request-step-history-sync') } catch (e) {}
}

async function refreshAfterStepSync() {
  if (!_visible) return
  invalidateStepCache()
  try { await preloadFullHistory() } catch (e) {}
  await forceReloadRecentDays()
  if (period.value === 'day') {
    await loadCurrent()
  } else {
    loadCurrent().catch(() => {})
  }
  refreshToday()
}
const historyRefresh = createHistoryRefresh(refreshAfterStepSync, { canRun: () => _visible })
const handleFullStepSyncDone = () => historyRefresh.request()


async function loadRange() {
  const contextKey = getContextKey()
  const d = new Date(currentDate.value)
  const { start, end } = period.value === 'week' ? getWeekRange(d) : getMonthRange(d)
  try {
    const list = await fetchStepDaily(fmt(start, 'YYYY-MM-DD'), fmt(end, 'YYYY-MM-DD'))
    if (_disposed || contextKey !== getContextKey()) return
    mergeDailyList(list)
    trimDailyHistory()
    scheduleDailyPersist()
    refreshToday()
  } catch (e) {
    console.warn('[Steps] 周/月数据读取失败', e)
  }
}

async function loadHourly(dateKey) {
  const requestToken = ++_hourlyLoadToken
  const contextKey = getContextKey()
  if (!dateKey) return
  try {
    invalidateStepCache(dateKey)
    const start = new Date(dateKey + 'T00:00:00+08:00').getTime()
    const [rows, daily] = await Promise.all([
      fetchStepMinute(start, start + 86400000 - 1, 5000),
      fetchStepDaily(dateKey, dateKey)
    ])
    if (_disposed || requestToken !== _hourlyLoadToken || contextKey !== getContextKey()) return
    mergeDailyList(daily)
    refreshToday()
    scheduleDailyPersist()
    const arr = new Array(1440).fill(null)
    for (const r of rows) { const i = Math.floor((r.ts - start) / 60000); if (i >= 0 && i < 1440) arr[i] = Number(r.steps) || 0 }
    if (Array.isArray(arr) && arr.length === 1440) {
      hourlyHistory.value = { ...hourlyHistory.value, [dateKey]: arr }
    }
  } catch (e) {}
}

function startHourlyRefresh() {
  stopHourlyRefresh()
  if (!_visible || period.value !== 'day') return
  const dateKey = currentDateStr.value
  const todayStr = fmt(new Date(), 'YYYY-MM-DD')
  if (dateKey !== todayStr) return
  _hourlyRefreshTimer = setInterval(() => {
    if (period.value !== 'day') return stopHourlyRefresh()
    if (currentDateStr.value !== todayStr) return stopHourlyRefresh()
    loadHourly(dateKey)
  }, HOURLY_REFRESH_MS)
}
function stopHourlyRefresh() {
  if (_hourlyRefreshTimer) { clearInterval(_hourlyRefreshTimer); _hourlyRefreshTimer = null }
}

const handleRealtimeData = (data) => {
  if (!data || !['daily', 'realtime-0x09'].includes(data.source)) return
  
  todayKey.value = fmt(new Date(), 'YYYY-MM-DD')
  const todayStr = todayKey.value
  const savedDate = uni.getStorageSync('live_steps_date')

  if (savedDate && savedDate !== todayStr) {
    uni.setStorageSync('live_steps', 0)
    uni.setStorageSync('live_calories', 0)
    uni.setStorageSync('live_distance', 0)
    uni.setStorageSync('live_steps_date', todayStr)
    todaySteps.value = 0
    todayCalories.value = '0.00'
    todayDistance.value = '0.00'
    const prev = dailyHistory.value[todayStr] || { date: todayStr, steps: 0, calories: '0.00', distance: '0.00' }
    prev.steps = 0; prev.calories = '0.00'; prev.distance = '0.00'
    dailyHistory.value = { ...dailyHistory.value, [todayStr]: prev }
    scheduleDailyPersist()
  }

  if (data.steps == null) {
    if (data.calories != null) todayCalories.value = String(data.calories)
    if (data.distance != null) todayDistance.value = String(data.distance)
    return
  }

  const s = Number(data.steps)
  if (Number.isNaN(s)) return

  if (s >= todaySteps.value) {
    todaySteps.value = s
    if (data.calories != null) todayCalories.value = String(data.calories)
    if (data.distance != null) todayDistance.value = String(data.distance)
    const prev = dailyHistory.value[todayStr] || { date: todayStr, steps: 0, calories: '0.00', distance: '0.00' }
    prev.hasData = true
    prev.source = prev.source || 'realtime-0x09'
    prev.steps = s
    if (data.calories != null) prev.calories = String(data.calories)
    if (data.distance != null) prev.distance = String(data.distance)
    dailyHistory.value = { ...dailyHistory.value, [todayStr]: prev }
    scheduleDailyPersist()
  }
}

const handleStepRefreshed = () => {
  if (!_visible) return
  invalidateStepCache()
  loadCurrent().catch(() => {})
}

async function loadCurrent() {
  const token = ++_loadToken
  loading.value = true
  try {
    if (period.value === 'day') {
      await loadHourly(currentDateStr.value)
    } else {
      await loadRange()
    }
  } finally {
    if (token === _loadToken) loading.value = false
  }
}

onMounted(async () => {
  uni.$off('ble-realtime', handleRealtimeData)
  uni.$off('step-data-refreshed', handleStepRefreshed)
  uni.$off('step-full-history-sync-done', handleFullStepSyncDone)
  uni.$off('step-total-sync-done', handleFullStepSyncDone)

  // Subscribe before the first async query: 51 may complete during mounting,
  // even when a later history command fails or is paused for a workout.
  uni.$on('ble-realtime', handleRealtimeData)
  uni.$on('step-data-refreshed', handleStepRefreshed)
  uni.$on('step-full-history-sync-done', handleFullStepSyncDone)
  uni.$on('step-total-sync-done', handleFullStepSyncDone)

  const localGoal = uni.getStorageSync('sport_goal')
  if (localGoal) {
    const g = Number(localGoal) || (localGoal && localGoal.goalSteps) || 0
    if (g > 0) targetSteps.value = g
  }

  const user = uni.getStorageSync('userInfo') || {}
  _lastContextKey = getContextKey()

  dailyHistory.value = uni.getStorageSync(getDailyStorageKey()) || {}
  hourlyHistory.value = {}

  const userId = user._id || 'anonymous'
  setQueryUserId(userId)

  const hasAnyData = Object.keys(dailyHistory.value).length > 0
  const lastPreloadAt = Number(uni.getStorageSync(PRELOAD_KEY)) || 0
  if (!hasAnyData || Date.now() - lastPreloadAt > PRELOAD_TTL) {
    await preloadFullHistory()
    try { uni.setStorageSync(PRELOAD_KEY, Date.now()) } catch (e) {}
  }
  if (_disposed) return
  await loadCurrent()
  if (_disposed) return
  startHourlyRefresh()

  requestFullStepSync()
  _mounted = true
})

onShow(async () => {
  const user = uni.getStorageSync('userInfo') || {}
  const contextKey = getContextKey()
  _visible = true
  if (_lastContextKey && _lastContextKey !== contextKey) {
    _loadToken++
    invalidateStepCache()
    dailyHistory.value = {}
    hourlyHistory.value = {}
    todaySteps.value = 0
    todayCalories.value = '0.00'
    todayDistance.value = '0.00'
    try { dailyHistory.value = uni.getStorageSync(getDailyStorageKey()) || {} } catch (e) {}
    try { uni.removeStorageSync(PRELOAD_KEY) } catch (e) {}
  }
  _lastContextKey = contextKey

  if (!_mounted) return

  try { uni.$emit('step-need-total-pull') } catch (e) {}

  await new Promise(r => setTimeout(r, 2000))

  if (!_mounted || !_visible) return

  requestFullStepSync()
  await forceReloadRecentDays()

  if (period.value === 'day') {
    await loadHourly(currentDateStr.value)
  } else {
    await loadRange()
  }
  refreshToday()
  startHourlyRefresh()
})

onHide(() => {
  historyRefresh.cancel()
  _visible = false
  _loadToken++
  stopHourlyRefresh()
  if (_dateChangeTimer) { clearTimeout(_dateChangeTimer); _dateChangeTimer = null }
})

onUnload(() => {
  historyRefresh.cancel()
  _mounted = false
  _disposed = true
  _visible = false
  _loadToken++
  uni.$off('ble-realtime', handleRealtimeData)
  uni.$off('step-data-refreshed', handleStepRefreshed)
  uni.$off('step-full-history-sync-done', handleFullStepSyncDone)
  uni.$off('step-total-sync-done', handleFullStepSyncDone)
  stopHourlyRefresh()
  if (_dailyPersistTimer) { clearTimeout(_dailyPersistTimer); _dailyPersistTimer = null }
  if (_dateChangeTimer) { clearTimeout(_dateChangeTimer); _dateChangeTimer = null }
})

onUnmounted(() => {
  historyRefresh.cancel()
  _mounted = false
  _disposed = true
  _visible = false
  _loadToken++
  uni.$off('ble-realtime', handleRealtimeData)
  uni.$off('step-data-refreshed', handleStepRefreshed)
  uni.$off('step-full-history-sync-done', handleFullStepSyncDone)
  uni.$off('step-total-sync-done', handleFullStepSyncDone)
  stopHourlyRefresh()
  if (_dailyPersistTimer) { clearTimeout(_dailyPersistTimer); _dailyPersistTimer = null }
  if (_dateChangeTimer) { clearTimeout(_dateChangeTimer); _dateChangeTimer = null }
})

const switchPeriod = async (p) => {
  if (period.value === p) return
  period.value = p
  await loadCurrent()
  startHourlyRefresh()
}

const scheduleLoad = () => {
  if (_dateChangeTimer) clearTimeout(_dateChangeTimer)
  _dateChangeTimer = setTimeout(() => {
    _dateChangeTimer = null
    loadCurrent()
    startHourlyRefresh()
  }, 250)
}

const onDateChange = (e) => {
  const val = e && e.detail && e.detail.value
  if (!val) return
  const d = parseLocalDate(val)
  if (isNaN(d.getTime())) return
  currentDate.value = d
  loading.value = true
  scheduleLoad()
}

const prevDate = () => {
  const now = Date.now()
  if (now - _lastNavAt < 100) return
  _lastNavAt = now
  const d = new Date(currentDate.value)
  if (period.value === 'day') d.setDate(d.getDate() - 1)
  else if (period.value === 'week') d.setDate(d.getDate() - 7)
  else if (period.value === 'month') { d.setDate(1); d.setMonth(d.getMonth() - 1) }
  currentDate.value = d
  loading.value = true
  scheduleLoad()
}

const nextDate = () => {
  const now = Date.now()
  if (now - _lastNavAt < 100) return
  _lastNavAt = now
  const d = new Date(currentDate.value)
  if (period.value === 'day') d.setDate(d.getDate() + 1)
  else if (period.value === 'week') d.setDate(d.getDate() + 7)
  else if (period.value === 'month') { d.setDate(1); d.setMonth(d.getMonth() + 1) }
  const today = new Date(); today.setHours(23, 59, 59, 999)
  if (d.getTime() > today.getTime()) return
  currentDate.value = d
  loading.value = true
  scheduleLoad()
}

const goBack = () => uni.navigateBack()
</script>

<style scoped lang="scss">
.steps-page { position: relative; width: 100%; min-height: 100vh; background-color: #0a1628; display: flex; flex-direction: column; overflow-x: hidden; }
.sky-bg { position: absolute; top: 0; left: 0; width: 100%; height: 45%; z-index: 0; }
.blue-gradient { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: linear-gradient(180deg, #1a73e8 0%, #4a90e2 50%, #7ab8f5 100%); }
.pine-silhouette { position: absolute; bottom: -20rpx; left: 0; width: 100%; height: 120rpx; display: flex; align-items: flex-end; }
.pine-tree { position: absolute; bottom: 0; width: 30rpx; background-color: #0a1628; clip-path: polygon(50% 0%, 0% 100%, 100% 100%); transform-origin: bottom center; }
.pine-tree:nth-child(2n) { height: 60rpx; width: 24rpx; }
.pine-tree:nth-child(3n) { height: 80rpx; width: 28rpx; }

.top-bar { position: relative; z-index: 2; display: flex; justify-content: space-between; align-items: flex-start; padding: 20rpx 24rpx 0; margin-top: env(safe-area-inset-top); }
.left-section { display: flex; flex-direction: column; gap: 8rpx; }
.back-row { display: flex; align-items: center; gap: 8rpx; }
.page-title { font-size: 30rpx; font-weight: 600; color: #ffffff; }
.main-value { font-size: 56rpx; font-weight: 700; color: #ffffff; margin-top: 4rpx; }
.sub-detail { display: flex; gap: 16rpx; font-size: 24rpx; color: rgba(255, 255, 255, 0.7); margin-top: 4rpx; }

.right-section { display: flex; flex-direction: column; align-items: flex-end; gap: 8rpx; margin-top: 10rpx; }
.period-switch { display: flex; align-items: center; background: rgba(255, 255, 255, 0.2); border-radius: 32rpx; padding: 2rpx; gap: 2rpx; }
.period-switch text { font-size: 22rpx; color: rgba(255, 255, 255, 0.8); padding: 4rpx 14rpx; border-radius: 32rpx; }
.period-switch text.active { background: #ffffff; color: #1a73e8; font-weight: 600; }
.date-picker-row { display: flex; align-items: center; gap: 8rpx; }
.date-arrow { width: 60rpx; height: 60rpx; border-radius: 30rpx; background: rgba(255, 255, 255, 0.15); display: flex; align-items: center; justify-content: center; }
.date-range-text { font-size: 22rpx; color: #ffffff; padding: 0 8rpx; }

.content { position: relative; z-index: 2; flex: 1; padding: 0 30rpx; margin-top: 20rpx; display: flex; flex-direction: column; }
.chart-area { background: #ffffff; border: 2rpx solid #333; border-radius: 24rpx; height: 560rpx; min-height: 280px; position: relative; margin-bottom: 30rpx; overflow: hidden; padding: 46rpx 0 30rpx; box-sizing: border-box; }
.chart-status-badge { position: absolute; top: 8rpx; left: 18rpx; z-index: 7; display: flex; align-items: center; gap: 8rpx; max-width: 320rpx; padding: 6rpx 14rpx; border-radius: 22rpx; background: rgba(8, 24, 40, 0.82); border: 1rpx solid rgba(0, 229, 255, 0.45); pointer-events: none; }
.status-spinner { width: 16rpx; height: 16rpx; border: 2rpx solid rgba(0, 229, 255, 0.25); border-top-color: #00e5ff; border-radius: 50%; animation: status-spin 0.8s linear infinite; }
@keyframes status-spin { to { transform: rotate(360deg); } }
.status-text { font-size: 18rpx; color: #00e5ff; font-weight: 600; white-space: nowrap; }
.chart-scroll { width: 100%; height: 100%; }
.no-data { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.no-data-text { font-size: 28rpx; color: rgba(255, 255, 255, 0.5); }

.stat-section { margin-top: 10rpx; }
.stat-cards { display: flex; justify-content: space-between; gap: 20rpx; margin-bottom: 30rpx; }
.stat-card { flex: 1; background: rgba(255, 255, 255, 0.15); border-radius: 20rpx; padding: 28rpx 16rpx; display: flex; flex-direction: column; align-items: center; gap: 12rpx; border: 1rpx solid rgba(255, 255, 255, 0.2); }
.stat-label { font-size: 24rpx; color: rgba(255, 255, 255, 0.8); font-weight: 600; }
.stat-value { font-size: 38rpx; font-weight: 700; color: #ffffff; }

.reference-text { display: flex; flex-direction: column; align-items: center; gap: 8rpx; margin-top: auto; margin-bottom: 40rpx; padding-top: 20rpx; }
.reference-text text { font-size: 18rpx; color: rgba(255, 255, 255, 0.5); }
</style>