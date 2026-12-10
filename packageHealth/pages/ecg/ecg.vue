 <template>
  <view class="ecg-page">
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">ECG</text>
      <view class="nav-right"></view>
    </view>

    <view class="content">
      <view class="chart-area">
        <canvas
          canvas-id="ecgCanvas"
          id="ecgCanvas"
          class="ecg-canvas"
          :style="{ width: canvasW + 'px', height: canvasH + 'px' }"
        ></canvas>
        <view class="lead-off-tip" v-if="running && leadOff">
          <text class="lead-off-text">未检测到导联，请佩戴好戒指</text>
        </view>
      </view>

      <view class="stat-row">
        <view class="stat-card">
          <text class="stat-label">累计采样</text>
          <text class="stat-value">{{ sampleCount }}</text>
        </view>
        <view class="stat-card">
          <text class="stat-label">心率</text>
          <text class="stat-value">{{ hr || '--' }}</text>
        </view>
      </view>

      <view class="stat-row">
        <view class="stat-card">
          <text class="stat-label">时长</text>
          <text class="stat-value">{{ elapsedSec }}s</text>
        </view>
        <view class="stat-card">
          <text class="stat-label">最后包距今</text>
          <text class="stat-value">{{ lastPktAgo }}s</text>
        </view>
      </view>

      <view class="stat-row">
        <view class="stat-card">
          <text class="stat-label">已收包数</text>
          <text class="stat-value">{{ pktCount }}</text>
        </view>
        <view class="stat-card">
          <text class="stat-label">平均每包</text>
          <text class="stat-value">{{ avgPts }}</text>
        </view>
      </view>

      <view class="btn-row">
        <view class="btn" :class="{ danger: running }" @click="toggleEcg">
          <text>{{ running ? '停止测量' : '开始测量' }}</text>
        </view>
      </view>

      <view class="tip-box">
        <text class="tip-text">
          使用前请把戒指戴在手指上，并让另一只手的食指按住戒指两侧金属电极，形成心电回路，否则采集不到数据。
        </text>
      </view>
    </view>
  </view>
</template>

<script>
// ★ 优化 1：删除未使用的 pushEcgPacket（数据由 pair-device 推）
import { writeBLE } from '@/utils/bleWrite.js'
import { flushEcg, resetEcgSync } from '@/utils/ecgSync.js'

const ECG_DURATION_SEC = 30
const ECG_RENEW_MS = 25 * 1000
const ECG_CLEAR_AFTER_SEC = 8   // ★ 优化 2：8 秒无数据自动清空波形

function calcCrc(dv) {
  let c = 0
  for (let i = 0; i < 15; i++) c += dv.getUint8(i)
  return c & 0xFF
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join(' ')
}

function buildEnableEcgRaw(enabled) {
  const b = new ArrayBuffer(16)
  const d = new DataView(b)
  d.setUint8(0, 0x07)
  d.setUint8(1, enabled ? 0x01 : 0x00)
  d.setUint8(15, calcCrc(d))
  return b
}

function buildManualMeasure({ type = 0x04, open = true, durationSec = ECG_DURATION_SEC } = {}) {
  const dur = Math.max(30, durationSec)
  const b = new ArrayBuffer(16)
  const d = new DataView(b)
  d.setUint8(0, 0x28)
  d.setUint8(1, type)
  d.setUint8(2, open ? 0x01 : 0x00)
  d.setUint8(3, 0x00)
  d.setUint8(4, 0x00)
  d.setUint8(5, dur & 0xFF)
  d.setUint8(6, (dur >> 8) & 0xFF)
  d.setUint8(15, calcCrc(d))
  return b
}

export default {
  data() {
    return {
      running: false,
      sampleCount: 0,
      hr: 0,
      lastPacket: [],
      lastPktAgo: 0,
      leadOff: false,
      sessionId: '',
      canvasW: 300,
      canvasH: 250,
      elapsedSec: 0,
      pktCount: 0,
      avgPts: 0
    }
  },
  onLoad() {
    this._ecgRenewTimer = null
    this._tickTimer = null
    this._ctx = null
    this._startTs = 0
    this._lastDrawTs = 0
    this._pktCount = 0
    this._lastPktTs = 0

    this._onEcg = (data) => {
      if (!data || !Array.isArray(data.points) || !data.points.length) return
      this.sampleCount += data.points.length
      this._pktCount = (this._pktCount || 0) + 1
      this._lastPktTs = Date.now()
      this.leadOff = false
      this.lastPacket = data.points.slice()

      const now = Date.now()
      if (now - this._lastDrawTs > 100) {
        this._lastDrawTs = now
        this.drawCanvas()
      }
    }
    this._onHr = (data) => {
      if (!data) return
      if ((data.source === 'realtime-0x09' || data.source === 'heartbeat') && data.hr > 0 && data.hr <= 250) {
        this.hr = data.hr
      }
    }
    this._onLeadOff = () => {
      if (this.running) this.leadOff = true
    }
    uni.$on('ecg-raw', this._onEcg)
    uni.$on('ble-realtime', this._onHr)
    uni.$on('ecg-lead-off', this._onLeadOff)

    this.initCanvas()
  },
  onUnload() {
    if (this._onEcg) uni.$off('ecg-raw', this._onEcg)
    if (this._onHr) uni.$off('ble-realtime', this._onHr)
    if (this._onLeadOff) uni.$off('ecg-lead-off', this._onLeadOff)
    if (this._ecgRenewTimer) { clearInterval(this._ecgRenewTimer); this._ecgRenewTimer = null }
    if (this._tickTimer) { clearInterval(this._tickTimer); this._tickTimer = null }
    if (this.running) this.stopEcg()
  },
  methods: {
    initCanvas() {
      const sys = uni.getSystemInfoSync()
      this.canvasW = sys.windowWidth - 80
      this.canvasH = 250
      this._ctx = uni.createCanvasContext('ecgCanvas', this)
    },
    async writeRaw(buffer) {
      return writeBLE(buffer)
    },
    toggleEcg() {
      if (this.running) this.stopEcg()
      else this.startEcg()
    },

    async startEcg() {
      resetEcgSync()
      uni.$emit('ecg-session-stop')

      const cmd1 = buildEnableEcgRaw(true)
      console.log('📤 [0x07] 使能 raw:', toHex(cmd1))
      await this.writeRaw(cmd1)

      await new Promise(r => setTimeout(r, 500))

      this.sessionId = `ecg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      uni.$emit('ecg-session-start', { sessionId: this.sessionId })

      const cmd2 = buildManualMeasure({ type: 0x04, open: true, durationSec: ECG_DURATION_SEC })
      console.log('📤 [0x28] 开 ECG:', toHex(cmd2))
      await this.writeRaw(cmd2)

      this.running = true
      this.sampleCount = 0
      this.lastPacket = []
      this.hr = 0
      this.elapsedSec = 0
      this.pktCount = 0
      this.avgPts = 0
      this.lastPktAgo = 0
      this.leadOff = false
      this._startTs = Date.now()
      this._pktCount = 0
      this._lastPktTs = 0

      this._tickTimer = setInterval(() => {
        if (!this.running) return
        this.elapsedSec = Math.floor((Date.now() - this._startTs) / 1000)
        this.pktCount = this._pktCount || 0
        this.avgPts = this.pktCount > 0 ? Math.round(this.sampleCount / this.pktCount) : 0
        this.lastPktAgo = this._lastPktTs > 0 ? Math.floor((Date.now() - this._lastPktTs) / 1000) : 0

        // 超过 6 秒没有真实数据 → 显示导联脱落
        if (this._lastPktTs === 0 && this.elapsedSec > 6) this.leadOff = true
        else if (this.lastPktAgo > 6) this.leadOff = true

        // ★ 优化 2：超过 8 秒无数据 → 清空波形，避免"卡住"的误解
        if (this._lastPktTs > 0 && this.lastPktAgo > ECG_CLEAR_AFTER_SEC && this.lastPacket.length) {
          this.lastPacket = []
          this.drawCanvas()
        }

        console.log(
          `📊 [ECG 统计] t=${this.elapsedSec}s 包数=${this.pktCount} 累计点=${this.sampleCount}` +
          ` 每包≈${this.avgPts}点 最后包距今=${this.lastPktAgo}s leadOff=${this.leadOff}`
        )
      }, 1000)

      this._ecgRenewTimer = setInterval(async () => {
        if (!this.running) return
        try {
          await this.writeRaw(buildManualMeasure({ type: 0x04, open: true, durationSec: ECG_DURATION_SEC }))
        } catch (e) {}
      }, ECG_RENEW_MS)
    },

    async stopEcg() {
      this.running = false
      this.leadOff = false
      if (this._ecgRenewTimer) { clearInterval(this._ecgRenewTimer); this._ecgRenewTimer = null }
      if (this._tickTimer) { clearInterval(this._tickTimer); this._tickTimer = null }
      try {
        await this.writeRaw(buildManualMeasure({ type: 0x04, open: false, durationSec: ECG_DURATION_SEC }))
      } catch (e) {}
      try {
        await this.writeRaw(buildEnableEcgRaw(false))
      } catch (e) {}
      try { await flushEcg() } catch (e) {}
      uni.$emit('ecg-session-stop')
      this.sessionId = ''
    },

    drawCanvas() {
      const ctx = this._ctx
      if (!ctx) return
      const W = this.canvasW
      const H = this.canvasH
      ctx.clearRect(0, 0, W, H)

      // 网格
      ctx.setStrokeStyle('rgba(255,255,255,0.06)')
      ctx.setLineWidth(1)
      for (let x = 0; x < W; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke() }
      for (let y = 0; y < H; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke() }

      const view = this.lastPacket
      if (!view || !view.length) {
        // 无数据时画一条中线提示
        ctx.setStrokeStyle('rgba(0,229,255,0.3)')
        ctx.setLineWidth(1)
        ctx.beginPath()
        ctx.moveTo(0, H / 2)
        ctx.lineTo(W, H / 2)
        ctx.stroke()
        ctx.draw()
        return
      }

      let maxV = -Infinity, minV = Infinity
      for (let i = 0; i < view.length; i++) {
        const v = view[i]
        if (v > maxV) maxV = v
        if (v < minV) minV = v
      }
      let mid = (maxV + minV) / 2
      let range = maxV - minV
      if (range < 100) range = 100
      range = range * 1.2

      const n = view.length
      const stepX = n > 1 ? W / (n - 1) : W
      ctx.beginPath()
      for (let i = 0; i < n; i++) {
        const x = i * stepX
        const y = H / 2 - ((view[i] - mid) / range) * (H - 20)
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.setStrokeStyle('#00E5FF')
      ctx.setLineWidth(1.5)
      ctx.stroke()
      ctx.draw()
    },

    goBack() { uni.navigateBack() }
  }
}
</script>

<style scoped lang="scss">
.ecg-page { width: 100%; min-height: 100vh; background: #0a0f14; display: flex; flex-direction: column; }
.nav-bar { display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; margin-top: env(safe-area-inset-top); }
.nav-left, .nav-right { width: 80rpx; height: 80rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { flex: 1; text-align: center; font-size: 32rpx; font-weight: 600; color: #ffffff; }
.content { flex: 1; padding: 30rpx; }
.chart-area { background: #000; border-radius: 20rpx; height: 500rpx; position: relative; overflow: hidden; padding: 10rpx; box-sizing: border-box; }
.ecg-canvas { display: block; }
.lead-off-tip { position: absolute; left: 0; right: 0; top: 20rpx; display: flex; justify-content: center; }
.lead-off-text { font-size: 24rpx; color: #ffb74d; background: rgba(0,0,0,0.6); padding: 10rpx 24rpx; border-radius: 24rpx; }
.stat-row { display: flex; gap: 20rpx; margin-top: 20rpx; }
.stat-card { flex: 1; background: rgba(255,255,255,0.05); border-radius: 16rpx; padding: 20rpx; display: flex; flex-direction: column; gap: 8rpx; }
.stat-label { font-size: 22rpx; color: rgba(255,255,255,0.6); }
.stat-value { font-size: 34rpx; font-weight: 700; color: #ffffff; }
.btn-row { margin-top: 20rpx; }
.btn { height: 96rpx; border-radius: 48rpx; display: flex; align-items: center; justify-content: center; font-size: 30rpx; font-weight: 600; background: #00C853; color: #ffffff; }
.btn.danger { background: #ff4d4f; }
.tip-box { margin-top: 20rpx; padding: 20rpx; background: rgba(255,180,80,0.08); border-radius: 12rpx; }
.tip-text { font-size: 22rpx; color: rgba(255,180,80,0.9); line-height: 1.5; }
</style>