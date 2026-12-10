<template>
  <view class="heart-rate-page">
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
          <text class="page-title">心率</text>
        </view>
        <text class="main-value">{{ currentHR }} bpm</text>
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
      <!-- ★ 图表区域改为白底黑框 -->
      <view class="chart-area" style="background: #ffffff; border: 2rpx solid #333;">
        <view class="chart-status-badge" v-if="statusBadgeText">
          <view class="status-spinner" v-if="loading || fullSyncing"></view>
          <text class="status-text">{{ statusBadgeText }}</text>
        </view>

        <view class="chart-scroll">
          <aim-line-chart 
            type="line" 
            :opts="uchartsOpts" 
            :chartData="uchartsData" 
            :canvas2d="true"
            canvasId="hrDayChart"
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
            <text class="stat-label">平均</text>
            <text class="stat-value">{{ avgHR }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">最大</text>
            <text class="stat-value">{{ maxHR }}</text>
          </view>
          <view class="stat-card">
            <text class="stat-label">最小</text>
            <text class="stat-value">{{ minHR }}</text>
          </view>
        </view>

        <view class="measure-btn" @click="goMeasureDetail">
          <text class="btn-text">测量详细数据</text>
          <uni-icons type="arrowright" size="16" color="#ffffff" />
        </view>
      </view>

      <view class="reference-text">
        <text>参考数据来源：世界卫生组织(WHO)心率标准</text>
        <text>本应用仅作为健康参考，不能替代专业医疗设备</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { createHistoryRefresh } from '@/utils/historyRefresh.js'
import AimLineChart from '@/components/aim-line-chart/aim-line-chart.vue'
import { getBleState } from '@/utils/bleManager.js'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { setUserId as setQueryUserId, fetchHrDetailHistory } from '@/utils/cloudQuery.js'

const period = ref('day')
const currentDate = ref(new Date())
onLoad(options => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(options?.date || '')) currentDate.value = new Date(options.date + 'T00:00:00+08:00')
})
const currentHR = ref('--')
const detailHistory = ref([])
const loading = ref(false)
const fullSyncing = ref(false)

let _lastLoadKey = ''
let _lastSyncRefreshAt = 0
let _fetchToken = 0
let _hrPollTimer = null
let _kickSentAt = 0
let _lastFullSyncAt = 0

const HR_DEVICE_SYNC_THROTTLE = 10 * 60 * 1000
let _lastHrDeviceSyncAt = 0

let _hrSyncDoneHandler = null
let _initialLoadTimer = null
let _visible = false

const handleBleState = s => { fullSyncing.value = !!s.syncing }

const LIVE_HR_TTL = 5 * 1000
const LIVE_HR_KICK_THRESHOLD = 8 * 1000
const KICK_COOLDOWN = 5 * 1000
const HR_KEEP_DAYS = 365
const HR_FULL_SYNC_DAYS = 14

const pad = (n) => String(n).padStart(2, '0')

const fmt = (d, f = 'YYYY/MM/DD') => {
  const y = d.getFullYear()
  const m = pad(d.getMonth() + 1)
  const dd = pad(d.getDate())
  return f === 'YYYY-MM-DD' ? `${y}-${m}-${dd}` : `${y}/${m}/${dd}`
}

const getWeekRange = (date) => {
  const d = new Date(date.getTime())
  const day = d.getDay() || 7
  const mon = new Date(d)
  mon.setDate(d.getDate() - day + 1)
  mon.setHours(0, 0, 0, 0)
  const sun = new Date(mon)
  sun.setDate(mon.getDate() + 6)
  sun.setHours(23, 59, 59, 999)
  return { start: mon, end: sun }
}

const getMonthRange = (date) => {
  const y = date.getFullYear()
  const m = date.getMonth()
  return {
    start: new Date(y, m, 1, 0, 0, 0),
    end: new Date(y, m + 1, 0, 23, 59, 59)
  }
}

const getCurrentRange = () => {
  if (period.value === 'day') {
    const start = new Date(currentDate.value)
    start.setHours(0, 0, 0, 0)
    const end = new Date(currentDate.value)
    end.setHours(23, 59, 59, 999)
    return { start: start.getTime(), end: end.getTime() }
  }
  if (period.value === 'week') {
    const { start, end } = getWeekRange(currentDate.value)
    return { start: start.getTime(), end: end.getTime() }
  }
  const { start, end } = getMonthRange(currentDate.value)
  return { start: start.getTime(), end: end.getTime() }
}

const currentDateStr = computed(() => fmt(currentDate.value, 'YYYY-MM-DD'))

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
  const all = detailHistory.value
  if (period.value === 'day') {
    const dayKey = currentDateStr.value
    const map = new Map()
    for (const rec of all) {
      if (!rec.time || !rec.time.startsWith(dayKey)) continue
      const hh = +rec.time.slice(11, 13)
      const mm = +rec.time.slice(14, 16)
      if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue
      map.set(hh * 60 + mm, {
        avg: Number(rec.hr) || 0, 
        max: Number(rec.hrMax) || 0, 
        min: Number(rec.hrMin) || 0,
        count: Number(rec.count) || 1, 
        empty: false
      })
    }
    return Array.from({ length: 1440 }, (_, i) => {
      const v = map.get(i)
      return v || { avg: 0, max: 0, min: 0, count: 0, empty: true }
    })
  }

  if (period.value === 'week') {
    const { start } = getWeekRange(currentDate.value)
    const buckets = Array.from({ length: 7 }, () => ({ sum: 0, count: 0, max: 0, min: Infinity }))
    for (let i = 0; i < 7; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      const key = fmt(d, 'YYYY-MM-DD')
      for (const rec of all) {
        if (!rec || !rec.time || !rec.time.startsWith(key)) continue
        const hr = Number(rec.hr) || 0
        if (hr <= 0 || hr > 250) continue
        const c = Number(rec.count) || 1
        buckets[i].sum += hr * c
        buckets[i].count += c
        if (rec.hrMax > buckets[i].max) buckets[i].max = rec.hrMax
        if (rec.hrMin > 0 && rec.hrMin < buckets[i].min) buckets[i].min = rec.hrMin
      }
    }
    return buckets.map(b => b.count > 0 ? {
      avg: Math.round(b.sum / b.count), max: b.max, min: b.min !== Infinity ? b.min : Math.round(b.sum / b.count), count: b.count, empty: false
    } : { avg: 0, max: 0, min: 0, count: 0, empty: true })
  }

  const { start, end } = getMonthRange(currentDate.value)
  const days = end.getDate()
  const buckets = Array.from({ length: days }, () => ({ sum: 0, count: 0, max: 0, min: Infinity }))
  for (let i = 1; i <= days; i++) {
    const key = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(i)}`
    for (const rec of all) {
      if (!rec || !rec.time || !rec.time.startsWith(key)) continue
      const hr = Number(rec.hr) || 0
      if (hr <= 0 || hr > 250) continue
      const c = Number(rec.count) || 1
      buckets[i - 1].sum += hr * c
      buckets[i - 1].count += c
      if (rec.hrMax > buckets[i - 1].max) buckets[i - 1].max = rec.hrMax
      if (rec.hrMin > 0 && rec.hrMin < buckets[i - 1].min) buckets[i - 1].min = rec.hrMin
    }
  }
  return buckets.map(b => b.count > 0 ? {
    avg: Math.round(b.sum / b.count), max: b.max, min: b.min !== Infinity ? b.min : Math.round(b.sum / b.count), count: b.count, empty: false
  } : { avg: 0, max: 0, min: 0, count: 0, empty: true })
})

const hasChartData = computed(() => chartData.value.some((v) => v && v.avg > 0))

const uchartsData = computed(() => {
  const cats = chartData.value.map((_, i) => {
    if (period.value === 'day') {
      const hh = Math.floor(i / 60), mm = i % 60
      return `${pad(hh)}:${pad(mm)}`
    }
    if (period.value === 'week') return ['周一','周二','周三','周四','周五','周六','周日'][i] || ''
    return `${i + 1}`
  })
  
  const series = [{
    name: '心率',
    data: chartData.value.map(v => v.empty ? null : v.avg),
    color: '#0000FF', // 类似原图的深蓝色
    type: 'line',
    width: 1.5
  }]

  return { categories: cats, series }
})

const uchartsOpts = computed(() => ({
  yAxis: { min: 40, title: '心率 (bpm)', integer: true },
  xAxis: { tickIndices: period.value === 'day' ? [0,360,720,1080,1439] : period.value === 'week' ? [0,1,2,3,4,5,6] : [...new Set([0,4,9,14,19,24,chartData.value.length-1].filter(i=>i<chartData.value.length))] }
}))

const rangeRecords = computed(() => {
  const { start, end } = getCurrentRange()
  return detailHistory.value.filter((r) => {
    const ts = r.ts || 0
    return ts >= start && ts <= end
  })
})

const avgHR = computed(() => {
  let sum = 0, count = 0
  for (const r of rangeRecords.value) {
    const hr = Number(r.hr) || 0
    if (hr <= 0 || hr > 250) continue
    const c = Number(r.count) || 1
    sum += hr * c
    count += c
  }
  return count > 0 ? Math.round(sum / count) : '--'
})

const maxHR = computed(() => {
  let max = 0
  for (const r of rangeRecords.value) {
    const v = Number(r.hrMax) || Number(r.hr) || 0
    if (v > 0 && v <= 250 && v > max) max = v
  }
  return max > 0 ? max : '--'
})

const minHR = computed(() => {
  let min = Infinity
  for (const r of rangeRecords.value) {
    const v = Number(r.hrMin) || Number(r.hr) || 0
    if (v > 0 && v <= 250 && v < min) min = v
  }
  return min !== Infinity ? min : '--'
})

const statusBadgeText = computed(() => {
  if (loading.value) return '加载中'
  if (fullSyncing.value) return '同步中'
  return ''
})

const getContext = () => {
  let user = {}
  try { user = uni.getStorageSync('userInfo') || {} } catch (e) {}
  const userId = user._id || user.userId || 'anonymous'
  const profileId = user.activeProfileId || 'none'
  const mac = (user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return { userId, profileId, mac }
}

const loadData = async (force = false, silent = false) => {
  const range = getCurrentRange()
  const ctx = getContext()
  const key = `${ctx.userId}|${ctx.profileId}|${ctx.mac}|${period.value}|${currentDateStr.value}|${range.start}`
  if (!force && key === _lastLoadKey) return
  _lastLoadKey = key

  const myToken = ++_fetchToken
  if (!silent) {
    loading.value = true
  }

  try {
    const pullStart = range.start
    const pullEnd = range.end
    
    const list = await fetchHrDetailHistory(pullStart, pullEnd, 1000, ctx.userId, ctx.mac, ctx.profileId)
    
    // 查询只读取云端；设备同步由进入页面和蓝牙管理器调度，避免循环触发。
    
    if (myToken === _fetchToken && Array.isArray(list)) {
      detailHistory.value = list
    }
  } catch (e) {
    console.error('[HR] 查询云端失败:', e)
  } finally {
    if (myToken === _fetchToken) {
      loading.value = false
    }
  }
}

const onLiveHr = data => {
  if (!_visible || !data) return
  const h=Number(data.hr)
  if(h>0&&h<=250) currentHR.value=h
}
const refreshCurrentHr = () => {
  const saved = uni.getStorageSync('live_hr')
  const ts = Number(uni.getStorageSync('live_hr_ts')) || 0
  const age = ts ? Date.now() - ts : Infinity
  if (saved !== '' && saved != null && age < LIVE_HR_TTL) {
    const n = Number(saved)
    if (!Number.isNaN(n) && n > 0 && n <= 250) {
      currentHR.value = n
      return true 
    }
  }
  return false
}

const kickRealtime = async () => {
  const now = Date.now()
  if (now - _kickSentAt < KICK_COOLDOWN) return
  _kickSentAt = now
  try { uni.$emit('ble-need-kick') } catch (e) {}
}

const kickHrDeviceSync = () => {
  const now = Date.now()
  if (now - _lastHrDeviceSyncAt < HR_DEVICE_SYNC_THROTTLE) return
  _lastHrDeviceSyncAt = now
  try { uni.$emit('request-hr-history-sync') } catch (e) {}
}

const startHrPoll = () => {
  if (_hrPollTimer) return
  _hrPollTimer = setInterval(() => {
    const saved = uni.getStorageSync('live_hr')
    const ts = Number(uni.getStorageSync('live_hr_ts')) || 0
    const age = ts ? Date.now() - ts : Infinity
    const fresh = age < LIVE_HR_TTL
    if (fresh) {
      const n = Number(saved)
      if (!Number.isNaN(n) && n > 0 && n <= 250) {
        if (n !== currentHR.value) currentHR.value = n
      } else {
        if (currentHR.value !== '--') currentHR.value = '--'
      }
    } else {
      if (currentHR.value !== '--') currentHR.value = '--'
      if (age > LIVE_HR_KICK_THRESHOLD && Date.now() - _kickSentAt > KICK_COOLDOWN) {
        kickRealtime().catch(() => {})
      }
    }
  }, 250)
}

const stopHrPoll = () => { if (_hrPollTimer) { clearInterval(_hrPollTimer); _hrPollTimer = null } }

const historyRefresh = createHistoryRefresh(() => loadData(true, true), { canRun: () => _visible })

onMounted(() => {
  startHrPoll()

  _hrSyncDoneHandler = (info) => {
    const reason = info?.reason || ''
    if (!['full-history-done','full-history-timeout','page-uploaded','live-flush','history-minutes-aggregated'].includes(reason)) return

    if (!_visible) return
    historyRefresh.request({ immediate: reason === 'full-history-done' })
  }
  uni.$on('hr-sync-done', _hrSyncDoneHandler)
  uni.$on('ble-state', handleBleState)
  uni.$on('ble-realtime', onLiveHr)
})

onShow(async () => {
  _visible = true
  fullSyncing.value = !!getBleState().syncing
  loading.value = false
  _lastLoadKey = ''
  refreshCurrentHr()
  kickRealtime().catch(() => {})
  kickHrDeviceSync()
  startHrPoll()
  if (_initialLoadTimer) clearTimeout(_initialLoadTimer)
  _initialLoadTimer = setTimeout(() => {
    _initialLoadTimer = null
    if (_visible) loadData(true, detailHistory.value.length > 0).catch(() => {})
  }, 200)
})

onHide(() => {
  historyRefresh.cancel()
  _visible = false
  _fetchToken++
  stopHrPoll()
  if (_initialLoadTimer) { clearTimeout(_initialLoadTimer); _initialLoadTimer = null }
})

onUnload(() => {
  historyRefresh.cancel()
  stopHrPoll()
  _visible = false
  _fetchToken++
  uni.$off('ble-state', handleBleState)
  uni.$off('ble-realtime', onLiveHr)
  if (_initialLoadTimer) { clearTimeout(_initialLoadTimer); _initialLoadTimer = null }
  if (_hrSyncDoneHandler) { uni.$off('hr-sync-done', _hrSyncDoneHandler); _hrSyncDoneHandler = null }
})

onUnmounted(() => {
  historyRefresh.cancel()
  stopHrPoll()
  _visible = false
  _fetchToken++
  uni.$off('ble-state', handleBleState)
  uni.$off('ble-realtime', onLiveHr)
  if (_initialLoadTimer) { clearTimeout(_initialLoadTimer); _initialLoadTimer = null }
  if (_hrSyncDoneHandler) { uni.$off('hr-sync-done', _hrSyncDoneHandler); _hrSyncDoneHandler = null }
})

const switchPeriod = (p) => {
  if (period.value === p) return
  period.value = p
  currentDate.value = new Date()
  loadData(true, false).catch(() => {})
}

const onDateChange = (e) => {
  const val = e && e.detail && e.detail.value
  if (!val) return
  const [y, m, d] = String(val).split('-').map(Number)
  currentDate.value = new Date(y, m - 1, d, 0, 0, 0)
  loading.value = true
  loadData(true, false).catch(() => {})
}

const prevDate = () => {
  const d = new Date(currentDate.value.getTime())
  if (period.value === 'day') d.setDate(d.getDate() - 1)
  else if (period.value === 'week') d.setDate(d.getDate() - 7)
  else if (period.value === 'month') { d.setDate(1); d.setMonth(d.getMonth() - 1) }
  currentDate.value = d
  loading.value = true
  loadData(true, false).catch(() => {})
}

const nextDate = () => {
  const d = new Date(currentDate.value.getTime())
  if (period.value === 'day') d.setDate(d.getDate() + 1)
  else if (period.value === 'week') d.setDate(d.getDate() + 7)
  else if (period.value === 'month') { d.setDate(1); d.setMonth(d.getMonth() + 1) }
  const today = new Date()
  today.setHours(23, 59, 59, 999)
  if (d.getTime() > today.getTime()) return
  currentDate.value = d
  loading.value = true
  loadData(true, false).catch(() => {})
}

const goBack = () => uni.navigateBack()

const goMeasureDetail = () => {
  uni.navigateTo({
    url: '/packageHealth/pages/measure-detail/measure-detail',
    fail: () => { uni.showToast({ title: '未找到测量页面', icon: 'none' }) }
  })
}
</script>

<style scoped lang="scss">
.heart-rate-page {
  position: relative;
  width: 100%;
  min-height: 100vh;
  background-color: #0a1628;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}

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

.right-section { display: flex; flex-direction: column; align-items: flex-end; gap: 8rpx; margin-top: 10rpx; }
.period-switch { display: flex; align-items: center; background: rgba(255, 255, 255, 0.2); border-radius: 32rpx; padding: 2rpx; gap: 2rpx; }
.period-switch text { font-size: 22rpx; color: rgba(255, 255, 255, 0.8); padding: 4rpx 14rpx; border-radius: 32rpx; }
.period-switch text.active { background: #ffffff; color: #1a73e8; font-weight: 600; }
.date-picker-row { display: flex; align-items: center; gap: 8rpx; }
.date-arrow { width: 60rpx; height: 60rpx; border-radius: 30rpx; background: rgba(255, 255, 255, 0.15); display: flex; align-items: center; justify-content: center; }
.date-range-text { font-size: 22rpx; color: #ffffff; padding: 0 8rpx; }

.content { position: relative; z-index: 2; flex: 1; padding: 0 30rpx; margin-top: 20rpx; display: flex; flex-direction: column; }
.chart-area { background: #ffffff; border: 2rpx solid #333; border-radius: 24rpx; height: 560rpx; min-height: 280px; position: relative; margin-bottom: 50rpx; overflow: hidden; padding: 46rpx 0 30rpx; box-sizing: border-box; }

.chart-status-badge { position: absolute; top: 8rpx; left: 18rpx; z-index: 7; display: flex; align-items: center; gap: 8rpx; max-width: 320rpx; padding: 6rpx 14rpx; border-radius: 22rpx; background: rgba(8, 24, 40, 0.82); border: 1rpx solid rgba(0, 229, 255, 0.45); pointer-events: none; }
.status-spinner { width: 16rpx; height: 16rpx; border: 2rpx solid rgba(0, 229, 255, 0.25); border-top-color: #00e5ff; border-radius: 50%; animation: status-spin 0.8s linear infinite; }
@keyframes status-spin { to { transform: rotate(360deg); } }
.status-text { font-size: 18rpx; color: #00e5ff; font-weight: 600; white-space: nowrap; }

.chart-scroll { width: 100%; height: 100%; }

.no-data { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.no-data-text { font-size: 28rpx; color: rgba(255, 255, 255, 0.5); }

.stat-section { margin-top: 30rpx; }
.stat-cards { display: flex; justify-content: space-between; gap: 20rpx; margin-bottom: 30rpx; }
.stat-card { flex: 1; background: rgba(255, 255, 255, 0.45); border-radius: 20rpx; padding: 28rpx 16rpx; display: flex; flex-direction: column; align-items: center; gap: 12rpx; border: 1rpx solid rgba(255, 255, 255, 0.6); }
.stat-label { font-size: 24rpx; color: #ffffff; font-weight: 600; }
.stat-value { font-size: 38rpx; font-weight: 700; color: #ffffff; }

.measure-btn { background: rgba(255, 255, 255, 0.2); border-radius: 16rpx; padding: 26rpx 30rpx; display: flex; justify-content: space-between; align-items: center; margin-bottom: 30rpx; margin-top: 30rpx; }
.btn-text { font-size: 30rpx; color: #ffffff; font-weight: 600; }

.reference-text { display: flex; flex-direction: column; align-items: center; gap: 8rpx; margin-top: auto; margin-bottom: 40rpx; }
.reference-text text { font-size: 18rpx; color: rgba(255, 255, 255, 0.5); }
</style>