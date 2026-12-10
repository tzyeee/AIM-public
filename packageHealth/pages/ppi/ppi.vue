<template>
  <view class="ppi-page">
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

    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">PPI 脉搏间期</text>
      <view class="nav-right"></view>
    </view>

    <view class="intro-card">
      <text class="intro-title">什么是 PPI？</text>
      <text class="intro-text">
        PPI（Pulse-Pulse Interval）指相邻两次心跳的时间间隔，单位毫秒。
        它是 HRV（心率变异性）分析的原始数据，正常静息状态下约 600–1200 ms。
      </text>
    </view>

    <view class="control-bar">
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

    <view class="summary-card" v-if="records.length > 0">
      <view class="summary-row">
        <view class="summary-item">
          <text class="summary-value">{{ stats.totalGroups }}</text>
          <text class="summary-label">测量组数</text>
        </view>
        <view class="summary-item">
          <text class="summary-value">{{ stats.avgPpi }}</text>
          <text class="summary-label">平均 PPI(ms)</text>
        </view>
        <view class="summary-item">
          <text class="summary-value">{{ stats.avgHr }}</text>
          <text class="summary-label">推算心率(bpm)</text>
        </view>
      </view>
    </view>

    <scroll-view class="list-scroll" scroll-y :show-scrollbar="false">
      <view v-if="loading" class="empty">
        <text class="empty-text">加载中...</text>
      </view>

      <view v-else-if="records.length === 0" class="empty">
        <view class="empty-illustration">
          <uni-icons type="pulldown" size="80" color="rgba(167,139,250,0.3)" />
        </view>
        <text class="empty-text">暂无 PPI 数据</text>
        <text class="empty-hint">连接设备后会自动同步 PPI 历史</text>
      </view>

      <view v-else>
        <view
          v-for="(r, idx) in pagedRecords"
          :key="idx"
          class="record-card"
        >
          <view class="record-head">
            <view class="head-left">
              <text class="record-time">{{ formatDate(r.ts) }}</text>
              <text class="record-group">数据 #{{ r.dataNo }} (序号 {{ r.idSeq }})</text>
            </view>
            <text class="record-count">{{ r.sampleCount }}/56 点</text>
          </view>

          <view class="record-chart">
            <view
              v-for="(v, i) in r.samples"
              :key="i"
              class="bar"
              :class="{
                'bar-low': v > 0 && v < 600,
                'bar-high': v > 1200,
                'bar-empty': v === 0
              }"
              :style="{ height: barHeight(v) + '%' }"
            ></view>
          </view>

          <view class="record-stats">
            <view class="stat-item">
              <text class="stat-label">平均</text>
              <text class="stat-value">{{ r.avgPpi || r._avg }} ms</text>
            </view>
            <view class="stat-item">
              <text class="stat-label">最大</text>
              <text class="stat-value">{{ r.maxPpi || r._max }} ms</text>
            </view>
            <view class="stat-item">
              <text class="stat-label">最小</text>
              <text class="stat-value">{{ r.minPpi || r._min }} ms</text>
            </view>
          </view>
        </view>

        <view class="pager" v-if="records.length > pageSize">
          <view
            class="pager-btn"
            :class="{ disabled: pageIndex === 0 }"
            @click="pageIndex > 0 && (pageIndex--)"
          >
            <text class="pager-text">上一页</text>
          </view>
          <text class="pager-info">{{ pageIndex + 1 }} / {{ totalPages }}</text>
          <view
            class="pager-btn"
            :class="{ disabled: pageIndex >= totalPages - 1 }"
            @click="pageIndex < totalPages - 1 && (pageIndex++)"
          >
            <text class="pager-text">下一页</text>
          </view>
        </view>

        <view class="footer-note">
          <text>参考数据来源：欧洲心脏病学会 (ESC) / 北美起搏与电生理学会 (NASPE) HRV 标准</text>
          <text>本应用仅作为健康参考，不能替代专业医疗设备</text>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'

import { fetchOwnedHealthRows } from '@/utils/cloudQuery.js'

const period = ref('day')
const currentDate = ref(new Date())
const records = ref([])
const loading = ref(false)

const pageIndex = ref(0)
const pageSize = 20

let _reqId = 0

const pad = (n) => String(n).padStart(2, '0')

const formatDate = (ts) => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

const fmtYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const getWeekRange = (date) => {
  const d = new Date(date)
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
  const y = date.getFullYear(), m = date.getMonth()
  return {
    start: new Date(y, m, 1, 0, 0, 0, 0),
    end: new Date(y, m + 1, 0, 23, 59, 59, 999)
  }
}

const pickerValue = computed(() => fmtYmd(currentDate.value))

const displayDateRange = computed(() => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') return fmtYmd(d).replace(/-/g, '/')
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return `${fmtYmd(start).replace(/-/g, '/')} - ${fmtYmd(end).replace(/-/g, '/')}`
  }
  const { start, end } = getMonthRange(d)
  return `${fmtYmd(start).replace(/-/g, '/')} - ${fmtYmd(end).replace(/-/g, '/')}`
})

const currentRange = computed(() => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)
    return { startTs: start.getTime(), endTs: end.getTime() }
  }
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return { startTs: start.getTime(), endTs: end.getTime() }
  }
  const { start, end } = getMonthRange(d)
  return { startTs: start.getTime(), endTs: end.getTime() }
})

async function loadData() {
  const myId = ++_reqId
  loading.value = true
  records.value = []
  pageIndex.value = 0

  try {
    const uid = uni.getStorageSync('userInfo')?._id
    if (!uid) {
      loading.value = false
      return
    }

    const { startTs, endTs } = currentRange.value

    const all = await fetchOwnedHealthRows('ppi', startTs, endTs, { descending: true })

    if (myId !== _reqId) return

    // 前端补算 avg/max/min（若数据库已存则直接用）
    const processed = all.map(r => {
      const samples = Array.isArray(r.samples) ? r.samples : []
      const valid = samples.filter(v => v > 0)
      const sum = valid.reduce((a, b) => a + b, 0)
      return {
        ...r,
        samples,   // 完整 56 个，含尾部 0
        sampleCount: valid.length,
        _avg: valid.length ? Math.round(sum / valid.length) : 0,
        _max: valid.length ? Math.max(...valid) : 0,
        _min: valid.length ? Math.min(...valid) : 0
      }
    })

    records.value = processed
  } catch (e) {
    console.error('PPI loadData 失败', e)
    uni.showToast({ title: '数据加载失败', icon: 'none' })
  } finally {
    if (myId === _reqId) loading.value = false
  }
}

const stats = computed(() => {
  const list = records.value
  if (!list.length) {
    return { totalGroups: 0, avgPpi: '--', avgHr: '--' }
  }

  let sumPpi = 0, cntPpi = 0
  for (const r of list) {
    const samples = Array.isArray(r.samples) ? r.samples : []
    for (const v of samples) {
      if (v > 0) { sumPpi += v; cntPpi++ }
    }
  }
  const avgPpi = cntPpi > 0 ? Math.round(sumPpi / cntPpi) : 0
  const avgHr = avgPpi > 0 ? Math.round(60000 / avgPpi) : 0

  return {
    totalGroups: list.length,
    avgPpi: avgPpi || '--',
    avgHr: avgHr || '--'
  }
})

const pagedRecords = computed(() => {
  const start = pageIndex.value * pageSize
  return records.value.slice(start, start + pageSize)
})

const totalPages = computed(() => Math.max(1, Math.ceil(records.value.length / pageSize)))

function barHeight(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return 0
  const min = 400, max = 1600
  const ratio = (n - min) / (max - min)
  const pct = Math.max(0.05, Math.min(1, ratio)) * 100
  return pct
}

const switchPeriod = (p) => {
  if (period.value === p) return
  period.value = p
}

const onDateChange = (e) => {
  const raw = e.detail.value
  const parts = String(raw).split('-').map(Number)
  if (parts.length === 3 && parts.every(n => Number.isFinite(n))) {
    const [y, m, d] = parts
    currentDate.value = new Date(y, m - 1, d)
  }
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

const goBack = () => uni.navigateBack()

function onPpiSyncDone() { loadData() }
function onBleConnected() { loadData() }

onMounted(() => {
  uni.$on('ppi-sync-done', onPpiSyncDone)
  uni.$on('ble-connected', onBleConnected)
})

onUnmounted(() => {
  uni.$off('ppi-sync-done', onPpiSyncDone)
  uni.$off('ble-connected', onBleConnected)
})

onShow(() => {
  loadData()
})
</script>

<style scoped lang="scss">
.ppi-page {
  position: relative;
  width: 100%;
  height: 100vh;
  background-color: #0a0618;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sky-bg { position: absolute; top: 0; left: 0; width: 100%; height: 45%; z-index: 0; }
.purple-gradient {
  position: absolute; top: 0; left: 0; width: 100%; height: 100%;
  background: linear-gradient(180deg, #2a1a3b 0%, #1a0e2a 60%, #0a0618 100%);
}
.star-field { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
.star { position: absolute; border-radius: 50%; background: #ffffff; }

.nav-bar {
  position: relative; z-index: 2;
  display: flex; align-items: center; justify-content: space-between;
  height: 88rpx; padding: 0 24rpx;
  margin-top: env(safe-area-inset-top);
}
.nav-left, .nav-right {
  width: 80rpx; height: 80rpx;
  display: flex; align-items: center; justify-content: center;
}
.nav-title { font-size: 32rpx; font-weight: 600; color: #ffffff; }

.intro-card {
  position: relative; z-index: 2;
  margin: 12rpx 30rpx 0;
  padding: 20rpx 24rpx;
  background: rgba(167, 139, 250, 0.12);
  border: 1rpx solid rgba(167, 139, 250, 0.3);
  border-radius: 16rpx;
}
.intro-title { font-size: 26rpx; color: #a78bfa; font-weight: 600; display: block; margin-bottom: 8rpx; }
.intro-text { font-size: 22rpx; color: rgba(255, 255, 255, 0.7); line-height: 1.6; }

.control-bar {
  position: relative; z-index: 2;
  display: flex; align-items: center; justify-content: space-between;
  padding: 20rpx 30rpx 0;
}
.period-switch {
  display: flex; align-items: center;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 32rpx; padding: 2rpx; gap: 2rpx;
}
.period-switch text {
  font-size: 24rpx; color: rgba(255, 255, 255, 0.7);
  padding: 6rpx 20rpx; border-radius: 32rpx;
}
.period-switch text.active {
  background: rgba(167, 139, 250, 0.5);
  color: #ffffff; font-weight: 600;
}
.date-picker-row { display: flex; align-items: center; gap: 8rpx; }
.date-arrow {
  width: 44rpx; height: 44rpx; border-radius: 22rpx;
  background: rgba(255, 255, 255, 0.15);
  display: flex; align-items: center; justify-content: center;
}
.date-range-text { font-size: 22rpx; color: #ffffff; padding: 0 8rpx; }

.summary-card {
  position: relative; z-index: 2;
  margin: 20rpx 30rpx 0;
  padding: 24rpx;
  background: rgba(167, 139, 250, 0.15);
  border-radius: 20rpx;
}
.summary-row { display: flex; justify-content: space-around; }
.summary-item { display: flex; flex-direction: column; align-items: center; gap: 6rpx; }
.summary-value { font-size: 40rpx; font-weight: 700; color: #ffffff; }
.summary-label { font-size: 22rpx; color: rgba(255, 255, 255, 0.6); }

.list-scroll {
  position: relative; z-index: 2;
  flex: 1;
  padding: 20rpx 30rpx 0;
  margin-top: 20rpx;
}

.empty {
  display: flex; flex-direction: column; align-items: center;
  justify-content: center;
  padding: 160rpx 0;
  gap: 16rpx;
}
.empty-illustration {
  width: 160rpx; height: 160rpx;
  border-radius: 50%;
  background: rgba(167, 139, 250, 0.1);
  display: flex; align-items: center; justify-content: center;
  margin-bottom: 16rpx;
}
.empty-text { font-size: 28rpx; color: rgba(255, 255, 255, 0.6); }
.empty-hint { font-size: 22rpx; color: rgba(255, 255, 255, 0.4); }

.record-card {
  background: rgba(167, 139, 250, 0.08);
  border: 1rpx solid rgba(167, 139, 250, 0.2);
  border-radius: 20rpx;
  padding: 22rpx;
  margin-bottom: 16rpx;
}

.record-head {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 16rpx;
}
.head-left { display: flex; flex-direction: column; gap: 4rpx; }
.record-time { font-size: 26rpx; color: #ffffff; font-weight: 600; }
.record-group { font-size: 20rpx; color: rgba(167, 139, 250, 0.8); }
.record-count {
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.5);
  background: rgba(0, 0, 0, 0.3);
  padding: 4rpx 14rpx;
  border-radius: 20rpx;
}

.record-chart {
  display: flex; align-items: flex-end;
  gap: 2rpx;
  height: 120rpx;
  padding: 8rpx;
  background: rgba(0, 0, 0, 0.35);
  border-radius: 12rpx;
  margin-bottom: 16rpx;
  overflow: hidden;
}
.bar {
  flex: 1;
  min-width: 2rpx;
  min-height: 3rpx;
  background: linear-gradient(180deg, #a78bfa 0%, #8b5cf6 100%);
  border-radius: 2rpx 2rpx 0 0;
  transition: height 0.2s ease-out;
}
.bar-low {
  background: linear-gradient(180deg, #f87171 0%, #dc2626 100%);
}
.bar-high {
  background: linear-gradient(180deg, #60a5fa 0%, #3b82f6 100%);
}
.bar-empty {
  background: rgba(255, 255, 255, 0.06);
}

.record-stats {
  display: flex; justify-content: space-around;
}
.stat-item { display: flex; flex-direction: column; align-items: center; gap: 4rpx; }
.stat-label { font-size: 20rpx; color: rgba(255, 255, 255, 0.5); }
.stat-value { font-size: 24rpx; color: #ffffff; font-weight: 600; }

.pager {
  display: flex; align-items: center; justify-content: space-between;
  margin: 24rpx 0 20rpx;
}
.pager-btn {
  padding: 14rpx 32rpx;
  background: rgba(167, 139, 250, 0.2);
  border-radius: 32rpx;
}
.pager-btn.disabled { opacity: 0.35; }
.pager-text { font-size: 24rpx; color: #ffffff; }
.pager-info { font-size: 24rpx; color: rgba(255, 255, 255, 0.7); }

.footer-note {
  display: flex; flex-direction: column; align-items: center;
  gap: 6rpx;
  padding: 20rpx 0 60rpx;
}
.footer-note text {
  font-size: 18rpx;
  color: rgba(255, 255, 255, 0.35);
  text-align: center;
  line-height: 1.5;
}
</style>