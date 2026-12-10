<template>
  <view class="sleep-page">
    <view class="sky-bg">
      <image class="bg-image" src="/static/3.jpg" mode="aspectFill" />
      <view class="bg-overlay"></view>
    </view>

    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">睡眠</text>
      <view class="nav-right" @click="shareData">
        <uni-icons type="share" size="22" color="#ffffff" />
      </view>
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
        <picker mode="date" :value="currentDateStr" @change="onDateChange" fields="day">
          <text class="date-range-text">{{ displayDateRange }}</text>
        </picker>
        <view class="date-arrow" @click="nextDate">
          <uni-icons type="right" size="16" color="#ffffff" />
        </view>
      </view>
    </view>

    <scroll-view class="content-scroll" scroll-y :show-scrollbar="false">
      <view v-if="period === 'day'">
        <view class="card">
          <view class="dual-cards">
            <view class="mini-card">
              <text class="mini-value">{{ dayStats.hasData ? fmtHM(dayStats.sleepMin) : '--' }}</text>
              <text class="mini-label">已记录睡眠总时长</text>
            </view>
            <view class="mini-card">
              <text class="mini-value">{{ dayStats.hasData ? fmtHM(dayStats.totalMin) : '--' }}</text>
              <text class="mini-label">已记录区间跨度</text>
            </view>
          </view>

          <view class="sync-records">
            <view class="retry-records" @click="reloadDeviceSleep">{{ resyncing ? '正在刷新睡眠记录…' : '刷新睡眠记录' }}</view>
          </view>

          <view class="stage-chart-header">
            <text class="stage-chart-title">主要睡眠阶段</text>
            <text class="stage-chart-time" v-if="dayStats.hasData">
              {{ fmtClockTs(dayStats.fallAsleepTs) }} 首次睡眠点 · {{ fmtClockTs(dayStats.wakeTs) }} 记录结束
            </text>
            <text class="stage-chart-time" v-else>暂无睡眠数据</text>
          </view>

          <view class="stage-chart-area">
            <view class="chart-bars" v-if="dayStageChart.hasData">
              <view class="bar-segment" v-for="(seg, idx) in dayStageChart.segments" :key="idx" :style="{ flex: seg.count, backgroundColor: seg.color }"></view>
            </view>
            <view class="no-data" v-else>
              <text class="no-data-text">暂无睡眠阶段数据</text>
            </view>
            <view class="x-axis-labels" v-if="dayStageChart.hasData">
              <text v-for="(lbl, idx) in dayStageChart.xLabels" :key="'sx'+idx" :style="{ left: lbl.pct + '%' }">{{ lbl.label }}</text>
            </view>
          </view>

          <view class="legend-row">
            <view class="legend-item" v-for="item in legends" :key="item.name">
              <view class="legend-color" :style="{ background: item.color }"></view>
              <text class="legend-text">{{ item.name }}</text>
            </view>
          </view>
          <text class="note">注：灰色表示缺失数据，不计入睡眠或清醒时长；不足1小时的睡眠单独列为小睡。</text>
        </view>

        <view class="card" v-if="otherLongSleepSessions.length">
          <text class="card-title">其他睡眠记录</text>
          <view class="other-sleep-row" v-for="(item,i) in otherLongSleepSessions" :key="i">
            <text>{{ fmtClockTs(item.startTs) }}—{{ fmtClockTs(item.endTs) }}</text><text>{{ fmtHM(item.sleepMin) }}</text>
          </view>
          <text class="note">以上记录已计入当天总时长。</text>
        </view>

        <view class="card">
          <view class="dist-header">
            <text class="card-title">睡眠分布</text>
            <view class="ideal-legend">
              <view class="ideal-box"></view>
              <text class="ideal-text">理想范围</text>
            </view>
          </view>
          <view class="dist-list">
            <view class="dist-row" v-for="stage in sleepStages" :key="stage.name">
              <text class="dist-name">{{ stage.name }}</text>
              <view class="dist-bar">
                <view class="bar-bg"></view>
                <view v-if="stage.showIndicator" class="bar-indicator" :style="{ left: stage.indicatorLeft }"></view>
              </view>
              <text class="dist-min">{{ stage.display }}</text>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">睡眠概况</text>
          <view class="profile-list">
            <view class="profile-item-custom" v-for="item in dayOverview" :key="item.label">
              <text class="profile-label-custom">{{ item.label }}</text>
              <text class="profile-value-custom">{{ item.value }}</text>
              <view class="placeholder-line"></view>
            </view>
          </view>
        </view>

        <view class="card" v-for="item in healthMetrics" :key="item.title">
          <text class="card-title">{{ item.title }}</text>
          <text class="main-value-custom">{{ item.value }}</text>
          <view class="dual-black">
            <view class="black-card">
              <text class="black-value">{{ item.avg }}</text>
              <text class="black-label">平均</text>
            </view>
            <view class="black-card">
              <text class="black-value">{{ item.min }}</text>
              <text class="black-label">最低</text>
            </view>
          </view>
        </view>

        <view class="card nap-card">
          <text class="card-title">零星小睡</text>
          <view class="nap-area">
            <view class="nap-person">
              <view class="head"></view>
              <view class="body"></view>
              <view class="arm"></view>
            </view>
            <text class="nap-zzz">z z z</text>
          </view>
          <text class="nap-no" v-if="napCount > 0">共 {{ napCount }} 次，累计 {{ fmtHM(napTotalMin) }}</text>
          <text class="nap-no" v-else>暂无小睡</text>
        </view>
      </view>

      <view v-else-if="period === 'week'">
        <view class="card">
          <view class="title-row">
            <text class="card-title">总睡眠时长</text>
          </view>
          <text class="main-value">{{ weekStats.hasData ? fmtHM(weekStats.totalSleepMin) : '--' }}</text>
          <text class="sub-dash">{{ weekStats.hasData ? `平均 ${fmtHM(weekStats.avgSleepMin)}/天` : '--' }}</text>

          <view class="bar-chart">
            <view class="bar-col" v-for="d in weekDailyData" :key="d.dateKey">
              <view class="bar-wrap">
                <view class="bar-stack">
                  <view v-if="d.deep > 0" class="bar-seg bar-deep" :style="{ height: (d.deep / weekMaxMin * 100) + '%' }"></view>
                  <view v-if="d.light > 0" class="bar-seg bar-light" :style="{ height: (d.light / weekMaxMin * 100) + '%' }"></view>
                  <view v-if="d.rem > 0" class="bar-seg bar-rem" :style="{ height: (d.rem / weekMaxMin * 100) + '%' }"></view>
                  <view v-if="d.awake > 0" class="bar-seg bar-awake" :style="{ height: (d.awake / weekMaxMin * 100) + '%' }"></view>
                </view>
              </view>
              <text class="bar-label">{{ d.label }}</text>
            </view>
          </view>

          <view class="legend-row">
            <view class="legend-item" v-for="item in legends" :key="item.name">
              <view class="legend-color" :style="{ background: item.color }"></view>
              <text class="legend-text">{{ item.name }}</text>
            </view>
          </view>
          <text class="note">注：灰色表示缺失数据，不计入睡眠或清醒时长；不足1小时的睡眠单独列为小睡。</text>

          <view class="grid-2">
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(weekStats.avgDeepMin) }}</text>
              <text class="grid-label">周均深睡</text>
            </view>
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(weekStats.avgLightMin) }}</text>
              <text class="grid-label">周均浅睡</text>
            </view>
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(weekStats.avgRemMin) }}</text>
              <text class="grid-label">周均快速眼动</text>
            </view>
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(weekStats.avgAwakeMin) }}</text>
              <text class="grid-label">周均清醒</text>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">平均睡眠概览</text>
          <view class="profile-list-custom">
            <view class="profile-item-custom" v-for="item in weekOverview" :key="item.label">
              <text class="profile-label-custom">{{ item.label }}</text>
              <text class="profile-value-custom">{{ item.value }}</text>
              <view class="placeholder-line"></view>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">已记录睡眠与目标差额</text>
          <view class="debt-chart">
            <view class="debt-col" v-for="d in weekDailyData" :key="d.dateKey">
              <view class="debt-half-up">
                <view v-if="d.debtMin > 0" class="debt-bar-up" :style="{ height: (d.debtMin / weekMaxAbsDebt * 100) + '%' }"></view>
              </view>
              <view class="debt-zero-line"></view>
              <view class="debt-half-down">
                <view v-if="d.debtMin < 0" class="debt-bar-down" :style="{ height: (Math.abs(d.debtMin) / weekMaxAbsDebt * 100) + '%' }"></view>
              </view>
              <text class="bar-label">{{ d.label }}</text>
            </view>
          </view>
          <view class="dual-black">
            <view class="black-card">
              <text class="black-value">{{ weekStats.hasData ? fmtDebt(weekStats.avgDebtMin) : '-- 小时 -- 分' }}</text>
              <text class="black-label">平均</text>
            </view>
            <view class="black-card">
              <text class="black-value">{{ weekStats.hasData ? fmtDebt(weekStats.totalDebtMin) : '-- 小时 -- 分' }}</text>
              <text class="black-label">累计</text>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">睡眠规律性</text>
          <view class="legend-row-custom">
            <view class="legend-item-custom">
              <view class="legend-color-blue"></view>
              <text class="legend-text-custom">平均入睡时间</text>
            </view>
            <view class="legend-item-custom">
              <view class="legend-color-yellow"></view>
              <text class="legend-text-custom">平均醒来时间</text>
            </view>
          </view>

          <view class="regularity-chart">
            <view class="reg-y-axis">
              <text class="y-axis-label">24:00</text>
              <text class="y-axis-label">18:00</text>
              <text class="y-axis-label">12:00</text>
              <text class="y-axis-label">06:00</text>
              <text class="y-axis-label">00:00</text>
            </view>
            <view class="reg-plot">
              <view class="reg-grid">
                <view class="grid-line" v-for="i in 4" :key="'g'+i" :style="{ top: (i * 25) + '%' }"></view>
              </view>
              <view class="reg-x-axis">
                <view class="reg-col" v-for="d in weekDailyData" :key="d.dateKey">
                  <view v-if="d.fallAsleepH != null" class="reg-dot reg-dot-blue" :style="{ bottom: (d.fallAsleepH / 24 * 100) + '%' }"></view>
                  <view v-if="d.wakeH != null" class="reg-dot reg-dot-yellow" :style="{ bottom: (d.wakeH / 24 * 100) + '%' }"></view>
                  <text class="reg-label">{{ d.label }}</text>
                </view>
              </view>
            </view>
          </view>

          <view class="dual-black">
            <view class="black-card">
              <text class="black-value">{{ weekStats.avgFallAsleepStr }}</text>
              <text class="black-label">平均入睡时间</text>
            </view>
            <view class="black-card">
              <text class="black-value">{{ weekStats.avgWakeStr }}</text>
              <text class="black-label">平均醒来时间</text>
            </view>
          </view>
        </view>
      </view>

      <view v-else-if="period === 'month'">
        <view class="card">
          <view class="title-row">
            <text class="card-title">总睡眠时长</text>
          </view>
          <text class="main-value">{{ monthStats.hasData ? fmtHM(monthStats.totalSleepMin) : '--' }}</text>
          <text class="sub-dash">{{ monthStats.hasData ? `平均 ${fmtHM(monthStats.avgSleepMin)}/天` : '--' }}</text>

          <view class="bar-chart bar-chart-month">
            <view class="bar-col" v-for="d in monthDailyData" :key="d.dateKey">
              <view class="bar-wrap">
                <view class="bar-stack">
                  <view v-if="d.deep > 0" class="bar-seg bar-deep" :style="{ height: (d.deep / monthMaxMin * 100) + '%' }"></view>
                  <view v-if="d.light > 0" class="bar-seg bar-light" :style="{ height: (d.light / monthMaxMin * 100) + '%' }"></view>
                  <view v-if="d.rem > 0" class="bar-seg bar-rem" :style="{ height: (d.rem / monthMaxMin * 100) + '%' }"></view>
                  <view v-if="d.awake > 0" class="bar-seg bar-awake" :style="{ height: (d.awake / monthMaxMin * 100) + '%' }"></view>
                </view>
              </view>
              <text class="bar-label bar-label-tiny">{{ d.label }}</text>
            </view>
          </view>

          <view class="legend-row">
            <view class="legend-item" v-for="item in legends" :key="item.name">
              <view class="legend-color" :style="{ background: item.color }"></view>
              <text class="legend-text">{{ item.name }}</text>
            </view>
          </view>
          <text class="note">注：灰色表示缺失数据，不计入睡眠或清醒时长；不足1小时的睡眠单独列为小睡。</text>
          <view class="grid-2">
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(monthStats.avgDeepMin) }}</text>
              <text class="grid-label">月均深睡</text>
            </view>
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(monthStats.avgLightMin) }}</text>
              <text class="grid-label">月均浅睡</text>
            </view>
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(monthStats.avgRemMin) }}</text>
              <text class="grid-label">月均快速眼动</text>
            </view>
            <view class="grid-cell">
              <text class="grid-value">{{ fmtHM(monthStats.avgAwakeMin) }}</text>
              <text class="grid-label">月均清醒</text>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">平均睡眠概览</text>
          <view class="profile-list-custom">
            <view class="profile-item-custom" v-for="item in monthOverview" :key="item.label">
              <text class="profile-label-custom">{{ item.label }}</text>
              <text class="profile-value-custom">{{ item.value }}</text>
              <view class="placeholder-line"></view>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">已记录睡眠与目标差额</text>
          <view class="debt-chart debt-chart-month">
            <view class="debt-col" v-for="d in monthDailyData" :key="d.dateKey">
              <view class="debt-half-up">
                <view v-if="d.debtMin > 0" class="debt-bar-up" :style="{ height: (d.debtMin / monthMaxAbsDebt * 100) + '%' }"></view>
              </view>
              <view class="debt-zero-line"></view>
              <view class="debt-half-down">
                <view v-if="d.debtMin < 0" class="debt-bar-down" :style="{ height: (Math.abs(d.debtMin) / monthMaxAbsDebt * 100) + '%' }"></view>
              </view>
              <text class="bar-label bar-label-tiny">{{ d.label }}</text>
            </view>
          </view>
          <view class="dual-black">
            <view class="black-card">
              <text class="black-value">{{ monthStats.hasData ? fmtDebt(monthStats.avgDebtMin) : '-- 小时 -- 分' }}</text>
              <text class="black-label">平均</text>
            </view>
            <view class="black-card">
              <text class="black-value">{{ monthStats.hasData ? fmtDebt(monthStats.totalDebtMin) : '-- 小时 -- 分' }}</text>
              <text class="black-label">累计</text>
            </view>
          </view>
        </view>

        <view class="card">
          <text class="card-title">睡眠规律性</text>
          <view class="legend-row-custom">
            <view class="legend-item-custom">
              <view class="legend-color-blue"></view>
              <text class="legend-text-custom">平均入睡时间</text>
            </view>
            <view class="legend-item-custom">
              <view class="legend-color-yellow"></view>
              <text class="legend-text-custom">平均醒来时间</text>
            </view>
          </view>

          <view class="regularity-chart">
            <view class="reg-y-axis">
              <text class="y-axis-label">24:00</text>
              <text class="y-axis-label">18:00</text>
              <text class="y-axis-label">12:00</text>
              <text class="y-axis-label">06:00</text>
              <text class="y-axis-label">00:00</text>
            </view>
            <view class="reg-plot">
              <view class="reg-grid">
                <view class="grid-line" v-for="i in 4" :key="'g'+i" :style="{ top: (i * 25) + '%' }"></view>
              </view>
              <view class="reg-x-axis">
                <view class="reg-col" v-for="d in monthDailyData" :key="d.dateKey">
                  <view v-if="d.fallAsleepH != null" class="reg-dot reg-dot-blue" :style="{ bottom: (d.fallAsleepH / 24 * 100) + '%' }"></view>
                  <view v-if="d.wakeH != null" class="reg-dot reg-dot-yellow" :style="{ bottom: (d.wakeH / 24 * 100) + '%' }"></view>
                </view>
              </view>
            </view>
          </view>

          <view class="dual-black">
            <view class="black-card">
              <text class="black-value">{{ monthStats.avgFallAsleepStr }}</text>
              <text class="black-label">平均入睡时间</text>
            </view>
            <view class="black-card">
              <text class="black-value">{{ monthStats.avgWakeStr }}</text>
              <text class="black-label">平均醒来时间</text>
            </view>
          </view>
        </view>
      </view>

      <view class="footer-note">
        <text>参考数据来源：美国国家睡眠基金会 (NSF)</text>
        <text>本应用仅作为健康参考，不能替代专业医疗设备</text>
      </view>
    </scroll-view>
  </view>
</template>

<script setup>
import { repairHrMinutes } from '@/utils/hrBackfill.js'
import { syncHistory, getBleState } from '@/utils/bleManager.js'

import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { repairSleepFromRaw, setUserId as setSleepSyncUserId } from '@/utils/cloudHistorySync.js'
import {
  setUserId as setQueryUserId,
  fetchSleepHistory,
  fetchHrDetailHistory
} from '@/utils/cloudQuery.js'

const period = ref('day')
const currentDate = ref(new Date())
onLoad(options => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(options?.date || '')) currentDate.value = new Date(options.date + 'T00:00:00+08:00')
})
const sleepSessions = ref([])
const resyncing = ref(false)
const sleepRepairAt = new Map()

const weekDays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

const legends = [
  { name: '零星小睡', color: '#5B8FF9' },
  { name: '清醒', color: '#FFFFFF' },
  { name: '快速眼动', color: '#A855F7' },
  { name: '浅睡', color: '#B08BEB' },
  { name: '深睡', color: '#7C3AED' }
]

const hrMetrics = ref({ avg: '--', min: '--' })
const healthMetrics = computed(() => [
  {
    title: '睡眠心率',
    value: hrMetrics.value.avg !== '--' ? `${hrMetrics.value.avg} bpm` : '-- bpm',
    avg: hrMetrics.value.avg !== '--' ? `${hrMetrics.value.avg} 次/分钟` : '-- 次/分钟',
    min: hrMetrics.value.min !== '--' ? `${hrMetrics.value.min} 次/分钟` : '-- 次/分钟'
  },
  { title: '血氧', value: '-- %', avg: '-- %', min: '-- %' },
  { title: '心率变异性', value: '-- ms', avg: '-- ms', min: '-- ms' }
])

const GOAL_SLEEP_MIN = 8 * 60 + 15
const MERGE_GAP_MS = 15 * 60 * 1000
const NAP_MAX_MIN = 60
const MAIN_SLEEP_THRESHOLD = 120 // 大于等于2小时的算主睡眠

const SLEEP_KEEP_DAYS = 365
const SLEEP_PULL_BUFFER_BEFORE_MS = 3 * 24 * 3600 * 1000
const SLEEP_PULL_BUFFER_AFTER_MS = 1 * 24 * 3600 * 1000
const SYNC_REFRESH_THROTTLE = 5000
const BACKFILL_EMIT_THROTTLE = 5000

const SLEEP_FULL_SYNC_DAYS = 14
const SLEEP_FULL_SYNC_MIN_INTERVAL = 5 * 60 * 1000
let _lastFullSyncAt = 0

const STAGE_COLOR = { 1: '#7C3AED', 2: '#B08BEB', 3: '#A855F7', 4: '#FFFFFF', 255: '#64748B' }

let _lastLoadKey = ''
let _fetchToken = 0
let _persistTimer = null
let _lastSyncRefreshAt = 0
let _lastBackfillEmitAt = 0
let _hrFetchToken = 0
let _lastContextKey = ''
let _visible = false
let _disposed = false
let _hrRetryTimer = null

const pad = (n) => String(n).padStart(2, '0')
const formatDate = (date, format = 'YYYY/MM/DD') => {
  const y = date.getFullYear(), m = pad(date.getMonth() + 1), d = pad(date.getDate())
  return format === 'YYYY/MM/DD' ? `${y}/${m}/${d}` : `${y}-${m}-${d}`
}
const dateKeyOf = (ts) => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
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

function getStoragePrefix() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = String(
    user.boundDeviceMac || uni.getStorageSync('firmwareMac') || ''
  ).toUpperCase() || 'nomac'
  return `sleep_sess_v3_${uid}_${pid}_${mac}_`
}

function getCtxKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || ''
  const mac = String(
    user.boundDeviceMac || uni.getStorageSync('firmwareMac') || ''
  ).toUpperCase()
  return `${uid}|${pid}|${mac}`
}

const getCurrentRange = () => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') {
    const start = new Date(d); start.setHours(0, 0, 0, 0)
    const end = new Date(d); end.setHours(23, 59, 59, 999)
    return { start: start.getTime(), end: end.getTime() }
  }
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return { start: start.getTime(), end: end.getTime() }
  }
  const { start, end } = getMonthRange(d)
  return { start: start.getTime(), end: end.getTime() }
}

const currentDateStr = computed(() => {
  const d = currentDate.value
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
})

const normalizeStageCode = (q) => {
  if (Number(q) === 255) return 255
  if (q == null) return 4
  const s = String(q).trim()
  if (/^[0-9A-Fa-f]$/.test(s)) {
    const n = parseInt(s, 16)
    if (n === 1) return 1
    if (n === 2) return 2
    if (n === 3) return 3
    return 4
  }
  const n = Number(s)
  if (Number.isFinite(n)) {
    if (n === 1) return 1
    if (n === 2) return 2
    if (n === 3) return 3
    return 4
  }
  return 4
}

const normalizeSession = (s) => {
  if (!s) return null
  const rawQualities = Array.isArray(s.qualities)
    ? s.qualities
    : (Array.isArray(s.arraySleepQuality) ? s.arraySleepQuality : null)
  const hasQualities = Array.isArray(rawQualities) && rawQualities.length > 0

  let rawTotalMin = 0
  if (hasQualities) rawTotalMin = rawQualities.length
  else if (s.totalMin != null && s.totalMin > 0) rawTotalMin = s.totalMin
  else if (s.endTs && s.startTs && s.endTs > s.startTs) rawTotalMin = Math.round((s.endTs - s.startTs) / 60000)

  let deep = 0, light = 0, rem = 0, awake = 0
  if (hasQualities) {
    for (const q of rawQualities) {
      const stage = normalizeStageCode(q)
      if (stage === 1) deep++
      else if (stage === 2) light++
      else if (stage === 3) rem++
      else if (stage !== 255) awake++
    }
  } else {
    deep = s.deepMin != null ? s.deepMin : 0
    light = s.lightMin != null ? s.lightMin : 0
    rem = s.remMin != null ? s.remMin : 0
    const rawAwake = Number(s.awakeMin) || 0
    const totalFromDb = Number(s.totalMin) || 0
    const minAwake = Math.max(0, totalFromDb - (deep + light + rem) - (Number(s.unknownMin) || 0))
    awake = Math.max(rawAwake, minAwake)
  }

  const sleepMin = deep + light + rem
  const startTs = hasQualities?Math.floor(Number(s.startTs)/60000)*60000:(s.startTs||0)
  const endTs = hasQualities?startTs+rawTotalMin*60000:(s.endTs||(startTs&&rawTotalMin?startTs+rawTotalMin*60000:0))
  const efficiency = rawTotalMin > 0 ? Math.round(sleepMin / rawTotalMin * 100) : 0

  return {
    startTs, endTs, totalMin: rawTotalMin, sleepMin, deep, light, rem, awake, efficiency,
    isNap: (s.isNap === 1) ? 1 : (sleepMin > 0 && sleepMin < NAP_MAX_MIN ? 1 : 0),
    qualities: hasQualities ? rawQualities.slice() : null,
    stageSources:Array.isArray(s.arrayStageSource)?s.arrayStageSource.slice():[],
    sources:s.sources||[],decoderVersion:s.decoderVersion||'',updatedAt:Number(s.updatedAt)||0,
    fallAsleepTs: startTs, wakeTs: endTs, fallAsleepLatencyMin: 0
  }
}

const normalizedSessions = computed(() => sleepSessions.value.map(normalizeSession).filter(Boolean))

const analyzeSleepTimes = (session) => {
  const { startTs, endTs, qualities } = session
  if (!qualities || !qualities.length) {
    session.fallAsleepTs = startTs
    session.wakeTs = endTs
    session.fallAsleepLatencyMin = 0
    return
  }
  let fallIdx = -1
  for (let i = 0; i < qualities.length; i++) {
    if ([1,2,3].includes(normalizeStageCode(qualities[i]))) { fallIdx = i; break }
  }
  if (fallIdx >= 0) {
    session.fallAsleepTs = startTs + fallIdx * 60000
    session.fallAsleepLatencyMin = fallIdx
  } else {
    session.fallAsleepTs = startTs
    session.fallAsleepLatencyMin = 0
  }
  session.wakeTs = endTs
}

const mergeAdjacent = (list) => {
  if (!list.length) return []
  const sorted = [...list].sort((a, b) => a.startTs - b.startTs)
  const merged = []
  for (const s of sorted) {
    const last = merged[merged.length - 1]
    const gapMs = last ? (s.startTs - last.endTs) : Infinity
    if (last && gapMs <= MERGE_GAP_MS && gapMs >= -60000) {
      const gapMin = Math.max(0, Math.round(gapMs / 60000))
      const padAwake = new Array(gapMin).fill(255)
      if (last.qualities && s.qualities) last.qualities = [...last.qualities, ...padAwake, ...s.qualities]
      else last.qualities = null
      last.endTs = Math.max(last.endTs, s.endTs)
      last.deep += s.deep
      last.light += s.light
      last.rem += s.rem
      last.awake += s.awake
      last.totalMin = (Number(last.totalMin) || 0) + (Number(s.totalMin) || 0) + gapMin
      last.sleepMin = last.deep + last.light + last.rem
      last.efficiency = last.totalMin > 0 ? Math.round(last.sleepMin / last.totalMin * 100) : 0
    } else {
      merged.push({ ...s, qualities: s.qualities ? [...s.qualities] : null })
    }
  }
  for (const m of merged) {
    analyzeSleepTimes(m)
  }
  return merged
}

const dedupeOverlapping = (list) => {
  if (!Array.isArray(list) || list.length <= 1) return list
  // Merge actual minute timestamps. Choosing an entire "larger" overlapping
  // summary discards the non-overlapping beginning/end of the other record.
  const minutes=new Map(),legacy=[]
  for(const s of list){
    if(!s.qualities?.length){legacy.push(s);continue}
    for(let i=0;i<s.qualities.length;i++){
      const ts=s.startTs+i*60000,q=normalizeStageCode(s.qualities[i])
      const source=s.stageSources?.[i]||(s.sources?.length===1?s.sources[0]:'')
      const priority=q===255?0:source==='history'?4:source==='detail'?3:s.decoderVersion==='sleep-priority-v9'?2:1
      const row={q,priority,updatedAt:s.updatedAt||0,source},prev=minutes.get(ts)
      if(!prev||priority>prev.priority||(priority===prev.priority&&row.updatedAt>prev.updatedAt))minutes.set(ts,row)
    }
  }
  const groups=[]
  for(const [ts,m] of [...minutes].sort((a,b)=>a[0]-b[0])){
    let group=groups[groups.length-1]
    if(!group||ts!==group.endTs){group={startTs:ts,endTs:ts,qualities:[],arrayStageSource:[]};groups.push(group)}
    group.qualities.push(m.q);group.arrayStageSource.push(m.source||'unknown');group.endTs=ts+60000
  }
  const result=groups.map(normalizeSession).filter(Boolean)
  // Aggregate-only legacy summaries cannot resolve an overlap into real stages.
  // Keep them only where there is no competing timestamped record.
  for(const s of legacy.sort((a,b)=>(b.endTs-b.startTs)-(a.endTs-a.startTs))){
    if(!result.some(p=>Math.min(p.endTs,s.endTs)>Math.max(p.startTs,s.startTs)))result.push(s)
  }
  return result.sort((a,b)=>a.startTs-b.startTs)
}

// Attribute the COMPLETE night to its wake-up date, including time before midnight.
const sessionsInRange = (startDate, endDate) => {
  const start=startDate.getTime(),end=endDate.getTime()
  const sessions=normalizedSessions.value.filter(s=>s.endTs>s.startTs && s.endTs-1>=start && s.endTs-1<=end).map(s=>({...s,qualities:s.qualities?s.qualities.slice():null}))
  return mergeAdjacent(dedupeOverlapping(sessions))
}

// 获取当天所有的 segments
const daySessions = computed(() => {
  const d = new Date(currentDate.value)
  const dayStart = new Date(d); dayStart.setHours(0, 0, 0, 0)
  const dayEnd = new Date(d); dayEnd.setHours(23, 59, 59, 999)
  return sessionsInRange(dayStart, dayEnd)
})

// ★ 核心新增：拆分主睡眠与零星小睡
const mainSleepSession = computed(() => {
  const list = daySessions.value
  if (!list.length) return null

  const longSessions = list.filter(s => s.sleepMin >= MAIN_SLEEP_THRESHOLD)
  if (longSessions.length > 0) {
    return longSessions.reduce((a, b) => a.sleepMin > b.sleepMin ? a : b)
  }
  return list.reduce((a, b) => a.sleepMin > b.sleepMin ? a : b)
})

const napSessions = computed(() => {
  const main = mainSleepSession.value
  return daySessions.value.filter(s => s.sleepMin > 0 && s.sleepMin < NAP_MAX_MIN)
})

const otherLongSleepSessions = computed(() => daySessions.value.filter(s=>s!==mainSleepSession.value && s.sleepMin>=NAP_MAX_MIN))

// Day totals include every non-overlapping recorded segment; the chart identifies the main segment.
const dayStats = computed(() => {
  const s = mainSleepSession.value
  if (!s) {
    return {
      totalMin: 0, sleepMin: 0, awake: 0, rem: 0, light: 0, deep: 0,
      efficiency: 0, fallAsleepLatencyMin: 0, debtMin: 0,
      fallAsleepTs: 0, wakeTs: 0, hasData: false
    }
  }
  const sum=k=>daySessions.value.reduce((n,x)=>n+(Number(x[k])||0),0)
  const totalMin=sum('totalMin'),sleepMin=sum('sleepMin')
  return {
    totalMin,sleepMin,awake:sum('awake'),rem:sum('rem'),light:sum('light'),deep:sum('deep'),
    efficiency: totalMin?Math.round(sleepMin/totalMin*100):0,
    fallAsleepLatencyMin: s.fallAsleepLatencyMin || 0,
    debtMin: sleepMin - GOAL_SLEEP_MIN,
    fallAsleepTs: s.fallAsleepTs, wakeTs: s.wakeTs,
    hasData: true
  }
})

async function reloadDeviceSleep() {
  if(resyncing.value || _disposed)return
  const initial=getBleState(),ctxKey=getCtxKey()
  if(!initial.ready)return uni.showToast({title:'请先连接手环',icon:'none'})
  resyncing.value=true
  try {
    await syncHistory({force:true,commands:[0x53,0x6B]})
    if(initial.syncing && !_disposed && ctxKey===getCtxKey())await syncHistory({force:true,commands:[0x53,0x6B]})
    if(_disposed || !_visible || ctxKey!==getCtxKey())return
    await loadData(true)

    uni.showToast({title:'已读取手环当前保存的记录',icon:'none'})
  }catch(e){uni.showToast({title:'读取尚未完成，请保持连接后重试',icon:'none'})}
  finally{resyncing.value=false}
}

// 零星小睡次数与总时长
const napCount = computed(() => napSessions.value.length)
const napTotalMin = computed(() => napSessions.value.reduce((sum, s) => sum + s.sleepMin, 0))

const fetchSleepHrData = async (retryCount = 0) => {
  if (_hrRetryTimer) { clearTimeout(_hrRetryTimer); _hrRetryTimer = null }
  const myToken = ++_hrFetchToken
  const ctxKey = getCtxKey()
  const isStale = () => _disposed || !_visible || myToken !== _hrFetchToken || ctxKey !== getCtxKey()
  hrMetrics.value = { avg: '--', min: '--' }
  if (period.value !== 'day') return

  const windows=daySessions.value.filter(s=>s.sleepMin>0)
  if(!windows.length)return
  const minTs=Math.min(...windows.map(s=>Number(s.startTs)))
  const maxTs=Math.max(...windows.map(s=>Number(s.endTs)))
  const knownSleepMin=windows.reduce((n,s)=>n+s.sleepMin,0)
  const isAsleep=ts=>windows.some(s=>{
    if(ts<s.startTs||ts>=s.endTs)return false
    if(!s.qualities)return ts>=(s.fallAsleepTs||s.startTs)
    const code=normalizeStageCode(s.qualities[Math.floor((ts-s.startTs)/60000)])
    return code===1||code===2||code===3
  })

  if (!Number.isFinite(minTs) || maxTs <= 0 || maxTs <= minTs) return

  // Sleep metrics use the actual sleep window, excluding awake surroundings.

  const user = uni.getStorageSync('userInfo') || {}
  const userId = user._id || user.userId || 'anonymous'
  const profileId = user.activeProfileId || ''
  const firmwareMac = String(
    user.boundDeviceMac || uni.getStorageSync('firmwareMac') || ''
  ).toUpperCase()

  if (!userId || userId === 'anonymous' || !profileId || !firmwareMac) return

  try {
    let hrList = await fetchHrDetailHistory(
      minTs, maxTs, 1000, userId, firmwareMac, profileId
    )
    if (isStale()) return
    if (retryCount === 0 && hrList.filter(x=>isAsleep(Number(x.ts))).length < knownSleepMin / 2) {
      try {
        await repairHrMinutes({ uid: userId, mac: firmwareMac, pid: profileId }, minTs, maxTs)
      } catch (e) {

      }
      if (isStale()) return
      hrList = await fetchHrDetailHistory(minTs, maxTs, 1000, userId, firmwareMac, profileId)
      if (isStale()) return
    }

    if (!Array.isArray(hrList) || !hrList.length) {
      if (retryCount < 1) {
        _hrRetryTimer = setTimeout(() => {
          _hrRetryTimer = null
          if (isStale()) return
          if (period.value === 'day') fetchSleepHrData(retryCount + 1).catch(() => {})
        }, 30000)
      }
      return
    }

    let sum = 0, count = 0
    let minVal = Infinity
    for (const x of hrList) {
      if(!isAsleep(Number(x.ts)))continue
      const v = Number(x && x.hr)
      const c = Number(x && x.count) || 1
      if (!Number.isFinite(v) || v < 20 || v > 250) continue
      sum += v * c
      count += c
      const mn = Number(x && x.hrMin) || v
      if (mn > 0 && mn <= 250 && mn < minVal) minVal = mn
    }
    if (count === 0) return

    hrMetrics.value.avg = Math.round(sum / count)
    hrMetrics.value.min = minVal !== Infinity ? minVal : '--'
  } catch (e) {

    console.error('[睡眠心率] 拉取失败', e)
  }
}

const dayStageChart = computed(() => {
  const empty = { segments: [], xLabels: [], hasData: false }
  const s = mainSleepSession.value
  if (!s || !Array.isArray(s.qualities) || !s.qualities.length) return empty

  const q = s.qualities
  const totalMin = q.length
  if (totalMin <= 0) return empty

  const segments = []
  let currentStage = normalizeStageCode(q[0])
  let count = 1

  for (let i = 1; i < totalMin; i++) {
    const st = normalizeStageCode(q[i])
    if (st === currentStage) {
      count++
    } else {
      segments.push({ count, color: STAGE_COLOR[currentStage] || '#FFF' })
      currentStage = st
      count = 1
    }
  }
  segments.push({ count, color: STAGE_COLOR[currentStage] || '#FFF' })

  const startTs = s.startTs
  const xLabels = []
  const hourCount = Math.floor(totalMin / 60)
  for (let i = 0; i <= hourCount; i += 2) {
    const minutes = i * 60
    if (minutes > totalMin) break
    const pct = totalMin > 0 ? (minutes / totalMin) * 100 : 0
    const d = new Date(startTs + minutes * 60000)
    xLabels.push({ pct, label: `${pad(d.getHours())}:${pad(d.getMinutes())}` })
  }

  if (!xLabels.length || xLabels[xLabels.length-1].pct < 95) xLabels.push({pct:100,label:fmtClockTs(s.endTs)})
  return { segments, xLabels, hasData: totalMin > 0 }
})

const sleepStages = computed(() => {
  const total = dayStats.value.totalMin || 1
  return [
    { name: '清醒', showIndicator: dayStats.value.awake > 0, indicatorLeft: (dayStats.value.awake / total * 100) + '%', display: fmtHM(dayStats.value.awake) },
    { name: '快速眼动', showIndicator: dayStats.value.rem > 0, indicatorLeft: (dayStats.value.rem / total * 100) + '%', display: fmtHM(dayStats.value.rem) },
    { name: '浅睡', showIndicator: dayStats.value.light > 0, indicatorLeft: (dayStats.value.light / total * 100) + '%', display: fmtHM(dayStats.value.light) },
    { name: '深睡', showIndicator: dayStats.value.deep > 0, indicatorLeft: (dayStats.value.deep / total * 100) + '%', display: fmtHM(dayStats.value.deep) }
  ]
})

const dayOverview = computed(() => {
  const s = dayStats.value
  if (!s.hasData) {
    return [
      { label: '睡眠时长', value: '--' },
      { label: '已记录区间跨度', value: '--' },
      { label: '睡眠效率', value: '--' },
      { label: '入睡用时', value: '--' },
      { label: '已记录睡眠与目标差额', value: '--' }
    ]
  }
  return [
    { label: '睡眠时长', value: fmtHM(s.sleepMin) },
    { label: '已记录区间跨度', value: fmtHM(s.totalMin) },
    { label: '睡眠效率', value: s.efficiency + '%' },
    { label: '入睡用时', value: fmtHM(s.fallAsleepLatencyMin) },
    { label: '已记录睡眠与目标差额', value: fmtDebt(s.debtMin) }
  ]
})

const statsOfSessions = (sessions) => {
  const empty = {
    totalMin: 0, totalSleepMin: 0, avgMin: 0, avgSleepMin: 0,
    avgDeepMin: 0, avgLightMin: 0, avgRemMin: 0, avgAwakeMin: 0,
    avgEfficiency: 0, avgDebtMin: 0, totalDebtMin: 0,
    avgFallAsleepStr: '--', avgWakeStr: '--', hasData: false
  }
  if (!Array.isArray(sessions) || !sessions.length) return empty

  let totalMin = 0, totalDeep = 0, totalLight = 0, totalRem = 0, totalAwake = 0
  let totalSleepMin = 0
  const daySet = new Set()
  for (const s of sessions) {
    totalMin += s.totalMin
    totalDeep += s.deep
    totalLight += s.light
    totalRem += s.rem
    totalAwake += s.awake
    totalSleepMin += s.sleepMin
    daySet.add(dateKeyOf(s.endTs - 1))
  }
  const mains = pickMainPerDay(sessions)
  const fallList = mains.map(m => m.fallAsleepTs).filter(Boolean)
  const wakeList = mains.map(m => m.wakeTs).filter(Boolean)
  const dayCount = Math.max(1, daySet.size)

  const totalDebtMin = totalSleepMin - GOAL_SLEEP_MIN * dayCount
  const avgDebtMin = Math.round(totalDebtMin / dayCount)

  return {
    totalMin, totalSleepMin,
    avgMin: Math.round(totalMin / dayCount),
    avgSleepMin: Math.round(totalSleepMin / dayCount),
    avgDeepMin: Math.round(totalDeep / dayCount),
    avgLightMin: Math.round(totalLight / dayCount),
    avgRemMin: Math.round(totalRem / dayCount),
    avgAwakeMin: Math.round(totalAwake / dayCount),
    avgEfficiency: totalMin > 0 ? Math.round(totalSleepMin / totalMin * 100) : 0,
    avgDebtMin, totalDebtMin,
    avgFallAsleepStr: avgClockStr(fallList),
    avgWakeStr: avgClockStr(wakeList),
    hasData: sessions.length > 0
  }
}

const pickMainPerDay = (sessions) => {
  const byDay = new Map()
  for (const s of sessions) {
    const key = dateKeyOf(s.endTs - 1)
    const prev = byDay.get(key)
    if (!prev || s.sleepMin > prev.sleepMin) byDay.set(key, s)
  }
  return [...byDay.values()]
}

const avgClockStr = (tsList) => {
  if (!tsList.length) return '--'
  let sum = 0
  for (const ts of tsList) {
    const d = new Date(ts)
    let h = d.getHours() + d.getMinutes() / 60
    if (h < 12) h += 24
    sum += h
  }
  let avg = (sum / tsList.length) % 24
  if (avg < 0) avg += 24
  const H = Math.floor(avg)
  let M = Math.round((avg - H) * 60)
  let HH = H
  if (M === 60) { M = 0; HH = (H + 1) % 24 }
  return `${pad(HH)}:${pad(M)}`
}

const tsToHourFloat = (ts) => {
  if (!ts) return null
  const d = new Date(ts)
  return d.getHours() + d.getMinutes() / 60
}

const buildDailyData = (dateList) => {
  return dateList.map(({ dayStart, dayEnd, label, dateKey }) => {
    const ss = sessionsInRange(dayStart, dayEnd)

    // 找当天的“主睡眠”
    let mainS = null
    if (ss.length > 0) {
      const longSessions = ss.filter(s => s.sleepMin >= MAIN_SLEEP_THRESHOLD)
      mainS = longSessions.length > 0 
        ? longSessions.reduce((a, b) => a.sleepMin > b.sleepMin ? a : b)
        : ss.reduce((a, b) => a.sleepMin > b.sleepMin ? a : b)
    }

    let deep = 0, light = 0, rem = 0, awake = 0, total = 0, sleep = 0
    for(const segment of ss) {
      deep += segment.deep
      light += segment.light
      rem += segment.rem
      awake += segment.awake
      total += segment.totalMin
      sleep += segment.sleepMin
    }

    const debt = total > 0 ? (sleep - GOAL_SLEEP_MIN) : 0
    return {
      dateKey, label, totalMin: total, sleepMin: sleep,
      deep, light, rem, awake, debtMin: debt,
      fallAsleepH: mainS ? tsToHourFloat(mainS.fallAsleepTs) : null,
      wakeH: mainS ? tsToHourFloat(mainS.wakeTs) : null
    }
  })
}

const weekSessions = computed(() => {
  const { start, end } = getWeekRange(currentDate.value)
  return sessionsInRange(start, end)
})
const weekStats = computed(() => statsOfSessions(weekSessions.value))

const weekDailyData = computed(() => {
  const { start } = getWeekRange(currentDate.value)
  const list = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const dayStart = new Date(d); dayStart.setHours(0, 0, 0, 0)
    const dayEnd = new Date(d); dayEnd.setHours(23, 59, 59, 999)
    list.push({ dayStart, dayEnd, label: weekDays[i], dateKey: dateKeyOf(dayStart.getTime()) })
  }
  return buildDailyData(list)
})
const weekMaxMin = computed(() => Math.max(...weekDailyData.value.map(d => d.totalMin), 1))
const weekMaxAbsDebt = computed(() => Math.max(...weekDailyData.value.map(d => Math.abs(d.debtMin)), 1))

const weekOverview = computed(() => {
  const s = weekStats.value
  if (!s.hasData) {
    return [
      { label: '睡眠时长', value: '--' },
      { label: '已记录区间跨度', value: '--' },
      { label: '睡眠效率', value: '--' },
      { label: '入睡用时', value: '--' },
      { label: '已记录睡眠与目标差额', value: '--' }
    ]
  }
  return [
    { label: '睡眠时长', value: fmtHM(s.avgSleepMin) },
    { label: '已记录区间跨度', value: fmtHM(s.avgMin) },
    { label: '睡眠效率', value: s.avgEfficiency + '%' },
    { label: '入睡用时', value: '--' },
    { label: '已记录睡眠与目标差额', value: fmtDebt(s.avgDebtMin) }
  ]
})

const monthSessions = computed(() => {
  const { start, end } = getMonthRange(currentDate.value)
  return sessionsInRange(start, end)
})
const monthStats = computed(() => statsOfSessions(monthSessions.value))

const monthDailyData = computed(() => {
  const { start, end } = getMonthRange(currentDate.value)
  const list = []
  const cur = new Date(start)
  const last = new Date(end)
  while (cur <= last) {
    const dayStart = new Date(cur); dayStart.setHours(0, 0, 0, 0)
    const dayEnd = new Date(cur); dayEnd.setHours(23, 59, 59, 999)
    list.push({ dayStart, dayEnd, label: String(cur.getDate()), dateKey: dateKeyOf(dayStart.getTime()) })
    cur.setDate(cur.getDate() + 1)
  }
  return buildDailyData(list)
})
const monthMaxMin = computed(() => Math.max(...monthDailyData.value.map(d => d.totalMin), 1))
const monthMaxAbsDebt = computed(() => Math.max(...monthDailyData.value.map(d => Math.abs(d.debtMin)), 1))

const monthOverview = computed(() => {
  const s = monthStats.value
  if (!s.hasData) {
    return [
      { label: '睡眠时长', value: '--' },
      { label: '已记录区间跨度', value: '--' },
      { label: '睡眠效率', value: '--' },
      { label: '入睡用时', value: '--' },
      { label: '已记录睡眠与目标差额', value: '--' }
    ]
  }
  return [
    { label: '睡眠时长', value: fmtHM(s.avgSleepMin) },
    { label: '已记录区间跨度', value: fmtHM(s.avgMin) },
    { label: '睡眠效率', value: s.avgEfficiency + '%' },
    { label: '入睡用时', value: '--' },
    { label: '已记录睡眠与目标差额', value: fmtDebt(s.avgDebtMin) }
  ]
})

const fmtHM = (min) => {
  const m = Math.max(0, Math.round(Number(min) || 0))
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`
}
const fmtDebt = (min) => {
  const m = Math.round(Number(min) || 0)
  const sign = m >= 0 ? '+' : '-'
  const abs = Math.abs(m)
  return `${sign}${Math.floor(abs / 60)} 小时 ${abs % 60} 分`
}
const fmtClockTs = (ts) => {
  if (!ts) return '--'
  const d = new Date(ts)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const displayDateRange = computed(() => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') return formatDate(d)
  if (period.value === 'week') {
    const { start, end } = getWeekRange(d)
    return `${formatDate(start)} - ${formatDate(end)}`
  }
  const { start, end } = getMonthRange(d)
  return `${formatDate(start)} - ${formatDate(end)}`
})

function persistSleepByMonth(list) {
  const prefix = getStoragePrefix()
  const groups = {}
  for (const s of list) {
    if (!s) continue
    const endTs = Number(s.endTs) || 0
    if (!endTs) continue
    const d = new Date(endTs)
    const ym = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
    if (!groups[ym]) groups[ym] = []
    groups[ym].push(s)
  }
  for (const ym in groups) {
    let existing = []
    try { existing = uni.getStorageSync(prefix + ym) } catch (e) {}
    if (!Array.isArray(existing)) existing = []
    const map = new Map()
    for (const s of existing) {
      const k = s.sessionId || s._id || `${s.startTs}_${s.endTs}`
      if (k) map.set(k, s)
    }
    for (const s of groups[ym]) {
      const k = s.sessionId || s._id || `${s.startTs}_${s.endTs}`
      if (k) map.set(k, s)
    }
    try { uni.setStorageSync(prefix + ym, Array.from(map.values())) } catch (e) {}
  }
  try {
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - SLEEP_KEEP_DAYS)
    const cutoffYm = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}`
    const info = uni.getStorageInfoSync()
    const keys = (info && info.keys) || []
    for (const k of keys) {
      if (!k.startsWith(prefix)) continue
      const ym = k.slice(prefix.length)
      if (ym < cutoffYm) { try { uni.removeStorageSync(k) } catch (e) {} }
    }
  } catch (e) {}
}

function schedulePersist() {
  if (_persistTimer || _disposed) return
  const ctxKey = getCtxKey()
  _persistTimer = setTimeout(() => {
    _persistTimer = null
    if (_disposed || ctxKey !== getCtxKey()) return
    try { persistSleepByMonth(sleepSessions.value) } catch (e) {}
  }, 2000)
}

function loadSleepFromStorage() {
  const all = []
  const prefix = getStoragePrefix()
  try {
    const d = currentDate.value
    const ym1 = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
    const prevD = new Date(d.getFullYear(), d.getMonth() - 1, 1)
    const ym0 = `${prevD.getFullYear()}-${pad(prevD.getMonth() + 1)}`
    const nextD = new Date(d.getFullYear(), d.getMonth() + 1, 1)
    const ym2 = `${nextD.getFullYear()}-${pad(nextD.getMonth() + 1)}`
    const targets = [ym0, ym1, ym2]

    const info = uni.getStorageInfoSync()
    const keys = (info && info.keys) || []
    for (const k of keys) {
      if (!k.startsWith(prefix)) continue
      const ym = k.slice(prefix.length)
      if (!targets.includes(ym)) continue
      try {
        const arr = uni.getStorageSync(k)
        if (Array.isArray(arr)) { for (const s of arr) if (s) all.push(s) }
      } catch (e) {}
    }
  } catch (e) {}
  return all
}

const emitSleepFullBackfill = () => {
  const now = Date.now()
  if (now - _lastBackfillEmitAt < BACKFILL_EMIT_THROTTLE) return
  _lastBackfillEmitAt = now
  try { uni.$emit('request-sleep-history-sync') } catch (e) {}
}

const fetchFromCloud = async (start, end, token) => {
  const ctxKey = getCtxKey()
  const isStale = () => _disposed || !_visible || ctxKey !== getCtxKey() || (token > 0 && token !== _fetchToken)
  const info = uni.getStorageSync('userInfo') || {}
  const userId = info._id || 'anonymous'
  const profileId = info.activeProfileId || ''
  const firmwareMac = String(
    info.boundDeviceMac || uni.getStorageSync('firmwareMac') || ''
  ).toUpperCase()

  if (!userId || userId === 'anonymous' || !profileId || !firmwareMac) return
  setQueryUserId(userId)

  try {
    const histories = await fetchSleepHistory(start, end, userId, firmwareMac, profileId)
    if (isStale()) return
    if (!Array.isArray(histories)) return

    const seen = new Set()
    const unique = histories.filter(h => {
      if (!h) return false
      const key = h.sessionId || h._id
      if (!key) return true
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })

    const map = new Map()
    for (const s of sleepSessions.value.filter(s => Number(s.endTs) < start || Number(s.startTs) > end)) {
      const k = s.sessionId || s._id || `${s.startTs}_${s.endTs}`
      if (k) map.set(k, s)
    }
    for (const s of unique) {
      const k = s.sessionId || s._id || `${s.startTs}_${s.endTs}`
      if (k) map.set(k, s)
    }
    sleepSessions.value = Array.from(map.values())
    schedulePersist()
  } catch (e) { console.warn('[AIM sleep query]', e.message || e) }
}

const fullSyncRecentSleep = async (force = false) => {
  const now = Date.now()
  if (!force && now - _lastFullSyncAt < SLEEP_FULL_SYNC_MIN_INTERVAL) return
  _lastFullSyncAt = now
  const start = now - SLEEP_FULL_SYNC_DAYS * 24 * 3600 * 1000
  const end = now + 24 * 3600 * 1000
  await fetchFromCloud(start, end, 0)
  schedulePersist()
}

const loadData = async (force = false) => {
  if (_disposed || !_visible) return
  ++_hrFetchToken
  if (_hrRetryTimer) { clearTimeout(_hrRetryTimer); _hrRetryTimer = null }
  hrMetrics.value = { avg: '--', min: '--' }
  const range = getCurrentRange()
  const ctxKey = getCtxKey()
  const key = `${ctxKey}|${period.value}|${currentDate.value.getTime()}|${range.start}`
  if (!force && key === _lastLoadKey) return
  _lastLoadKey = key
  const myToken = ++_fetchToken

  const pullStart = range.start - SLEEP_PULL_BUFFER_BEFORE_MS
  const pullEnd = range.end + SLEEP_PULL_BUFFER_AFTER_MS

  sleepSessions.value = sleepSessions.value.filter(s => {
    const endTs = Number(s.endTs) || 0
    if (!endTs) return false
    return endTs >= pullStart && endTs <= pullEnd
  })

  const seed = loadSleepFromStorage()
  if (seed.length) {
    const map = new Map()
    for (const s of sleepSessions.value) {
      const k = s.sessionId || s._id || `${s.startTs}_${s.endTs}`
      if (k) map.set(k, s)
    }
    for (const s of seed) {
      const endTs = Number(s.endTs) || 0
      if (!endTs || endTs < pullStart || endTs > pullEnd) continue
      const k = s.sessionId || s._id || `${s.startTs}_${s.endTs}`
      if (k && !map.has(k)) map.set(k, s)
    }
    sleepSessions.value = Array.from(map.values())
  }

  const repairKey=`${ctxKey}|${pullStart}|${pullEnd}`
  if(Date.now()-(sleepRepairAt.get(repairKey)||0)>60000){
    try{
      const user=uni.getStorageSync('userInfo')||{}
      const uid=user._id||user.userId||'anonymous'
      setSleepSyncUserId(uid)
      const repaired=await repairSleepFromRaw(pullStart,pullEnd)
      if(_disposed||!_visible||myToken!==_fetchToken||ctxKey!==getCtxKey())return
      if(repaired.code===0)sleepRepairAt.set(repairKey,Date.now())

    }catch(e){}
  }
  await fetchFromCloud(pullStart, pullEnd, myToken)
  if (_disposed || !_visible || myToken !== _fetchToken || ctxKey !== getCtxKey()) return

  if (period.value === 'day') {

    await fetchSleepHrData()
  }
  else hrMetrics.value = { avg: '--', min: '--' }

}

const handleSleepSyncDone = () => {
  if (_disposed || !_visible) return
  const now = Date.now()
  if (now - _lastSyncRefreshAt < SYNC_REFRESH_THROTTLE) return
  _lastSyncRefreshAt = now
  _lastLoadKey = ''
  loadData(true).catch(() => {})
}

onMounted(() => {
  uni.$off('sleep-sync-done', handleSleepSyncDone)
  uni.$on('sleep-sync-done', handleSleepSyncDone)
  uni.$on('hr-sync-done', handleSleepSyncDone)
})

onShow(() => {
  _visible = true
  const ctxKey = getCtxKey()
  if (_lastContextKey !== ctxKey) {
    ++_fetchToken
    ++_hrFetchToken
    if (_persistTimer) { clearTimeout(_persistTimer); _persistTimer = null }
    _lastLoadKey = ''
    _lastFullSyncAt = 0
    _lastBackfillEmitAt = 0
    sleepSessions.value = []
    hrMetrics.value = { avg: '--', min: '--' }
  }
  _lastContextKey = ctxKey
  loadData(true).catch(() => {})
  fullSyncRecentSleep().catch(() => {})
  // Only page entry requests device history. Cloud refreshes never request it.
  if (getCurrentRange().end >= Date.now() - 24 * 3600 * 1000) emitSleepFullBackfill()
})

onHide(() => {
  _visible = false
  ++_fetchToken
  ++_hrFetchToken
  if (_hrRetryTimer) { clearTimeout(_hrRetryTimer); _hrRetryTimer = null }
})

function cleanup() {
  _disposed = true
  _visible = false
  ++_fetchToken
  ++_hrFetchToken
  uni.$off('sleep-sync-done', handleSleepSyncDone)
  uni.$off('hr-sync-done', handleSleepSyncDone)
  if (_persistTimer) { clearTimeout(_persistTimer); _persistTimer = null }
  if (_hrRetryTimer) { clearTimeout(_hrRetryTimer); _hrRetryTimer = null }
}
onUnload(cleanup)
onUnmounted(cleanup)

const switchPeriod = (p) => {
  if (period.value === p) return
  period.value = p
  currentDate.value = new Date()
  loadData(true).catch(() => {})
}

const onDateChange = (e) => {
  const raw = e && e.detail ? e.detail.value : ''
  const parts = String(raw).split('-').map(Number)
  if (parts.length === 3 && parts.every(n => Number.isFinite(n))) {
    const [y, m, d] = parts
    currentDate.value = new Date(y, m - 1, d)
  } else {
    currentDate.value = new Date(raw)
  }
  loadData(true).catch(() => {})
}

const prevDate = () => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') d.setDate(d.getDate() - 1)
  else if (period.value === 'week') d.setDate(d.getDate() - 7)
  else if (period.value === 'month') { d.setDate(1); d.setMonth(d.getMonth() - 1) }
  currentDate.value = d
  loadData(true).catch(() => {})
}

const nextDate = () => {
  const d = new Date(currentDate.value)
  if (period.value === 'day') d.setDate(d.getDate() + 1)
  else if (period.value === 'week') d.setDate(d.getDate() + 7)
  else if (period.value === 'month') { d.setDate(1); d.setMonth(d.getMonth() + 1) }
  if (d > new Date()) return
  currentDate.value = d
  loadData(true).catch(() => {})
}

const goBack = () => uni.navigateBack()
const shareData = () => uni.showToast({ title: '分享功能待开发', icon: 'none' })
</script>
<style scoped lang="scss">
.sync-records { margin: 20rpx 0; padding: 18rpx; border-radius: 12rpx; background: rgba(255,255,255,0.05); font-size: 22rpx; color: #c9c4d4; line-height: 1.7; }
.retry-records { color: #70e4b2; margin-top: 12rpx; }
.sleep-page { position: relative; width: 100%; height: 100vh; overflow: hidden; background-color: #000; display: flex; flex-direction: column; }
.sky-bg { position: absolute; top: 0; left: 0; width: 100%; height: 400rpx; z-index: 0; overflow: hidden; }
.bg-image { width: 100%; height: 100%; position: absolute; top: 0; left: 0; }
.bg-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: linear-gradient(180deg, rgba(0,0,0,0.2) 0%, rgba(0,0,0,0.9) 80%, #000 100%); z-index: 1; }
.nav-bar { position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; margin-top: env(safe-area-inset-top); }
.nav-left, .nav-right { width: 80rpx; height: 80rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { font-size: 34rpx; font-weight: 600; color: #fff; }
.control-bar { position: relative; z-index: 2; padding: 0 12rpx; margin-top: 12rpx; display: flex; justify-content: space-between; align-items: center; }
.period-switch { display: flex; align-items: center; background: rgba(255,255,255,0.1); border-radius: 32rpx; padding: 2rpx; gap: 2rpx; }
.period-switch text { font-size: 24rpx; color: rgba(255,255,255,0.7); padding: 6rpx 20rpx; border-radius: 32rpx; }
.period-switch text.active { background: rgba(255,255,255,0.25); color: #fff; font-weight: 600; }
.date-picker-row { display: flex; align-items: center; gap: 8rpx; }
.date-arrow { width: 44rpx; height: 44rpx; border-radius: 22rpx; background: rgba(255,255,255,0.15); display: flex; align-items: center; justify-content: center; }
.date-range-text { font-size: 24rpx; color: #fff; padding: 0 8rpx; }
.content-scroll { position: relative; z-index: 2; flex: 1; height: 0; padding: 0 24rpx; margin-top: 20rpx; box-sizing: border-box; }
.card { background: rgba(30, 30, 35, 0.85); border-radius: 24rpx; padding: 30rpx 24rpx; margin-bottom: 24rpx; border: 1rpx solid rgba(255,255,255,0.08); }
.dual-cards { display: flex; gap: 20rpx; margin-bottom: 30rpx; }
.mini-card { flex: 1; background: rgba(255,255,255,0.05); border-radius: 16rpx; padding: 24rpx 0; display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
.mini-value { font-size: 32rpx; font-weight: 700; color: #fff; }
.mini-label { font-size: 22rpx; color: rgba(255,255,255,0.6); }
.stage-chart-header { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 20rpx; }
.stage-chart-title { font-size: 28rpx; font-weight: 600; color: #fff; }
.stage-chart-time { font-size: 22rpx; color: rgba(255,255,255,0.6); }
.stage-chart-area { position: relative; height: 80rpx; background: rgba(255,255,255,0.05); border-radius: 8rpx; overflow: visible; margin-bottom: 40rpx; }
.chart-bars { display: flex; width: 100%; height: 100%; }
.bar-segment { height: 100%; transition: flex 0.3s; }
.no-data { position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.no-data-text { font-size: 22rpx; color: rgba(255,255,255,0.4); }
.x-axis-labels { position: absolute; bottom: -30rpx; left: 0; width: 100%; height: 20rpx; }
.x-axis-labels text { position: absolute; transform: translateX(-50%); font-size: 18rpx; color: rgba(255,255,255,0.5); white-space: nowrap; }
.legend-row { display: flex; justify-content: space-around; align-items: center; margin-top: 10rpx; }
.legend-item { display: flex; align-items: center; gap: 8rpx; }
.legend-color { width: 16rpx; height: 16rpx; border-radius: 4rpx; }
.legend-text { font-size: 22rpx; color: rgba(255,255,255,0.7); }
.note { font-size: 20rpx; color: rgba(255,255,255,0.4); margin-top: 20rpx; display: block; text-align: center; }
.dist-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20rpx; }
.card-title { font-size: 30rpx; font-weight: 600; color: #fff; }
.ideal-legend { display: flex; align-items: center; gap: 8rpx; }
.ideal-box { width: 24rpx; height: 16rpx; background: rgba(255,255,255,0.2); border-radius: 4rpx; }
.ideal-text { font-size: 20rpx; color: rgba(255,255,255,0.5); }
.dist-list { display: flex; flex-direction: column; gap: 20rpx; }
.dist-row { display: flex; align-items: center; gap: 16rpx; }
.dist-name { width: 100rpx; font-size: 24rpx; color: rgba(255,255,255,0.8); }
.dist-bar { flex: 1; height: 16rpx; position: relative; }
.bar-bg { width: 100%; height: 100%; background: rgba(255,255,255,0.1); border-radius: 8rpx; }
.bar-indicator { position: absolute; top: -4rpx; width: 8rpx; height: 24rpx; background: #fff; border-radius: 4rpx; box-shadow: 0 0 8rpx rgba(255,255,255,0.8); }
.dist-min { width: 120rpx; text-align: right; font-size: 24rpx; color: #fff; }
.profile-list { display: flex; flex-direction: column; }
.profile-item-custom { display: flex; justify-content: space-between; padding: 24rpx 0; border-bottom: 1rpx solid rgba(255,255,255,0.05); position: relative; }
.profile-item-custom:last-child { border-bottom: none; }
.profile-label-custom { font-size: 26rpx; color: rgba(255,255,255,0.7); }
.profile-value-custom { font-size: 26rpx; font-weight: 600; color: #fff; }
.placeholder-line { display: none; }
.main-value-custom { font-size: 48rpx; font-weight: 700; color: #fff; display: block; margin: 10rpx 0 24rpx; }
.dual-black { display: flex; gap: 20rpx; }
.black-card { flex: 1; background: rgba(0,0,0,0.5); border-radius: 16rpx; padding: 20rpx; display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
.black-value { font-size: 26rpx; font-weight: 600; color: #fff; }
.black-label { font-size: 20rpx; color: rgba(255,255,255,0.5); }
.nap-card { display: flex; flex-direction: column; align-items: center; padding: 40rpx 24rpx; }
.nap-area { width: 120rpx; height: 120rpx; background: rgba(255,255,255,0.05); border-radius: 50%; display: flex; align-items: center; justify-content: center; position: relative; margin: 30rpx 0; }
.nap-person { width: 40rpx; height: 60rpx; position: relative; transform: rotate(-90deg); }
.head { width: 20rpx; height: 20rpx; background: #fff; border-radius: 50%; position: absolute; top: 0; left: 10rpx; }
.body { width: 10rpx; height: 30rpx; background: #fff; border-radius: 5rpx; position: absolute; top: 20rpx; left: 15rpx; }
.arm { width: 20rpx; height: 8rpx; background: #fff; border-radius: 4rpx; position: absolute; top: 25rpx; left: 0; }
.nap-zzz { position: absolute; top: 10rpx; right: 10rpx; font-size: 24rpx; color: #fff; font-weight: bold; font-style: italic; opacity: 0.7; }
.nap-no { font-size: 24rpx; color: rgba(255,255,255,0.5); }

.title-row { margin-bottom: 10rpx; }
.main-value { font-size: 56rpx; font-weight: 700; color: #fff; display: block; }
.sub-dash { font-size: 24rpx; color: rgba(255,255,255,0.6); margin-bottom: 30rpx; display: block; }
.bar-chart { display: flex; justify-content: space-between; align-items: flex-end; height: 300rpx; margin-bottom: 20rpx; padding-top: 20rpx; }
.bar-chart-month { height: 240rpx; }
.bar-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; gap: 10rpx; }
.bar-wrap { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.bar-stack { width: 24rpx; display: flex; flex-direction: column-reverse; justify-content: flex-start; height: 100%; border-radius: 12rpx; overflow: hidden; }
.bar-seg { width: 100%; transition: height 0.3s; }
.bar-deep { background: #7C3AED; }
.bar-light { background: #B08BEB; }
.bar-rem { background: #A855F7; }
.bar-awake { background: #FFFFFF; }
.bar-label { font-size: 22rpx; color: rgba(255,255,255,0.7); }
.bar-label-tiny { font-size: 18rpx; transform: scale(0.9); }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20rpx; margin-top: 30rpx; }
.grid-cell { background: rgba(255,255,255,0.05); border-radius: 16rpx; padding: 20rpx; display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
.grid-value { font-size: 30rpx; font-weight: 700; color: #fff; }
.grid-label { font-size: 22rpx; color: rgba(255,255,255,0.6); }
.debt-chart { display: flex; justify-content: space-between; align-items: center; height: 300rpx; margin-top: 30rpx; margin-bottom: 20rpx; }
.debt-chart-month { height: 200rpx; }
.debt-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; }
.debt-half-up { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.debt-half-down { flex: 1; width: 100%; display: flex; align-items: flex-start; justify-content: center; }
.debt-bar-up { width: 20rpx; background: #00E5FF; border-radius: 10rpx 10rpx 0 0; transition: height 0.3s; }
.debt-bar-down { width: 20rpx; background: #FF4D4F; border-radius: 0 0 10rpx 10rpx; transition: height 0.3s; }
.debt-zero-line { width: 100%; height: 2rpx; background: rgba(255,255,255,0.2); }
.legend-row-custom { display: flex; justify-content: center; gap: 40rpx; margin-bottom: 20rpx; }
.legend-item-custom { display: flex; align-items: center; gap: 10rpx; }
.legend-color-blue { width: 16rpx; height: 16rpx; border-radius: 50%; background: #00E5FF; }
.legend-color-yellow { width: 16rpx; height: 16rpx; border-radius: 50%; background: #FACC15; }
.legend-text-custom { font-size: 22rpx; color: rgba(255,255,255,0.7); }
.regularity-chart { display: flex; height: 300rpx; margin-bottom: 30rpx; }
.reg-y-axis { width: 60rpx; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-end; padding-right: 10rpx; }
.y-axis-label { font-size: 18rpx; color: rgba(255,255,255,0.5); transform: translateY(-50%); }
.reg-plot { flex: 1; position: relative; }
.reg-grid { position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between; }
.grid-line { width: 100%; height: 1rpx; background: rgba(255,255,255,0.1); }
.reg-x-axis { position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: flex; justify-content: space-around; }
.reg-col { height: 100%; position: relative; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
.reg-dot { position: absolute; width: 12rpx; height: 12rpx; border-radius: 50%; transform: translateY(50%); z-index: 2; }
.reg-dot-blue { background: #00E5FF; box-shadow: 0 0 8rpx #00E5FF; }
.reg-dot-yellow { background: #FACC15; box-shadow: 0 0 8rpx #FACC15; }
.reg-label { position: absolute; bottom: -30rpx; font-size: 20rpx; color: rgba(255,255,255,0.6); }
.footer-note { display: flex; flex-direction: column; align-items: center; gap: 8rpx; padding: 40rpx 0 60rpx; }
.footer-note text { font-size: 18rpx; color: rgba(255,255,255,0.4); }
</style>