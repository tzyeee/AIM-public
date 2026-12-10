<template>
  <view class="alarm-page">
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">闹钟</text>
      <view class="nav-right" @click="saveAll">
        <uni-icons type="checkmarkempty" size="22" color="#ffffff" />
      </view>
    </view>

    <scroll-view class="content" scroll-y>
      <view class="alarm-card" v-for="(a, idx) in alarms" :key="idx">
        <view class="alarm-header">
          <view class="alarm-time">
            <picker mode="time" :value="formatTime(a.hour, a.minute)" @change="onTimeChange(idx, $event)">
              <text class="time-text">{{ pad(a.hour) }}:{{ pad(a.minute) }}</text>
            </picker>
          </view>
          <switch :checked="a.enable" @change="onToggle(idx, $event)" color="#00C853" />
        </view>

        <view class="type-row">
          <text class="type-label">类型</text>
          <picker :range="typeLabels" :value="a.type - 1" @change="onTypeChange(idx, $event)">
            <text class="type-value">{{ typeLabels[a.type - 1] || '闹钟' }}</text>
          </picker>
        </view>

        <view class="weeks-row">
          <text class="weeks-label">重复</text>
          <view class="weeks-chips">
            <view
              v-for="(w, wi) in weekLabels"
              :key="wi"
              class="week-chip"
              :class="{ active: (a.weeks >> wi) & 1 }"
              @click="toggleWeek(idx, wi)"
            >
              <text class="week-text">{{ w }}</text>
            </view>
          </view>
        </view>

        <view class="text-row">
          <text class="text-label">标签</text>
          <input class="text-input" v-model="a.text" maxlength="30" placeholder="添加标签" />
        </view>
      </view>

      <view class="btn-row">
        <view class="btn primary" @click="readFromDevice">
          <text>读取设备闹钟</text>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<script>
const SERVICE_UUID = '0000FFF0-0000-1000-8000-00805F9B34FB'
const TX_UUID = '0000FFF6-0000-1000-8000-00805F9B34FB'

export default {
  data() {
    return {
      alarms: [],
      typeLabels: ['闹钟', '吃药提示', '喝水提示'],
      weekLabels: ['日', '一', '二', '三', '四', '五', '六']
    }
  },
  onLoad() {
    this.initAlarms()
    this._onAlarms = (list) => { if (Array.isArray(list) && list.length) this.mergeFromDevice(list) }
    uni.$on('alarms-updated', this._onAlarms)
    this._onDone = () => { uni.showToast({ title: '写入成功', icon: 'success' }) }
    uni.$on('alarm-write-done', this._onDone)
  },
  onUnload() {
    if (this._onAlarms) uni.$off('alarms-updated', this._onAlarms)
    if (this._onDone) uni.$off('alarm-write-done', this._onDone)
  },
  methods: {
    pad(n) { return String(n).padStart(2, '0') },
    formatTime(h, m) { return `${this.pad(h)}:${this.pad(m)}` },
    initAlarms() {
      const cached = uni.getStorageSync('alarms') || []
      const arr = []
      for (let i = 0; i < 5; i++) {
        const c = cached.find(x => x.index === i) || {}
        arr.push({
          index: i,
          enable: !!c.enable,
          type: c.type || 1,
          hour: c.hour != null ? c.hour : 7,
          minute: c.minute != null ? c.minute : 0,
          weeks: c.weeks != null ? c.weeks : 0x7F,
          text: c.text || ''
        })
      }
      this.alarms = arr
    },
    mergeFromDevice(list) {
      for (const d of list) {
        const a = this.alarms.find(x => x.index === d.index)
        if (a) Object.assign(a, d)
      }
    },
    onTimeChange(idx, e) {
      const [h, m] = e.detail.value.split(':').map(Number)
      this.alarms[idx].hour = h
      this.alarms[idx].minute = m
    },
    onToggle(idx, e) {
      this.alarms[idx].enable = e.detail.value
    },
    onTypeChange(idx, e) {
      this.alarms[idx].type = Number(e.detail.value) + 1
    },
    toggleWeek(idx, wi) {
      const cur = this.alarms[idx].weeks
      this.alarms[idx].weeks = cur ^ (1 << wi)
    },
    calcCrc(dv) {
      let c = 0
      for (let i = 0; i < 15; i++) c += dv.getUint8(i)
      return c & 0xFF
    },
    num2bcd(n) { return (((Math.floor(n / 10) & 0x0F) << 4) | (n % 10 & 0x0F)) },
    writeRaw(buffer) {
      const deviceId = uni.getStorageSync('deviceId')
      if (!deviceId) return
      uni.writeBLECharacteristicValue({
        deviceId, serviceId: SERVICE_UUID, characteristicId: TX_UUID, value: buffer
      })
    },
    saveAll() {
      const MTU = 200, UNIT = 37
      const perPacket = Math.max(1, Math.floor(MTU / UNIT))
      const list = this.alarms
      for (let i = 0; i < list.length; i += perPacket) {
        const chunk = list.slice(i, i + perPacket)
        const b = new ArrayBuffer(3 + chunk.length * UNIT)
        const d = new DataView(b)
        let off = 0
        d.setUint8(off++, 0x23)
        d.setUint8(off++, list.length)
        for (const a of chunk) {
          d.setUint8(off++, a.index)
          d.setUint8(off++, a.enable ? 1 : 0)
          d.setUint8(off++, a.type)
          d.setUint8(off++, this.num2bcd(a.hour))
          d.setUint8(off++, this.num2bcd(a.minute))
          d.setUint8(off++, a.weeks & 0x7F)
          const text = a.text || ''
          d.setUint8(off++, text.length)
          for (let t = 0; t < 30; t++) {
            d.setUint8(off++, t < text.length ? text.charCodeAt(t) : 0)
          }
        }
        this.writeRaw(b)
      }
      setTimeout(() => {
        const b = new ArrayBuffer(2)
        const d = new DataView(b)
        d.setUint8(0, 0x23)
        d.setUint8(1, 0xFF)
        this.writeRaw(b)
      }, 300)
      uni.setStorageSync('alarms', this.alarms)
    },
    readFromDevice() {
      const b = new ArrayBuffer(16)
      const d = new DataView(b)
      d.setUint8(0, 0x24)
      d.setUint8(1, 0x00)
      d.setUint8(15, this.calcCrc(d))
      this.writeRaw(b)
    },
    goBack() { uni.navigateBack() }
  }
}
</script>

<style scoped lang="scss">
.alarm-page { width: 100%; min-height: 100vh; background: #0a0f14; display: flex; flex-direction: column; }
.nav-bar { display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; margin-top: env(safe-area-inset-top); }
.nav-left, .nav-right { width: 80rpx; height: 80rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { flex: 1; text-align: center; font-size: 32rpx; font-weight: 600; color: #ffffff; }
.content { flex: 1; padding: 20rpx 30rpx 80rpx; }
.alarm-card { background: rgba(255,255,255,0.04); border-radius: 20rpx; padding: 24rpx; margin-bottom: 20rpx; }
.alarm-header { display: flex; justify-content: space-between; align-items: center; }
.time-text { font-size: 60rpx; font-weight: 700; color: #ffffff; }
.type-row, .weeks-row, .text-row { display: flex; align-items: center; margin-top: 20rpx; gap: 20rpx; }
.type-label, .weeks-label, .text-label { font-size: 26rpx; color: rgba(255,255,255,0.6); width: 80rpx; }
.type-value { font-size: 26rpx; color: #ffffff; }
.weeks-chips { display: flex; gap: 8rpx; flex-wrap: wrap; }
.week-chip { width: 60rpx; height: 60rpx; border-radius: 50%; background: rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: center; }
.week-chip.active { background: #00C853; }
.week-text { font-size: 24rpx; color: #ffffff; }
.text-input { flex: 1; height: 60rpx; background: rgba(255,255,255,0.05); border-radius: 10rpx; padding: 0 20rpx; font-size: 26rpx; color: #ffffff; }
.btn-row { margin-top: 30rpx; }
.btn { height: 96rpx; border-radius: 48rpx; display: flex; align-items: center; justify-content: center; font-size: 30rpx; font-weight: 600; }
.btn.primary { background: #00C853; color: #ffffff; }
</style>