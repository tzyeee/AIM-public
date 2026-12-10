<template>
  <view class="measure-page">
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">测量详细数据</text>
      <view class="nav-right"></view>
    </view>

    <view class="content">
      <view class="device-status" :class="{ ok: connected }">
        <text class="status-text">{{ connected ? '设备已连接' : '设备未连接' }}</text>
        <text class="status-mac">{{ deviceId || '--' }}</text>
      </view>

      <view class="measure-card">
        <text class="measure-title">{{ isSpo2 ? '手动测量血氧' : '手动测量心率' }}</text>
        <text class="measure-desc">
          {{ isSpo2
            ? '0x28 手动测量（type=0x03 血氧），持续 30 秒，配合 0x09 实时帧回传'
            : '0x28 手动测量（type=0x01 心率），持续 30 秒，配合 0x09 实时帧回传' }}
        </text>

        <view class="measure-value">
          <text class="value-num">{{ isSpo2 ? currentSpo2 : currentHR }}</text>
          <text class="value-unit">{{ isSpo2 ? '%' : 'bpm' }}</text>
        </view>

        <view class="progress-bar">
          <view class="progress-inner" :style="{ width: progress + '%' }"></view>
        </view>
        <text class="progress-text">{{ statusText }}</text>

        <view class="action-row">
          <view class="btn primary" :class="{ disabled: measuring || !connected }" @click="startMeasure">
            <text class="btn-text">{{ measuring ? '测量中...' : '开始测量' }}</text>
          </view>
          <view class="btn ghost" @click="stopMeasure">
            <text class="btn-text">停止</text>
          </view>
        </view>
      </view>

      <view class="tips">
        <text class="tip-line">• 保持手环贴合手腕，避免运动</text>
        <text class="tip-line">• 测量期间请保持静止</text>
        <text class="tip-line">{{ isSpo2 ? '• 血氧测量结果写入 spo2_records' : '• 心率测量数据按分钟写入 hr_minute 表' }}</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import {
  getSharedDeviceId,
  isBleWriterReady,
  getBleWriter,
  sendBle,
  buildStartRealtime,
  buildManualMeasure,
  startManualSpo2Measure,
  stopManualSpo2Measure
} from '@/utils/bleShared.js'
import { syncManualSpo2Record } from '@/utils/cloudHistorySync.js'

const deviceId = ref('')
const connected = ref(false)
const measuring = ref(false)
const progress = ref(0)
const currentHR = ref('--')
const currentSpo2 = ref('--')
const statusText = ref('准备就绪')

// 'hr' | 'spo2'，从血氧页面跳转带 ?type=spo2
const measureType = ref('hr')
const isSpo2 = computed(() => measureType.value === 'spo2')

let _progressTimer = null
let _pollTimer = null
let _sampleCount = 0
let _sampleSum = 0
let _sampleMin = 0
let _sampleMax = 0

const refreshDeviceState = () => {
  deviceId.value = getSharedDeviceId()
  connected.value = !!deviceId.value && isBleWriterReady()
}

const handleRealtime = (d) => {
  if (!d) return

  // ---- 心率（原有逻辑，不动） ----
  if (d.hr != null) {
    const hr = Number(d.hr)
    if (!Number.isNaN(hr) && hr > 0 && hr <= 250) {
      currentHR.value = hr
      if (measuring.value && measureType.value === 'hr') {
        _sampleCount++
        _sampleSum += hr
        if (_sampleMin === 0 || hr < _sampleMin) _sampleMin = hr
        if (hr > _sampleMax) _sampleMax = hr
      }
    }
  }

  // ---- 血氧（新增） ----
  if (d.spo2 != null) {
    const sp = Number(d.spo2)
    if (!Number.isNaN(sp) && sp > 0 && sp <= 100) {
      currentSpo2.value = sp
      if (measuring.value && measureType.value === 'spo2') {
        _sampleCount++
        _sampleSum += sp
        if (_sampleMin === 0 || sp < _sampleMin) _sampleMin = sp
        if (sp > _sampleMax) _sampleMax = sp
      }
    }
  }
}

const onMeasureAck = (a) => {
  if (!a) return
  if (a.type === 0x01 && measureType.value === 'hr') statusText.value = '设备已响应，正在采集心率...'
  if (a.type === 0x03 && measureType.value === 'spo2') statusText.value = '设备已响应，正在采集血氧...'
}

const startMeasure = () => {
  if (measuring.value) return

  refreshDeviceState()
  if (!connected.value) {
    uni.showToast({ title: '设备未连接', icon: 'none' })
    return
  }
  const writer = getBleWriter()
  if (typeof writer !== 'function') {
    uni.showToast({ title: '蓝牙写入未就绪', icon: 'none' })
    return
  }

  _sampleCount = 0
  _sampleSum = 0
  _sampleMin = 0
  _sampleMax = 0

  measuring.value = true
  progress.value = 0

  if (isSpo2.value) {
    statusText.value = '血氧测量中，请保持静止...'
    // 0x09 启动实时帧 + 0x28 type=0x03 血氧测量
    try { startManualSpo2Measure(30).catch(() => {}) } catch (e) {}
  } else {
    statusText.value = '测量中，请保持静止...'
    try { sendBle(buildStartRealtime()).catch(() => {}) } catch (e) {}
    setTimeout(() => {
      try { sendBle(buildManualMeasure({ type: 0x01, open: true, durationSec: 30 })).catch(() => {}) } catch (e) {}
    }, 200)
  }

  if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null }
  const startAt = Date.now()
  _progressTimer = setInterval(() => {
    const elapsed = Date.now() - startAt
    progress.value = Math.min(100, Math.round(elapsed / 30000 * 100))
    if (elapsed >= 30000) {
      if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null }
      finishMeasure(startAt)
    }
  }, 200)
}

const finishMeasure = async (startAt) => {
  measuring.value = false
  progress.value = 100

  if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null }

  if (_sampleCount > 0) {
    const avg = Math.round(_sampleSum / _sampleCount)
    if (isSpo2.value) {
      statusText.value = `血氧测量完成 · 采样 ${_sampleCount} 点 · 均值 ${avg}% · 范围 ${_sampleMin}-${_sampleMax}`
      // 写入 spo2_records，source=0x28
      try {
        await syncManualSpo2Record({
          ts: startAt || Date.now(),
          spo2: avg,
          mode: 0x03,
          durationSec: 30,
          measureType: 'spo2'
        })
        try { uni.$emit('spo2-sync-done', { reason: 'manual-0x28' }) } catch (e) {}
      } catch (e) {
        console.warn('syncManualSpo2Record 失败', e)
      }
    } else {
      statusText.value = `测量完成 · 采样 ${_sampleCount} 点 · 均值 ${avg} · 范围 ${_sampleMin}-${_sampleMax}`
    }
  } else {
    statusText.value = isSpo2.value ? '测量完成，未采集到有效血氧' : '测量完成，未采集到有效心率'
  }

  if (isSpo2.value) {
    try { stopManualSpo2Measure().catch(() => {}) } catch (e) {}
  } else {
    try { sendBle(buildManualMeasure({ type: 0x01, open: false, durationSec: 30 })).catch(() => {}) } catch (e) {}
  }
  try { uni.$emit('flush-hr09') } catch (e) {}
  setTimeout(() => {
    try { uni.$emit('hr-sync-done', { reason: 'manual-measure' }) } catch (e) {}
  }, 3000)
}

const stopMeasure = () => {
  if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null }

  const wasMeasuring = measuring.value
  measuring.value = false
  progress.value = 0
  statusText.value = wasMeasuring ? '已停止' : '准备就绪'

  if (wasMeasuring) {
    if (isSpo2.value) {
      try { stopManualSpo2Measure().catch(() => {}) } catch (e) {}
    } else {
      try { sendBle(buildManualMeasure({ type: 0x01, open: false, durationSec: 30 })).catch(() => {}) } catch (e) {}
    }
    try { uni.$emit('flush-hr09') } catch (e) {}
  }
}

const goBack = () => uni.navigateBack()

const cleanup = () => {
  uni.$off('ble-realtime', handleRealtime)
  uni.$off('ble-connected', refreshDeviceState)
  uni.$off('ble-connect-failed', refreshDeviceState)
  uni.$off('measure-ack', onMeasureAck)
  if (_progressTimer) { clearInterval(_progressTimer); _progressTimer = null }
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null }
}

onLoad((opt) => {
  if (opt && opt.type === 'spo2') measureType.value = 'spo2'
})

onMounted(() => {
  refreshDeviceState()
  uni.$off('ble-realtime', handleRealtime)
  uni.$off('ble-connected', refreshDeviceState)
  uni.$off('ble-connect-failed', refreshDeviceState)
  uni.$on('ble-realtime', handleRealtime)
  uni.$on('ble-connected', refreshDeviceState)
  uni.$on('ble-connect-failed', refreshDeviceState)
  uni.$off('measure-ack', onMeasureAck)
  uni.$on('measure-ack', onMeasureAck)
  setTimeout(refreshDeviceState, 500)

  // storage 轮询兜底：心率 + 血氧
  if (_pollTimer) clearInterval(_pollTimer)
  _pollTimer = setInterval(() => {
    const ts = Number(uni.getStorageSync('live_hr_ts')) || 0
    if (Date.now() - ts > 30 * 60 * 1000) return

    const savedHr = uni.getStorageSync('live_hr')
    if (savedHr !== '' && savedHr != null) {
      const n = Number(savedHr)
      if (!Number.isNaN(n) && n > 0 && n !== currentHR.value) currentHR.value = n
    }
    const savedSpo2 = uni.getStorageSync('live_spo2')
    if (savedSpo2 !== '' && savedSpo2 != null) {
      const s = Number(savedSpo2)
      if (!Number.isNaN(s) && s > 0 && s !== currentSpo2.value) currentSpo2.value = s
    }
  }, 500)
})

onUnmounted(cleanup)
onUnload(cleanup)
</script>

<style scoped lang="scss">
.measure-page { position: relative; width: 100%; min-height: 100vh; background: #0a1628; display: flex; flex-direction: column; }
.nav-bar { display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; margin-top: env(safe-area-inset-top); }
.nav-left, .nav-right { width: 80rpx; height: 80rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { font-size: 34rpx; font-weight: 600; color: #ffffff; text-align: center; flex: 1; }
.content { flex: 1; padding: 30rpx; display: flex; flex-direction: column; gap: 30rpx; }
.device-status { background: rgba(255,255,255,0.08); border-radius: 16rpx; padding: 24rpx; display: flex; flex-direction: column; gap: 8rpx; }
.device-status.ok { border: 1rpx solid rgba(82,196,26,0.6); }
.status-text { font-size: 28rpx; color: #ffffff; }
.status-mac { font-size: 22rpx; color: rgba(255,255,255,0.5); font-family: monospace; }
.measure-card { background: #152540; border-radius: 24rpx; padding: 40rpx 30rpx; display: flex; flex-direction: column; gap: 20rpx; }
.measure-title { font-size: 34rpx; font-weight: 700; color: #ffffff; }
.measure-desc { font-size: 22rpx; color: rgba(255,255,255,0.6); line-height: 1.5; }
.measure-value { display: flex; align-items: baseline; justify-content: center; gap: 12rpx; padding: 20rpx 0; }
.value-num { font-size: 96rpx; font-weight: 700; color: #ff5a7a; }
.value-unit { font-size: 28rpx; color: rgba(255,255,255,0.6); }
.progress-bar { height: 24rpx; background: rgba(255,255,255,0.12); border-radius: 12rpx; overflow: hidden; box-shadow: inset 0 1rpx 4rpx rgba(0,0,0,0.35); }
.progress-inner { height: 100%; background: linear-gradient(90deg, #52c41a 0%, #95de64 100%); border-radius: 12rpx; transition: width 0.2s linear; box-shadow: 0 0 12rpx rgba(82,196,26,0.6); }
.progress-text { font-size: 24rpx; color: rgba(255,255,255,0.7); text-align: center; }
.action-row { display: flex; gap: 20rpx; margin-top: 10rpx; }
.btn { flex: 1; height: 88rpx; border-radius: 44rpx; display: flex; align-items: center; justify-content: center; }
.btn.primary { background: #52c41a; }
.btn.ghost { background: rgba(255,255,255,0.1); border: 1rpx solid rgba(255,255,255,0.3); }
.btn.disabled { opacity: 0.5; }
.btn-text { font-size: 28rpx; color: #ffffff; font-weight: 600; }
.tips { display: flex; flex-direction: column; gap: 8rpx; }
.tip-line { font-size: 22rpx; color: rgba(255,255,255,0.5); }
</style>