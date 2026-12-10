<template>
  <view class="history-page">
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <view class="nav-center">
        <text class="nav-title">所有运动</text>
        <view class="sort-icon" @click="toggleSort">
          <uni-icons type="updown" size="18" color="#ffffff" />
        </view>
      </view>
      <view class="nav-right"></view>
    </view>

    <view class="sort-hint" v-if="records.length > 0">
      <text class="hint-text">{{ sortAsc ? '时间：正序' : '时间：倒序' }}</text>
    </view>

    <view v-if="records.length === 0" class="empty-state">
      <view class="illustration">
        <view class="circle-bg"></view>
        <view class="card card-1"></view>
        <view class="card card-2"></view>
        <view class="card card-3"></view>
        <view class="dot dot-1"></view>
        <view class="dot dot-2"></view>
        <view class="dot dot-3"></view>
        <view class="dot dot-4"></view>
      </view>
      <text class="empty-text">暂无运动记录</text>
    </view>

    <scroll-view v-else class="record-list" scroll-y :show-scrollbar="false">
      <view class="record-item" v-for="(record, idx) in sortedRecords" :key="idx">
        <view class="record-header">
          <view class="header-left">
            <text class="record-type">{{ record.sport || '未知运动' }}</text>
            <view class="mode-tag" :class="record.mode">
              <text class="mode-tag-text">{{ record.mode === 'indoor' ? '居家' : 'GPS' }}</text>
            </view>
          </view>
          <text class="record-date">{{ formatDate(record.startAt || record.endAt) }}</text>
        </view>

        <view class="record-stats">
          <view class="stat-block">
            <text class="stat-value">{{ formatDistance(record.distance) }}</text>
            <text class="stat-unit">公里</text>
          </view>
          <view class="stat-block">
            <text class="stat-value">{{ formatDuration(record.duration) }}</text>
            <text class="stat-unit">时长</text>
          </view>
          <view class="stat-block">
            <text class="stat-value">{{ Math.round(record.calories || 0) }}</text>
            <text class="stat-unit">千卡</text>
          </view>
        </view>

        <view class="record-footer">
          <view class="footer-item">
            <uni-icons type="person-filled" size="14" color="rgba(255,255,255,0.5)" />
            <text class="footer-text">{{ record.steps || 0 }} 步</text>
          </view>
          <view class="footer-item">
            <uni-icons type="heart-filled" size="14" color="#ff4d6d" />
            <text class="footer-text">
              {{ record.hrAvg || '--' }}
              <text v-if="record.hrMax" style="color:rgba(255,255,255,0.4);">
                ({{ record.hrMin }}~{{ record.hrMax }})
              </text>
              bpm
            </text>
          </view>
        </view>
      </view>
      <view style="height: 60rpx;"></view>
    </scroll-view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { setUserId as setSportHistoryUserId, fetchRemoteSportRecords } from '@/utils/cloudSportHistorySync.js'

const records = ref([])
const sortAsc = ref(false)

function getStorageKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = (uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return `sport_records_${uid}_${pid}_${mac}`
}

const normalize = (r) => {
  return {
    sessionId: r.sessionId || '',
    localSessionId: r.localSessionId || '',
    sport: r.sport || r.type || '未知运动',
    sportCode: Number(r.sportCode) || 0,
    mode: r.mode || 'gps',
    distance: Number(r.distance) || 0,
    duration: Number(r.duration) || 0,
    calories: Number(r.calories) || 0,
    steps: Number(r.steps) || 0,
    hrAvg: Number(r.hrAvg) || 0,
    hrMax: Number(r.hrMax) || 0,
    hrMin: Number(r.hrMin) || 0,
    startAt: Number(r.startAt) || Number(r.endAt) || 0,
    endAt: Number(r.endAt) || Number(r.startAt) || 0
  }
}

// ★ 修复：按 startAt ± 30s + sportCode 时间窗去重，不依赖 sessionId
function mergeLocalAndCloud(local, remote) {
  const merged = []
  const WINDOW_MS = 30000

  const addOrMerge = (raw) => {
    const n = normalize(raw)
    for (const item of merged) {
      if (Math.abs(item.startAt - n.startAt) < WINDOW_MS && item.sportCode === n.sportCode) {
        // 合并：优先保留较大的值（本地和云端可能各有不全）
        if (n.duration > item.duration) item.duration = n.duration
        if (n.steps > item.steps) item.steps = n.steps
        if (n.distance > item.distance) item.distance = n.distance
        if (n.calories > item.calories) item.calories = n.calories
        if (n.hrAvg > item.hrAvg) item.hrAvg = n.hrAvg
        if (n.hrMax > item.hrMax) item.hrMax = n.hrMax
        if (n.hrMin > 0 && (item.hrMin === 0 || n.hrMin < item.hrMin)) item.hrMin = n.hrMin
        // 保留设备 sessionId
        if (n.sessionId && n.sessionId.startsWith('sp5C_') && !item.sessionId.startsWith('sp5C_')) {
          item.localSessionId = item.localSessionId || item.sessionId
          item.sessionId = n.sessionId
        }
        if (n.localSessionId && !item.localSessionId) item.localSessionId = n.localSessionId
        return
      }
    }
    merged.push(n)
  }

  for (const r of local) addOrMerge(r)
  for (const r of remote) addOrMerge(r)
  return merged
}

// ★ 抽出加载逻辑，方便后续刷新
const loadAll = async () => {
  const uid = uni.getStorageSync('userInfo')?._id || 'anonymous'
  setSportHistoryUserId(uid)

  const local = uni.getStorageSync(getStorageKey())
  records.value = Array.isArray(local) ? local : []

  try {
    const remote = await fetchRemoteSportRecords(200)
    if (remote && remote.length) {
      records.value = mergeLocalAndCloud(records.value, remote)
    }
  } catch (e) {}
}

// ★ 新增：监听同步完成，自动刷新
const onSportSynced = () => {
  loadAll()
}

onMounted(() => {
  uni.$on('sport-records-synced', onSportSynced)
  loadAll()
})

onUnmounted(() => {
  uni.$off('sport-records-synced', onSportSynced)
})

const sortedRecords = computed(() => {
  return [...records.value].sort((a, b) => {
    return sortAsc.value ? a.startAt - b.startAt : b.startAt - a.startAt
  })
})

const toggleSort = () => { sortAsc.value = !sortAsc.value }

const formatDuration = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  if (h > 0) return `${h}小时${m}分${ss}秒`
  if (m > 0) return `${m}分${ss}秒`
  return `${ss}秒`
}
const formatDistance = (km) => (Number(km) || 0).toFixed(2)
const formatDate = (ts) => {
  const n = Number(ts)
  if (!n || Number.isNaN(n)) return ''
  const d = new Date(n)
  const now = new Date()
  const pad = (x) => String(x).padStart(2, '0')
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  if (sameDay(d, now)) return `今天 ${hhmm}`
  const yest = new Date(now)
  yest.setDate(now.getDate() - 1)
  if (sameDay(d, yest)) return `昨天 ${hhmm}`
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm}`
}

const goBack = () => uni.navigateBack()
</script>

<style scoped lang="scss">
.history-page {
  position: relative;
  width: 100%;
  min-height: 100vh;
  background-color: #000000;
  display: flex;
  flex-direction: column;
}

.nav-bar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24rpx;
  height: 88rpx;
  margin-top: env(safe-area-inset-top);
}
.nav-left, .nav-right { width: 70rpx; height: 70rpx; display: flex; align-items: center; justify-content: center; }
.nav-center { flex: 1; display: flex; align-items: center; justify-content: center; position: relative; }
.nav-title { font-size: 32rpx; font-weight: 500; color: #ffffff; }
.sort-icon { position: absolute; right: -40rpx; width: 40rpx; height: 40rpx; display: flex; align-items: center; justify-content: center; }

.sort-hint { padding: 0 32rpx 12rpx; }
.hint-text { font-size: 22rpx; color: rgba(255, 255, 255, 0.4); }

.empty-state { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.illustration { position: relative; width: 380rpx; height: 380rpx; display: flex; align-items: center; justify-content: center; }
.circle-bg { position: absolute; width: 360rpx; height: 360rpx; border-radius: 50%; background: rgba(102, 102, 102, 0.25); }
.card { position: absolute; width: 150rpx; height: 210rpx; background: #ffffff; border-radius: 16rpx; box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.15); }
.card-1 { transform: rotate(-15deg) translateX(-50rpx); z-index: 1; }
.card-2 { transform: rotate(0deg); z-index: 2; }
.card-3 { transform: rotate(15deg) translateX(50rpx); z-index: 1; }
.dot { position: absolute; width: 12rpx; height: 12rpx; background: #ffffff; border-radius: 50%; opacity: 0.7; }
.dot-1 { top: 30rpx; left: 60rpx; }
.dot-2 { top: 80rpx; right: 40rpx; }
.dot-3 { bottom: 60rpx; left: 30rpx; }
.dot-4 { bottom: 30rpx; right: 70rpx; }
.empty-text { margin-top: 40rpx; font-size: 26rpx; color: rgba(255, 255, 255, 0.5); }

.record-list { flex: 1; padding: 0 24rpx; margin-top: 8rpx; }
.record-item { background: #1C1C1E; border-radius: 24rpx; padding: 28rpx 24rpx; margin-bottom: 16rpx; }

.record-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 24rpx; }
.header-left { display: flex; align-items: center; gap: 16rpx; }
.record-type { font-size: 32rpx; font-weight: 700; color: #ffffff; }
.mode-tag { padding: 4rpx 14rpx; border-radius: 12rpx; }
.mode-tag.gps { background: rgba(0, 200, 83, 0.15); }
.mode-tag.indoor { background: rgba(255, 165, 0, 0.15); }
.mode-tag-text { font-size: 20rpx; color: #00C853; }
.mode-tag.indoor .mode-tag-text { color: #ffa500; }
.record-date { font-size: 24rpx; color: rgba(255, 255, 255, 0.5); }

.record-stats { display: flex; justify-content: space-between; margin-bottom: 20rpx; }
.stat-block { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4rpx; }
.stat-value { font-size: 36rpx; font-weight: 700; color: #ffffff; line-height: 1.1; }
.stat-unit { font-size: 20rpx; color: rgba(255, 255, 255, 0.4); }

.record-footer {
  display: flex; gap: 32rpx;
  padding-top: 20rpx;
  border-top: 1rpx solid rgba(255, 255, 255, 0.06);
}
.footer-item { display: flex; align-items: center; gap: 8rpx; }
.footer-text { font-size: 24rpx; color: rgba(255, 255, 255, 0.6); }
</style>