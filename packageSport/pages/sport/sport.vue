<template>
  <view class="sport-page">
    <view class="top-panel">
      <view class="status-bar"></view>

      <view class="nav-bar">
        <view class="nav-left" @click="goBack">
          <uni-icons type="arrowleft" size="24" color="#ffffff" />
        </view>
        <text class="nav-title">运动</text>
        <view class="nav-right" @click="openSettings">
          <uni-icons type="gear" size="24" color="#ffffff" />
        </view>
      </view>

      <view class="history-entry" @click="goHistory">
        <text class="history-text">查看运动记录</text>
        <uni-icons type="right" size="16" color="rgba(255,255,255,0.6)" />
      </view>

      <view class="history-entry" @click="goVo2max">
        <text class="history-text">最大摄氧量测试</text>
        <uni-icons type="right" size="16" color="rgba(255,255,255,0.6)" />
      </view>

      <view class="ble-banner" v-if="isSporting && !bleAlive">
        <uni-icons type="info" size="16" color="#ff4d4d" />
        <text class="ble-banner-text">运动数据中断，正在等待手环数据…</text>
      </view>

      <view class="recover-banner" v-if="recovering">
        <text class="recover-text">正在恢复上次运动...</text>
      </view>

      <view class="recover-banner" v-if="isStarting">
        <text class="recover-text">正在准备运动，等待手环确认…</text>
      </view>

      <view class="stream-note" v-if="isSporting && !isPaused && liveSteps === 0 && elapsedSec >= 20">
        <text>手环当前报告0步，收到计步更新后将自动显示。</text>
      </view>
      <view class="stream-note" v-if="isSporting && fallbackRecording">
        <text>手环运动模式未确认，正在记录实时测量数据。</text>
      </view>

      <view class="stats-row" v-if="!isSporting">
        <view class="stat-item">
          <text class="stat-value">-- 分钟</text>
          <text class="stat-label">总时长</text>
        </view>
        <view class="stat-item">
          <text class="stat-value">0</text>
          <text class="stat-label">总次数</text>
        </view>
      </view>

      <view class="stats-row" v-else>
        <view class="stat-item">
          <text class="stat-value">{{ formatDuration(elapsedSec) }}</text>
          <text class="stat-label">{{ isPaused ? '已暂停' : '时长' }}</text>
        </view>
        <view class="stat-item">
          <text class="stat-value">{{ liveDistance.toFixed(2) }}</text>
          <text class="stat-label">公里</text>
        </view>
        <view class="stat-item">
          <text class="stat-value">{{ liveSteps }}</text>
          <text class="stat-label">步数</text>
        </view>
        <view class="stat-item">
          <text class="stat-value" :class="{ 'hr-pulse': liveHr > 0 }">{{ liveHr || '--' }}</text>
          <text class="stat-label">心率</text>
        </view>
      </view>

      <view class="sport-tabs" v-if="!isSporting">
        <text
          v-for="tab in sportTypes"
          :key="tab"
          class="tab-item"
          :class="{ active: currentSport === tab }"
          @click="switchSport(tab)"
        >
          {{ tab }}
        </text>
      </view>
    </view>

    <view class="map-area">
      <template v-if="sportMode === 'gps'">
        <map
          id="sportMap"
          class="map-view"
          :latitude="latitude"
          :longitude="longitude"
          :scale="16"
          :show-location="true"
          :enable-zoom="true"
          :enable-scroll="true"
          :polyline="polyline"
        ></map>

        <view class="gps-badge">
          <view class="gps-signal">
            <view class="signal-bar"></view>
            <view class="signal-bar"></view>
            <view class="signal-bar"></view>
          </view>
          <text class="gps-text">{{ gpsStatus }}</text>
        </view>
      </template>

      <template v-else>
        <view class="indoor-bg">
          <view class="indoor-floor"></view>
          <view class="indoor-track">
            <view class="track-line"></view>
            <view class="track-line"></view>
            <view class="track-line"></view>
          </view>
          <view class="indoor-content">
            <view class="indoor-icon">
              <uni-icons :type="isSporting ? 'pulldown' : 'home-filled'" size="80" color="rgba(0, 200, 83, 0.6)" />
            </view>
            <text class="indoor-title">{{ isSporting ? (isPaused ? '已暂停' : '运动进行中') : '居家运动模式' }}</text>
            <text class="indoor-hint">
              {{ isSporting ? `${liveHr || '--'} bpm · ${liveSteps} 步` : '请佩戴好手环后开始运动' }}
            </text>
          </view>
        </view>
      </template>

      <view class="live-overlay" v-if="isSporting">
        <view class="live-row">
          <text class="live-label">当前项目</text>
          <text class="live-value">{{ currentSport }}</text>
        </view>
        <view class="live-row">
          <text class="live-label">实时心率</text>
          <text class="live-value hr-text">{{ liveHr || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">平均心率</text>
          <text class="live-value">{{ hrAvg || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">最高 / 最低</text>
          <text class="live-value">{{ hrMax || '--' }} / {{ hrMin || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">总步数</text>
          <text class="live-value">{{ liveSteps }} 步</text>
        </view>
        <view class="live-row">
          <text class="live-label">热量</text>
          <text class="live-value">{{ liveCalories.toFixed(2) }} kcal</text>
        </view>
      </view>

      <view class="operation-card" v-if="showGoal && !isSporting">
        <view class="goal-block">
          <view class="goal-title-row">
            <view class="adjust-btn" @click="decreaseGoal">
              <uni-icons type="left" size="20" color="rgba(255,255,255,0.6)" />
            </view>
            <text class="goal-title" @click="goGoalSetting">目标</text>
            <view class="adjust-btn" @click="increaseGoal">
              <uni-icons type="right" size="20" color="rgba(255,255,255,0.6)" />
            </view>
          </view>

          <text class="goal-number">{{ goalDistance.toFixed(2) }}</text>
          <view class="goal-divider"></view>
          <text class="goal-unit">公里</text>
        </view>

        <view class="mode-switch">
          <view class="mode-item" :class="{ active: sportMode === 'gps' }" @click="switchMode('gps')">
            <text class="mode-text" :class="{ active: sportMode === 'gps' }">GPS运动</text>
          </view>
          <view class="mode-divider"></view>
          <view class="mode-item" :class="{ active: sportMode === 'indoor' }" @click="switchMode('indoor')">
            <text class="mode-text" :class="{ active: sportMode === 'indoor' }">居家运动</text>
          </view>
        </view>
      </view>

      <view class="bottom-overlay">
        <view class="action-row">
          <view class="target-btn" @click="toggleGoal" v-if="!isSporting">
            <view class="target-icon-css">
              <view class="ring-outer"></view>
              <view class="ring-mid"></view>
              <view class="ring-center"></view>
              <view class="arrow-line"></view>
              <view class="arrow-head"></view>
            </view>
          </view>
          <view class="pause-btn" v-else @click="togglePause">
            <uni-icons :type="isPaused ? 'play' : 'pause'" size="28" color="#000000" />
          </view>

          <view class="go-btn" :class="{ 'stop-mode': isSporting }" @click="toggleSport">
            <text class="go-text" :class="{ 'stop-text': isSporting }">{{ isSporting ? 'STOP' : 'GO' }}</text>
          </view>

          <view class="run-btn" v-if="!isSporting">
            <view class="run-icon-animation">
              <uni-icons type="person-filled" size="26" color="#000000" />
            </view>
          </view>
          <view v-else class="target-btn-placeholder"></view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { callCloudFunction } from '@/utils/cloudCall.js'
import { ref, onMounted, onUnmounted } from 'vue'
import { onShow, onUnload } from '@dcloudio/uni-app'
import {
  summarizeSession, getSessionId, startSession, stopSession, setSessionStartAt,
  pauseSession, resumeSession, restoreSession, pushGpsPoint, markGaps
} from '@/utils/sportLive.js'
import { syncSportRecord } from '@/utils/cloudHistorySync.js'
import { reportError } from '@/utils/errorReport.js'
import { startExerciseMode, getBleState, setExercisePaused } from '@/utils/bleManager.js'
import { speak, stopVoice } from '@/utils/voice.js'
import {
  sendBle,
  buildPauseSportMode,
  buildResumeSportMode,
  buildStopSportMode,
  isBleConnected
} from '@/utils/bleShared.js'

const sportTypes = ['跑步', '骑行', '步行', '更多']
const SPORT_CODE_MAP = {
  '跑步': 0x00, '骑行': 0x01, '步行': 0x09,
  '羽毛球': 0x02, '足球': 0x03, '网球': 0x04, '瑜伽': 0x05,
  '冥想': 0x06, '跳舞': 0x07, '篮球': 0x08, '自由锻炼': 0x0A,
  '板球': 0x0B, '徒步': 0x0C, '健美操': 0x0D, '乒乓球': 0x0E,
  '跳绳': 0x0F, '仰卧起坐': 0x10, '排球': 0x11
}
const CODE_SPORT_MAP = Object.fromEntries(Object.entries(SPORT_CODE_MAP).map(([k,v])=>[v,k]))

const currentSport = ref('跑步')
const goalDistance = ref(5.00)
const showGoal = ref(false)
const sportMode = ref('gps')

const latitude = ref(39.909)
const longitude = ref(116.397)
const gpsStatus = ref('定位中')
const polyline = ref([])

const isSporting = ref(false)
const isStarting = ref(false)
const fallbackRecording = ref(false)
const isPaused = ref(false)
const bleAlive = ref(true)
const recovering = ref(false)
const elapsedSec = ref(0)
const liveSteps = ref(0)
const liveDistance = ref(0)
const liveCalories = ref(0)
const liveHr = ref(0)
const liveSpeed = ref(0)
const liveMets = ref(0)

const hrSamples = ref([])
const hrMax = ref(0)
const hrMin = ref(0)
const hrAvg = ref(0)

let durationTimer = null
let startedAt = 0
let pausedTotalMs = 0
let pauseStartAt = 0
let baselineDistance = 0
let locationTracking = false
let _pendingStartWaiter = null
let _recoverInfo = null
let _lastQueryAt = 0
let _lastGpsWriteAt = 0
let _sessionOwnedByThisPage = false
let _recoverInFlight = false
let _starting = false
let _pageDisposed = false

let _sportPollTimer = null
let _sportBaselineSteps = 0
let _sportBaselineCalories = 0

let _lastKmAnnounced = 0
let _lastTimeAnnouncedSec = 0
let _lastForceGpsAt = 0
let _lastSportFrameAt = 0
let _lastHrFrameAt = 0
let _lastHrSampleSec = 0

function getCtxKeys() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return {
    goalKey: `sport_goal_${uid}_${pid}_${mac}`,
    sportKey: `selected_sport_${uid}_${pid}_${mac}`,
    settingsKey: `sport_settings_${uid}_${pid}_${mac}`
  }
}

const isVoiceEnabled = () => {
  const settings = uni.getStorageSync(getCtxKeys().settingsKey) || {}
  return settings.voice !== false
}

const doSpeak = (text) => {
  if (isVoiceEnabled()) speak(text).catch(() => {})
}

const calcElapsedSec = () => {
  const now = Date.now()
  let total = now - startedAt
  let paused = pausedTotalMs
  if (isPaused.value && pauseStartAt > 0) paused += (now - pauseStartAt)
  return Math.max(0, Math.floor((total - paused) / 1000))
}

const pushHrSample = (h) => {
  const nowSec = Math.floor(Date.now() / 1000)
  if (nowSec === _lastHrSampleSec) return
  _lastHrSampleSec = nowSec
  hrSamples.value.push(h)
  if (hrSamples.value.length > 3600) hrSamples.value.shift()
  if (hrMax.value === 0 || h > hrMax.value) hrMax.value = h
  if (hrMin.value === 0 || h < hrMin.value) hrMin.value = h
  hrAvg.value = Math.round(hrSamples.value.reduce((a, b) => a + b, 0) / hrSamples.value.length)
}

// 接收管理器归一化的运动数据：18 优先，09 以本次会话增量兜底。
const handleRealtime = (data) => {
  if (!data || !isSporting.value || !['sport','sport-fallback'].includes(data.source) || isPaused.value) return
  if(typeof data.isSportMode==='boolean')fallbackRecording.value=!data.isSportMode
  if (!bleAlive.value) bleAlive.value = true

  if (data.hr != null) {
    const h = Number(data.hr)
    if (!Number.isNaN(h) && h > 0 && h <= 250) {
      _lastHrFrameAt = Date.now()
      liveHr.value = h
      pushHrSample(h)
    }
  }

  if (data.speed != null) liveSpeed.value = Number(data.speed) || 0
  if (data.mets != null) liveMets.value = Number(data.mets) || 0

  if (['sport','sport-fallback'].includes(data.source)) {
    _lastSportFrameAt = Date.now()
    if (data.sportSteps != null) liveSteps.value = Number(data.sportSteps) || 0
    if (data.sportCalories != null) liveCalories.value = Number(data.sportCalories) || 0
    if (data.sportDistance != null) {
      liveDistance.value = Number(data.sportDistance) || 0
      if (liveDistance.value >= _lastKmAnnounced + 1) {
        _lastKmAnnounced = Math.floor(liveDistance.value)
        doSpeak(`您已运动 ${_lastKmAnnounced} 公里`)
      }
    }
  }
}

const onSportStartOk = (info) => {
  if (_pendingStartWaiter) {
    _pendingStartWaiter.resolve({ ok: true, devStartTs: info.devStartTs })
    _pendingStartWaiter = null
  }
}
const onSportStartFailed = (info) => {
  if (_pendingStartWaiter) {
    _pendingStartWaiter.resolve({ ok: false, reason: info?.reason })
    _pendingStartWaiter = null
  }
}
const onSportAutoStopped = ({ reason }) => {
  if (!isSporting.value || _starting || _stopping) return
  performStop({ sendCommand: false, endReason: reason }).then(()=>{
    uni.showModal({title:'运动已结束',content:reason===2?'手环检测到长时间步数不足，已自动结束本次运动。':'手环已结束本次运动。',showCancel:false})
  }).catch(e=>reportError('sport.stop',e))
}
let _inactivePromptOpen = false
const onSportInactiveWarning = ({ level }) => {
  if (!isSporting.value || _starting || _stopping || _inactivePromptOpen) return
  _inactivePromptOpen = true
  uni.showModal({title:'是否结束运动',content:`手环提示运动已持续${level===2?20:10}分钟且步数不足80步，是否结束？`,confirmText:'结束运动',cancelText:'继续运动',
    success:r=>{if(r.confirm)performStop({sendCommand:true}).catch(e=>reportError('sport.stop',e))},complete:()=>{_inactivePromptOpen=false}})
}
const onSportStoppedExternal = ({ reason }) => {
  if (!isSporting.value || _starting || _stopping) return
  performStop({ sendCommand: false, endReason: reason }).catch(e=>reportError('sport.stop',e))
}
const onSportRestore = (info) => {
  _recoverInfo = info
  tryRecoverSport()
}
const onSportStatusOk = () => {}
const onBleAlive = () => { bleAlive.value = true }
const onBleLost = () => { bleAlive.value = false }

const startSportPoll = () => {
  if (_sportPollTimer) return
  _sportPollTimer = setInterval(() => {
    if (!isSporting.value) return
    const now = Date.now()
    if (_lastHrFrameAt && now - _lastHrFrameAt > 5000) { liveHr.value = 0 }
    if (_lastSportFrameAt && now - _lastSportFrameAt > 5000) bleAlive.value = false

    const sec = elapsedSec.value
    if (sec >= _lastTimeAnnouncedSec + 1800) {
      _lastTimeAnnouncedSec = Math.floor(sec / 1800) * 1800
      const mins = Math.floor(_lastTimeAnnouncedSec / 60)
      doSpeak(`您已运动 ${mins} 分钟`)
    }

    

    
  }, 1000)
}
const stopSportPoll = () => {
  if (_sportPollTimer) { clearInterval(_sportPollTimer); _sportPollTimer = null }
}

onMounted(() => {
  uni.$off('ble-realtime', handleRealtime)
  uni.$off('sport-start-ok', onSportStartOk)
  uni.$off('sport-start-failed', onSportStartFailed)
  uni.$off('sport-auto-stopped', onSportAutoStopped)
  uni.$off('sport-inactive-warning', onSportInactiveWarning)
  uni.$off('sport-stopped-external', onSportStoppedExternal)
  uni.$off('sport-status-ok', onSportStatusOk)
  uni.$off('sport-restore', onSportRestore)
  uni.$off('ble-connection-alive', onBleAlive)
  uni.$off('ble-connection-lost', onBleLost)

  uni.$on('ble-realtime', handleRealtime)
  uni.$on('sport-start-ok', onSportStartOk)
  uni.$on('sport-start-failed', onSportStartFailed)
  uni.$on('sport-auto-stopped', onSportAutoStopped)
  uni.$on('sport-inactive-warning', onSportInactiveWarning)
  uni.$on('sport-stopped-external', onSportStoppedExternal)
  uni.$on('sport-status-ok', onSportStatusOk)
  uni.$on('sport-restore', onSportRestore)
  uni.$on('ble-connection-alive', onBleAlive)
  uni.$on('ble-connection-lost', onBleLost)

  startSportPoll()
})

onUnload(() => {
  _pageDisposed = true
  uni.$off('ble-realtime', handleRealtime)
  uni.$off('sport-start-ok', onSportStartOk)
  uni.$off('sport-start-failed', onSportStartFailed)
  uni.$off('sport-auto-stopped', onSportAutoStopped)
  uni.$off('sport-inactive-warning', onSportInactiveWarning)
  uni.$off('sport-stopped-external', onSportStoppedExternal)
  uni.$off('sport-status-ok', onSportStatusOk)
  uni.$off('sport-restore', onSportRestore)
  uni.$off('ble-connection-alive', onBleAlive)
  uni.$off('ble-connection-lost', onBleLost)
  if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
  stopLocationTracking()
  stopSportPoll()
  stopVoice()
})

onUnmounted(() => {
  _pageDisposed = true
  uni.$off('ble-realtime', handleRealtime)
  uni.$off('sport-start-ok', onSportStartOk)
  uni.$off('sport-start-failed', onSportStartFailed)
  uni.$off('sport-auto-stopped', onSportAutoStopped)
  uni.$off('sport-inactive-warning', onSportInactiveWarning)
  uni.$off('sport-stopped-external', onSportStoppedExternal)
  uni.$off('sport-status-ok', onSportStatusOk)
  uni.$off('sport-restore', onSportRestore)
  uni.$off('ble-connection-alive', onBleAlive)
  uni.$off('ble-connection-lost', onBleLost)
  if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
  stopLocationTracking()
  stopSportPoll()
  stopVoice()

  if (isSporting.value) {
    try {
      uni.setStorageSync('sport_ui_state', {
        contextKey: getCtxKeys().sportKey,
        sessionId: getSessionId(),
        sportMode: sportMode.value,
        isSporting: true,
        isPaused: isPaused.value,
        currentSport: currentSport.value,
        startedAt,
        pausedTotalMs,
        pauseStartAt,
        liveSteps: liveSteps.value,
        liveDistance: liveDistance.value,
        liveCalories: liveCalories.value,
        liveHr: liveHr.value
      })
    } catch (e) {}
  } else {
    try { uni.removeStorageSync('sport_ui_state') } catch (e) {}
  }
})

onShow(() => {
  const keys = getCtxKeys()

  const savedSport = uni.getStorageSync(keys.sportKey)
  if (savedSport) currentSport.value = savedSport

  const savedGoal = uni.getStorageSync(keys.goalKey)
  if (savedGoal && savedGoal.mode === '距离') goalDistance.value = parseFloat(savedGoal.value) || 5.00

  const uiState = uni.getStorageSync('sport_ui_state')
  if (uiState && uiState.isSporting && uiState.contextKey === keys.sportKey &&
      uiState.sessionId && uiState.sessionId === getSessionId() && !isSporting.value) {
    isSporting.value = true
    isPaused.value = !!uiState.isPaused
    currentSport.value = uiState.currentSport || currentSport.value
    sportMode.value = uiState.sportMode === 'indoor' ? 'indoor' : 'gps'
    startedAt = uiState.startedAt || Date.now()
    pausedTotalMs = uiState.pausedTotalMs || 0
    pauseStartAt = uiState.pauseStartAt || 0
    liveSteps.value = uiState.liveSteps || 0
    liveDistance.value = uiState.liveDistance || 0
    liveCalories.value = uiState.liveCalories || 0
    liveHr.value = uiState.liveHr || 0

    elapsedSec.value = calcElapsedSec()
    durationTimer = setInterval(() => { elapsedSec.value = calcElapsedSec() }, 1000)
    if (sportMode.value === 'gps') startLocationTracking()
    uni.$emit('sport-started', { sport: currentSport.value, restored: true })
    return
  }

  if (!isSporting.value && sportMode.value === 'gps') {
    getCurrentLocation()
  }
})

async function tryRecoverSport() {
  if (!_recoverInfo || isSporting.value || _recoverInFlight) return
  _recoverInFlight = true
  recovering.value = true

  const info = _recoverInfo
  _recoverInfo = null

  const code = Number(info.mode) || 0
  const sportName = CODE_SPORT_MAP[code] || '自由锻炼'
  const devStartTs = Number(info.devStartTs) || Date.now()
  const paused = Number(info.status) === 2

  let sid = ''
  try {
    sid = await restoreSession({
      sessionId: `sp_restore_${devStartTs}_${Date.now()}`,
      sport: sportName, sportCode: code, devStartTs, paused
    }) || ''
  } catch (e) {
    reportError('sport.restore', e)
    recovering.value = false
    _recoverInFlight = false
    return
  }

  if (isSporting.value) {
    recovering.value = false
    _recoverInFlight = false
    return
  }

  currentSport.value = sportName
  isSporting.value = true
  isPaused.value = paused
  startedAt = devStartTs
  pausedTotalMs = 0
  pauseStartAt = paused ? Date.now() : 0
  liveSteps.value = 0
  liveDistance.value = 0
  liveCalories.value = 0
  liveHr.value = 0
  hrSamples.value = []
  hrMax.value = 0
  hrMin.value = 0
  hrAvg.value = 0
  polyline.value = []
  _lastSportFrameAt = 0
  _lastHrFrameAt = 0
  _lastHrSampleSec = 0

  // 恢复运动时，不覆盖本地的 live_sport_steps
  _sportBaselineSteps = Number(uni.getStorageSync('live_steps')) || 0
  _sportBaselineCalories = Number(uni.getStorageSync('live_calories')) || 0
  baselineDistance = Number(uni.getStorageSync('live_distance')) || 0

  elapsedSec.value = calcElapsedSec()
  durationTimer = setInterval(() => { elapsedSec.value = calcElapsedSec() }, 1000)

  if (sportMode.value === 'gps') startLocationTracking()

  if (sid) {
    try {
      const user = uni.getStorageSync('userInfo') || {}
      const ctx = {
        userId: user._id || 'anonymous',
        firmwareMac: (user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase(),
        profileId: user.activeProfileId || ''
      }
      if (ctx.userId !== 'anonymous' && ctx.firmwareMac && ctx.profileId) {
        const res = await callCloudFunction({
          name: 'getSportGpsPoints',
          data: { ...ctx, sessionId: sid, pageSize: 2000 }
        })
        const r = (res && res.result) || {}
        if (r.code === 0 && Array.isArray(r.data) && r.data.length) {
          polyline.value = [{
            points: r.data.map(p => ({ latitude: p.lat, longitude: p.lng })),
            color: '#00C853DD', width: 8, arrowLine: true,
            borderColor: '#00C853', borderWidth: 2
          }]
        }
      }
    } catch (e) {}
  }

  uni.$emit('sport-started', { sport: sportName, restored: true })
  uni.showToast({ title: `已恢复${sportName}运动`, icon: 'none' })

  setTimeout(() => {
    recovering.value = false
    _recoverInFlight = false
  }, 800)
}

const toggleSport = () => {
  if (_starting) return
  const task = isSporting.value ? stopSport() : startSport()
  Promise.resolve(task).catch(e => {
    reportError('sport.action', e)
    uni.showToast({ title: '操作未完成，请检查连接后重试', icon: 'none' })
  })
}

const startSport = async () => {
  if (_starting) return
  if (recovering.value || _recoverInFlight) {
    uni.showToast({ title: '正在恢复上次运动，请稍候', icon: 'none' })
    return
  }
  const connected = isBleConnected()
  if (!connected) {
    uni.showModal({
      title: '设备未连接',
      content: '请先连接手环，运动心率与步数仅使用本次运动数据。',
      confirmText: '去配对',
      cancelText: '取消',
      success: (res) => { if (res.confirm) uni.navigateTo({ url: '/pages/pair-device/pair-device' }) }
    })
    return
  }
  if (getSessionId() || getBleState().sportActive || getBleState().startingSport) {
    return uni.showToast({ title:'已有运动进行中，请先结束或恢复该记录', icon:'none' })
  }
  return doStartSport(false)
}

const doStartSport = async (offline) => {
  if (_starting) return
  _starting = true
  isStarting.value = true
  let createdSessionId = ''
  try {
    const type = SPORT_CODE_MAP[currentSport.value] ?? 0x0A
    const localStartTs = Date.now()

    isSporting.value = true
    isPaused.value = false
    showGoal.value = false
    liveSteps.value = 0
    liveDistance.value = 0
    liveCalories.value = 0
    liveHr.value = 0
    liveSpeed.value = 0
    liveMets.value = 0
    hrSamples.value = []
    hrMax.value = 0
    hrMin.value = 0
    hrAvg.value = 0
    polyline.value = []

    // ★ 核心修复：运动开始时强制清零专属数据，防止跨日残留
    uni.setStorageSync('live_sport_steps', 0)
    uni.setStorageSync('live_sport_calories', 0)
    uni.setStorageSync('live_sport_distance', 0)

    startedAt = localStartTs
    pausedTotalMs = 0
    pauseStartAt = 0
    elapsedSec.value = 0

    _sportBaselineSteps = Number(uni.getStorageSync('live_steps')) || 0
    _sportBaselineCalories = Number(uni.getStorageSync('live_calories')) || 0
    baselineDistance = Number(uni.getStorageSync('live_distance')) || 0

    _lastKmAnnounced = 0
    _lastTimeAnnouncedSec = 0
    _lastForceGpsAt = 0
    _lastSportFrameAt = 0
    _lastHrFrameAt = 0
    _lastHrSampleSec = 0

    const sid = startSession(currentSport.value, type, localStartTs, sportMode.value)
    if (!sid) throw new Error('SPORT_SESSION_CONTEXT_REQUIRED')
    createdSessionId = sid
    _sessionOwnedByThisPage = true

    if (!offline) {
      await startSportBle(type)
    }
    if (_pageDisposed) return
    durationTimer = setInterval(() => { elapsedSec.value = calcElapsedSec() }, 1000)
    if (sportMode.value === 'gps') startLocationTracking()
    doSpeak(`开始${currentSport.value}`)
    uni.showToast({ title: `开始${currentSport.value}`, icon: 'none' })
  } catch (e) {
    isSporting.value = false
    if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
    stopLocationTracking()
    if (createdSessionId && getSessionId() === createdSessionId) {
      await stopSession().catch(() => {})
      _sessionOwnedByThisPage = false
      uni.$emit('sport-stopped')
    }
    uni.$emit('ble-resume-background-sync')
    uni.showToast({ title: '运动模式未开启，请重新连接手环', icon: 'none' })
    reportError('sport.start', e)
  } finally {
    _starting = false
    isStarting.value = false
  }
}

async function startSportBle(type) {
  try {
    const startRes = await startExerciseMode({
      sportCode:type,
      sportName:currentSport.value,
      cancelled:()=>_pageDisposed
    })

    if (startRes.ok && startRes.devStartTs > 0) {
      fallbackRecording.value=startRes.isSportMode===false
      startedAt = startRes.devStartTs
      elapsedSec.value = calcElapsedSec()
      uni.$emit('sport-started', { sport: currentSport.value, isSportMode:startRes.isSportMode!==false })
      setSessionStartAt(startRes.devStartTs)
      const first=getBleState().sportSample
      if(first&&first.sessionStartedAt===startRes.devStartTs)handleRealtime(first)
    } else {
      throw new Error('SPORT_START_NOT_ACKNOWLEDGED')
    }
  } catch (e) {
    reportError('sport.startBle', e)
    throw e
  }
}

const pauseSport = async () => {
  if (_starting || !isSporting.value || isPaused.value) return
  try { if(getBleState().sportModeConfirmed!==false)await sendBle(buildPauseSportMode(SPORT_CODE_MAP[currentSport.value] ?? 0x0A)) } catch (e) { return uni.showToast({ title: '暂停指令发送失败', icon: 'none' }) }
  setExercisePaused(true)
  pauseSession()
  isPaused.value = true
  pauseStartAt = Date.now()
  doSpeak('运动已暂停')
  uni.showToast({ title: '已暂停', icon: 'none' })
}

const resumeSport = async () => {
  if (!isSporting.value || !isPaused.value) return
  try { if(getBleState().sportModeConfirmed!==false)await sendBle(buildResumeSportMode(SPORT_CODE_MAP[currentSport.value] ?? 0x0A)) } catch (e) { return uni.showToast({ title: '继续指令发送失败', icon: 'none' }) }
  setExercisePaused(false)
  resumeSession()
  isPaused.value = false
  if (pauseStartAt > 0) {
    pausedTotalMs += Date.now() - pauseStartAt
    pauseStartAt = 0
  }
  doSpeak('继续运动')
  uni.showToast({ title: '继续运动', icon: 'none' })
}

const togglePause = () => { isPaused.value ? resumeSport() : pauseSport() }

const stopSport = async () => { await performStop({ sendCommand: true }) }

function getRecordStorageKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return `sport_records_${uid}_${pid}_${mac}`
}

let _stopping = false
const performStop = async ({ sendCommand = true, endReason = null } = {}) => {
  if (!isSporting.value || _stopping || _starting) return
  _stopping = true
  try {
  if (sendCommand && (getBleState().sportModeConfirmed!==false||getBleState().sportPrimaryStartSent)) {
    await sendBle(buildStopSportMode())
  }
  const exactSec = calcElapsedSec()
  isSporting.value = false
  isPaused.value = false
  if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
  stopLocationTracking()
  _sessionOwnedByThisPage = false
  try { uni.removeStorageSync('sport_ui_state') } catch (e) {}

  const sid = getSessionId()
  const summaryPromise = sid ? summarizeSession(sid) : Promise.resolve(null)
  const gapPromise = sid ? markGaps(sid) : Promise.resolve()

  await stopSession()
  const summary = await summaryPromise
  await gapPromise

  const sportCode = SPORT_CODE_MAP[currentSport.value] ?? 0x0A
  const record = {
    sport: currentSport.value, sportCode, mode: sportMode.value,
    duration: exactSec,
    steps: summary?.steps ?? liveSteps.value,
    distance: summary?.distance ?? liveDistance.value,
    calories: summary?.calories ?? liveCalories.value,
    speed: summary?.speed ?? liveSpeed.value ?? 0,
    mets: summary?.mets ?? liveMets.value ?? 0,
    hrAvg: summary?.hrAvg ?? hrAvg.value,
    hrMax: summary?.hrMax ?? hrMax.value,
    hrMin: summary?.hrMin ?? hrMin.value,
    startAt: startedAt, endAt: Date.now(),
    sessionId: sid || '',
    endReason,
    status: endReason != null ? 'auto_finished' : 'finished',
    autoEnded: endReason != null,
    isSportMode: summary?.isSportMode === true,
    gapCount: summary?.gapCount ?? 0,
    timezoneOffset: -(new Date().getTimezoneOffset()),
    source: summary?.source || 'unknown'
  }

  const key = getRecordStorageKey()
  const list = uni.getStorageSync(key) || []
  list.unshift(record)
  if (list.length > 200) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i]._synced) { list.splice(i, 1); break }
    }
    if (list.length > 300) list.pop()
  }
  uni.setStorageSync(key, list)

  syncSportRecord(record).catch(e => { reportError('sport.save', e); uni.showToast({ title: '记录已保存在本机，联网后重试同步', icon: 'none' }) })

  const m = Math.floor(record.duration / 60)
  const s = record.duration % 60
  const timeStr = m > 0 ? `${m}分钟${s}秒` : `${s}秒`
  doSpeak(`本次${currentSport.value}结束，共运动${timeStr}，${record.steps}步`)

  uni.$emit('sport-stopped')
  uni.showToast({
    title: `${currentSport.value}结束 · ${formatDuration(record.duration)} · ${record.steps}步`,
    icon: 'none', duration: 2000
  })

  setTimeout(() => {
    uni.$emit('ble-resume-background-sync')
  }, 2000)
  } finally { _stopping = false }
}

const formatDuration = (sec) => {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const getCurrentLocation = () => {
  gpsStatus.value = '定位中'
  uni.getLocation({
    type: 'gcj02', isHighAccuracy: true, highAccuracyExpireTime: 3000, geocode: false,
    success: (res) => {
      latitude.value = res.latitude
      longitude.value = res.longitude
      gpsStatus.value = 'GPS'
    },
    fail: (err) => {
      gpsStatus.value = '定位失败'
      reportError('gps.init', err)
      if (String(err.errMsg).includes('auth deny')) {
        uni.showModal({
          title: '需要位置权限', content: '请在设置中开启位置权限', confirmText: '去设置',
          success: (r) => { if (r.confirm) uni.openSetting() }
        })
      }
    }
  })
}

const handleLocationChange = (res) => {
  if (!res || !res.latitude || !res.longitude) return
  if (Math.abs(res.latitude) < 0.0001 && Math.abs(res.longitude) < 0.0001) return
  if (res.accuracy && res.accuracy > 30) return

  latitude.value = res.latitude
  longitude.value = res.longitude
  gpsStatus.value = 'GPS'
  if (!isSporting.value || isPaused.value) return

  const now = Date.now()
  if (now - _lastGpsWriteAt < 3000) return

  const last = polyline.value[0]
  const pts = last ? last.points : []
  const prev = pts[pts.length - 1]
  if (prev) {
    const dLat = res.latitude - prev.latitude
    const dLng = res.longitude - prev.longitude
    if (Math.sqrt(dLat * dLat + dLng * dLng) < 0.00005) return
  }

  _lastGpsWriteAt = now
  pushGpsPoint({
    lat: res.latitude, lng: res.longitude,
    accuracy: res.accuracy || 0, speed: res.speed || 0
  })

  pts.push({ latitude: res.latitude, longitude: res.longitude })
  polyline.value = [{
    points: pts, color: '#00C853DD', width: 8, arrowLine: true,
    borderColor: '#00C853', borderWidth: 2
  }]
}

const startLocationTracking = () => {
  if (locationTracking) return
  uni.startLocationUpdate({
    type: 'gcj02',
    success: () => {
      uni.onLocationChange(handleLocationChange)
      locationTracking = true
    },
    fail: (e) => {
      reportError('gps.startUpdate', e)
      if (String(e.errMsg).includes('auth deny')) gpsStatus.value = '无权限'
      getCurrentLocation()
    }
  })
}

const stopLocationTracking = () => {
  if (!locationTracking) return
  try {
    uni.offLocationChange(handleLocationChange)
    uni.stopLocationUpdate()
  } catch (e) {}
  locationTracking = false
}

const goBack = () => uni.navigateBack()
const openSettings = () => uni.navigateTo({ url: '/packageSport/pages/sport-settings/sport-settings' })
const goHistory = () => uni.navigateTo({ url: '/packageSport/pages/sport-history/sport-history' })
const goGoalSetting = () => uni.navigateTo({ url: '/packageSport/pages/sport-goal/sport-goal' })
const goVo2max = () => uni.navigateTo({ url: '/packageSport/pages/sport-vo2max/sport-vo2max' })

const toggleGoal = () => { showGoal.value = !showGoal.value }
const switchMode = (mode) => { sportMode.value = mode }
const switchSport = (tab) => {
  if (tab === '更多') { uni.navigateTo({ url: '/packageSport/pages/sport-more/sport-more' }); return }
  currentSport.value = tab
  uni.setStorageSync(getCtxKeys().sportKey, tab)
}
const decreaseGoal = () => { if (goalDistance.value > 0.5) goalDistance.value = Math.round((goalDistance.value - 0.5) * 100) / 100 }
const increaseGoal = () => { if (goalDistance.value < 42.195) goalDistance.value = Math.round((goalDistance.value + 0.5) * 100) / 100 }
</script>

<style scoped lang="scss">
.stream-note { padding: 12rpx 24rpx; color: #c6d4e4; font-size: 22rpx; line-height: 1.6; }
.sport-page { position: relative; width: 100%; height: 100vh; background-color: #000000; display: flex; flex-direction: column; overflow: hidden; }
.top-panel { position: relative; z-index: 10; background-color: #000000; padding-bottom: 20rpx; }
.status-bar { height: 44rpx; margin-top: env(safe-area-inset-top); }
.nav-bar { display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; }
.nav-left, .nav-right { width: 60rpx; height: 60rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { font-size: 36rpx; font-weight: bold; color: #ffffff; flex: 1; text-align: center; }
.history-entry { display: flex; align-items: center; gap: 4rpx; padding: 0 24rpx 16rpx; }
.history-text { font-size: 26rpx; color: rgba(255,255,255,0.6); }
.ble-banner { display: flex; align-items: center; gap: 10rpx; margin: 0 24rpx 12rpx; padding: 12rpx 20rpx; background: rgba(255,77,79,0.15); border: 1rpx solid rgba(255,77,79,0.5); border-radius: 12rpx; }
.ble-banner-text { font-size: 24rpx; color: #ff4d4d; }
.recover-banner { margin: 0 24rpx 12rpx; padding: 12rpx 20rpx; background: rgba(0,200,83,0.15); border-radius: 12rpx; text-align: center; }
.recover-text { font-size: 24rpx; color: #00C853; }
.stats-row { display: flex; gap: 60rpx; padding: 0 24rpx; margin-bottom: 20rpx; flex-wrap: wrap; }
.stat-item { display: flex; flex-direction: column; gap: 4rpx; }
.stat-value { font-size: 40rpx; font-weight: bold; color: #ffffff; }
.stat-label { font-size: 24rpx; color: rgba(255,255,255,0.5); }
.hr-pulse { animation: hrPulse 0.8s ease-in-out infinite; }
@keyframes hrPulse { 0%, 100% { color: #ff4d6d; } 50% { color: #ffffff; } }
.sport-tabs { display: flex; justify-content: space-between; padding: 0 40rpx; }
.tab-item { font-size: 28rpx; color: rgba(255,255,255,0.7); padding-bottom: 8rpx; border-bottom: 4rpx solid transparent; }
.tab-item.active { color: #00C853; border-bottom-color: #00C853; font-weight: 600; }
.map-area { position: relative; flex: 1; overflow: hidden; }
.map-view { width: 100%; height: 100%; }
.gps-badge { position: absolute; top: 24rpx; right: 24rpx; background: #ffffff; border-radius: 32rpx; padding: 10rpx 22rpx; display: flex; align-items: center; gap: 12rpx; box-shadow: 0 4rpx 16rpx rgba(0,0,0,0.15); z-index: 20; }
.gps-signal { display: flex; align-items: flex-end; gap: 4rpx; height: 20rpx; }
.signal-bar { width: 6rpx; background: #00C853; border-radius: 2rpx; }
.signal-bar:nth-child(1) { height: 8rpx; } .signal-bar:nth-child(2) { height: 14rpx; } .signal-bar:nth-child(3) { height: 20rpx; }
.gps-text { font-size: 22rpx; color: #888888; }
.live-overlay { position: absolute; top: 100rpx; left: 30rpx; right: 30rpx; background: rgba(0, 0, 0, 0.78); border-radius: 24rpx; padding: 16rpx 30rpx; z-index: 15; border: 1rpx solid rgba(0, 200, 83, 0.15); }
.live-row { display: flex; justify-content: space-between; padding: 10rpx 0; border-bottom: 1rpx solid rgba(255,255,255,0.08); }
.live-row:last-child { border-bottom: none; }
.live-label { font-size: 26rpx; color: rgba(255,255,255,0.6); }
.live-value { font-size: 28rpx; color: #ffffff; font-weight: 600; }
.hr-text { color: #ff4d6d; }
.indoor-bg { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background: linear-gradient(180deg, #1A2B1F 0%, #0F1A13 50%, #050A07 100%); display: flex; align-items: center; justify-content: center; overflow: hidden; }
.indoor-floor { position: absolute; bottom: 0; left: 0; right: 0; height: 40%; background: linear-gradient(180deg, transparent 0%, rgba(0, 200, 83, 0.08) 100%); }
.indoor-track { position: absolute; bottom: 15%; left: 10%; right: 10%; height: 200rpx; display: flex; flex-direction: column; justify-content: space-between; }
.track-line { width: 100%; height: 2rpx; background: rgba(0, 200, 83, 0.25); border-radius: 2rpx; }
.indoor-content { display: flex; flex-direction: column; align-items: center; gap: 20rpx; z-index: 2; }
.indoor-icon { width: 160rpx; height: 160rpx; border-radius: 50%; background: rgba(0, 200, 83, 0.1); display: flex; align-items: center; justify-content: center; border: 2rpx solid rgba(0, 200, 83, 0.3); }
.indoor-title { font-size: 36rpx; font-weight: 600; color: #ffffff; }
.indoor-hint { font-size: 26rpx; color: rgba(255, 255, 255, 0.5); }
.operation-card { position: absolute; top: 120rpx; left: 30rpx; right: 30rpx; z-index: 15; background: linear-gradient(135deg, #0A1C1A 0%, #020504 100%); border-radius: 32rpx; padding: 40rpx 32rpx; box-shadow: 0 8rpx 32rpx rgba(0, 0, 0, 0.5); border: 1px solid rgba(0, 200, 83, 0.15); }
.goal-block { display: flex; flex-direction: column; align-items: center; padding: 16rpx 0 32rpx; }
.goal-title-row { display: flex; align-items: center; gap: 40rpx; }
.adjust-btn { width: 60rpx; height: 60rpx; display: flex; align-items: center; justify-content: center; }
.goal-title { font-size: 30rpx; color: #ffffff; font-weight: 500; padding: 8rpx 16rpx; }
.goal-number { font-size: 130rpx; font-weight: 800; color: #ffffff; line-height: 1; margin-top: 20rpx; letter-spacing: -4rpx; }
.goal-divider { width: 300rpx; height: 1px; background: rgba(255, 255, 255, 0.4); margin-top: 24rpx; }
.goal-unit { margin-top: 16rpx; font-size: 26rpx; color: rgba(255, 255, 255, 0.6); }
.mode-switch { width: 100%; height: 88rpx; background: #ffffff; border-radius: 44rpx; display: flex; align-items: center; overflow: hidden; }
.mode-item { flex: 1; display: flex; align-items: center; justify-content: center; height: 100%; }
.mode-divider { width: 1px; height: 40rpx; background: #cccccc; }
.mode-text { font-size: 28rpx; color: #000000; }
.mode-text.active { color: #00C853; font-weight: 600; }
.bottom-overlay { position: absolute; bottom: 0; left: 0; right: 0; padding-bottom: 60rpx; padding-top: 30rpx; display: flex; justify-content: center; align-items: center; z-index: 20; }
.action-row { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 0 60rpx; box-sizing: border-box; }
.target-btn { width: 96rpx; height: 96rpx; background: #ffffff; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 30rpx rgba(0, 200, 83, 0.8), 0 0 60rpx rgba(0, 200, 83, 0.4); }
.target-btn:active { transform: scale(0.95); }
.target-btn-placeholder { width: 96rpx; height: 96rpx; }
.pause-btn { width: 96rpx; height: 96rpx; background: #ffffff; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 30rpx rgba(255, 255, 255, 0.6); }
.pause-btn:active { transform: scale(0.95); }
.target-icon-css { position: relative; width: 50rpx; height: 50rpx; display: flex; align-items: center; justify-content: center; }
.ring-outer { position: absolute; width: 48rpx; height: 48rpx; border: 4rpx solid #000000; border-radius: 50%; box-sizing: border-box; }
.ring-mid { position: absolute; width: 28rpx; height: 28rpx; border: 4rpx solid #000000; border-radius: 50%; box-sizing: border-box; }
.ring-center { position: absolute; width: 10rpx; height: 10rpx; background: #000000; border-radius: 50%; }
.arrow-line { position: absolute; width: 4rpx; height: 22rpx; background: #000000; top: -6rpx; right: 4rpx; transform: rotate(45deg); transform-origin: bottom center; }
.arrow-head { position: absolute; top: -10rpx; right: -8rpx; width: 0; height: 0; border-left: 10rpx solid transparent; border-right: 10rpx solid transparent; border-bottom: 16rpx solid #000000; transform: rotate(45deg); }
.go-btn { width: 170rpx; height: 170rpx; background: #ffffff; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 8rpx 32rpx rgba(255, 255, 255, 0.3); transition: all 0.2s; }
.go-btn.stop-mode { background: #ff4d4d; box-shadow: 0 8rpx 32rpx rgba(255, 77, 77, 0.5); width: 150rpx; height: 150rpx; }
.go-text { font-size: 54rpx; font-weight: 800; color: #00C853; }
.go-text.stop-text { font-size: 40rpx; color: #ffffff; }
.run-btn { width: 96rpx; height: 96rpx; background: #ffffff; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.2); }
.run-icon-animation { animation: runningPulse 0.6s ease-in-out infinite; }
.run-svg { width: 44rpx; height: 44rpx; }
@keyframes runningPulse { 0% { transform: translateY(0) rotate(0deg); } 25% { transform: translateY(-4rpx) rotate(-8deg); } 50% { transform: translateY(0) rotate(0deg); } 75% { transform: translateY(-4rpx) rotate(-8deg); } 100% { transform: translateY(0) rotate(0deg); } }
</style>