<template>
  <view class="ota-page">
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">固件升级</text>
      <view class="nav-right"></view>
    </view>

    <view class="content">
      <view class="version-card">
        <text class="card-title">当前版本</text>
        <text class="version-text">{{ currentVersion || '--' }}</text>
      </view>

      <view class="version-card">
        <text class="card-title">目标版本</text>
        <text class="version-text">{{ targetVersion || '未选择' }}</text>
      </view>

      <view class="btn-row">
        <view class="btn primary" @click="chooseFile">
          <text>选择固件文件</text>
        </view>
      </view>

      <view class="progress-box" v-if="upgrading">
        <text class="progress-text">{{ progress }}%</text>
        <view class="progress-bg">
          <view class="progress-fill" :style="{ width: progress + '%' }"></view>
        </view>
        <text class="progress-hint">{{ progressHint }}</text>
      </view>

      <view class="btn-row" v-if="filePath && !upgrading">
        <view class="btn primary" @click="startUpgrade">
          <text>开始升级</text>
        </view>
      </view>

      <view class="tip-box">
        <text class="tip-text">注意：</text>
        <text class="tip-text">1. 升级过程请保持设备连接</text>
        <text class="tip-text">2. 请勿离开页面或关闭蓝牙</text>
        <text class="tip-text">3. 升级过程中设备可能自动重启</text>
      </view>
    </view>
  </view>
</template>

<script>
const SERVICE_UUID = '0000FFF0-0000-1000-8000-00805F9B34FB'
const TX_UUID = '0000FFF6-0000-1000-8000-00805F9B34FB'

export default {
  data() {
    return {
      currentVersion: '',
      targetVersion: '',
      filePath: '',
      upgrading: false,
      progress: 0,
      progressHint: '',
      fileData: null,
      chunkSize: 128
    }
  },
  onLoad() {
    const cache = uni.getStorageSync('device_info_cache') || {}
    this.currentVersion = cache.firmwareVersion || ''
    this._onProgress = (p) => { this.progress = p.progress; this.progressHint = p.hint || '' }
    uni.$on('ota-progress', this._onProgress)
  },
  onUnload() {
    if (this._onProgress) uni.$off('ota-progress', this._onProgress)
  },
  methods: {
    goBack() { uni.navigateBack() },
    chooseFile() {
      // #ifdef APP-PLUS
      uni.chooseFile({
        count: 1,
        extension: ['.bin', '.zip', '.hex'],
        success: (res) => {
          const f = res.tempFiles[0]
          this.filePath = f.path
          this.targetVersion = f.name
          const fs = uni.getFileSystemManager()
          try {
            this.fileData = fs.readFileSync(f.path)
          } catch (e) {
            uni.showToast({ title: '文件读取失败', icon: 'none' })
          }
        }
      })
      // #endif
      // #ifndef APP-PLUS
      uni.showToast({ title: '仅 APP 支持', icon: 'none' })
      // #endif
    },
    async startUpgrade() {
      if (!this.fileData) {
        uni.showToast({ title: '请先选择文件', icon: 'none' })
        return
      }
      const deviceId = uni.getStorageSync('deviceId')
      if (!deviceId) {
        uni.showToast({ title: '设备未连接', icon: 'none' })
        return
      }
      this.upgrading = true
      this.progress = 0
      this.progressHint = '准备中...'

      try {
        await this.sendOtaEnter()
        await this.sendOtaData(this.fileData)
        await this.sendOtaFinish()
        uni.showToast({ title: '升级成功', icon: 'success' })
      } catch (e) {
        console.error('OTA failed', e)
        uni.showToast({ title: '升级失败', icon: 'none' })
      } finally {
        this.upgrading = false
      }
    },
    writeRaw(buffer, retry = 3) {
      const deviceId = uni.getStorageSync('deviceId')
      return new Promise((resolve, reject) => {
        let attempt = 0
        const doWrite = () => {
          uni.writeBLECharacteristicValue({
            deviceId, serviceId: SERVICE_UUID, characteristicId: TX_UUID,
            value: buffer,
            success: () => resolve(),
            fail: (err) => {
              attempt++
              if (attempt <= retry) setTimeout(doWrite, 200)
              else reject(err)
            }
          })
        }
        doWrite()
      })
    },
    calcCrc(dv) {
      let c = 0
      for (let i = 0; i < 15; i++) c += dv.getUint8(i)
      return c & 0xFF
    },
    async sendOtaEnter() {
      const b = new ArrayBuffer(16)
      const d = new DataView(b)
      d.setUint8(0, 0x30)
      d.setUint8(1, 0x01)
      d.setUint8(15, this.calcCrc(d))
      await this.writeRaw(b)
      await new Promise(r => setTimeout(r, 500))
    },
    async sendOtaData(data) {
      const total = data.byteLength
      const chunks = Math.ceil(total / this.chunkSize)
      for (let i = 0; i < chunks; i++) {
        const start = i * this.chunkSize
        const end = Math.min(start + this.chunkSize, total)
        const chunk = data.slice(start, end)
        const len = chunk.byteLength
        const b = new ArrayBuffer(4 + len)
        const d = new DataView(b)
        d.setUint8(0, 0x31)
        d.setUint8(1, (i >> 8) & 0xFF)
        d.setUint8(2, i & 0xFF)
        d.setUint8(3, len & 0xFF)
        const u8 = new Uint8Array(b)
        u8.set(new Uint8Array(chunk), 4)
        await this.writeRaw(b)
        const progress = Math.round((i + 1) / chunks * 100)
        this.progress = progress
        this.progressHint = `发送中 ${i + 1}/${chunks}`
        if (i % 20 === 0) {
          await new Promise(r => setTimeout(r, 30))
        }
      }
    },
    async sendOtaFinish() {
      const b = new ArrayBuffer(16)
      const d = new DataView(b)
      d.setUint8(0, 0x32)
      d.setUint8(1, 0x01)
      d.setUint8(15, this.calcCrc(d))
      await this.writeRaw(b)
      this.progress = 100
      this.progressHint = '设备重启中...'
      await new Promise(r => setTimeout(r, 3000))
    }
  }
}
</script>

<style scoped lang="scss">
.ota-page { width: 100%; min-height: 100vh; background: #0a0f14; display: flex; flex-direction: column; }
.nav-bar { display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; margin-top: env(safe-area-inset-top); }
.nav-left, .nav-right { width: 80rpx; height: 80rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { flex: 1; text-align: center; font-size: 32rpx; font-weight: 600; color: #ffffff; }
.content { flex: 1; padding: 30rpx; }
.version-card { background: rgba(255,255,255,0.05); border-radius: 16rpx; padding: 24rpx; margin-bottom: 20rpx; }
.card-title { font-size: 24rpx; color: rgba(255,255,255,0.6); display: block; margin-bottom: 12rpx; }
.version-text { font-size: 32rpx; color: #ffffff; font-weight: 600; }
.btn-row { margin-top: 30rpx; }
.btn { height: 96rpx; border-radius: 48rpx; display: flex; align-items: center; justify-content: center; font-size: 30rpx; font-weight: 600; }
.btn.primary { background: #00C853; color: #ffffff; }
.progress-box { margin-top: 30rpx; display: flex; flex-direction: column; align-items: center; gap: 16rpx; }
.progress-text { font-size: 60rpx; font-weight: 800; color: #00E5FF; }
.progress-bg { width: 100%; height: 12rpx; background: rgba(255,255,255,0.1); border-radius: 6rpx; overflow: hidden; }
.progress-fill { height: 100%; background: #00E5FF; border-radius: 6rpx; transition: width 0.3s; }
.progress-hint { font-size: 24rpx; color: rgba(255,255,255,0.6); }
.tip-box { margin-top: 40rpx; padding: 24rpx; background: rgba(255,180,80,0.08); border-radius: 12rpx; display: flex; flex-direction: column; gap: 8rpx; }
.tip-text { font-size: 22rpx; color: rgba(255,180,80,0.9); line-height: 1.6; }
</style>