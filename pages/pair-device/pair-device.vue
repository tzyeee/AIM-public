<template>
  <view class="pair-page">
    <view class="nav">
      <text @click="goBack">‹ 返回</text>
      <text>配对手环</text>

      <text
        class="search-icon"
        @click="scan"
        v-if="!current.ready && !current.connecting"
      >
        ↻
      </text>

      <text v-else></text>
    </view>

    <view class="search-area" v-if="!current.ready">
      <text class="status">
        {{
          current.connecting
            ? '正在连接并确认设备身份…'
            : scanning
              ? '正在搜寻您的手环…'
              : '点击雷达重新搜索'
        }}
      </text>

      <view
        class="radar"
        :class="{ scanning: scanning || current.connecting }"
        @click="scan"
      >
        <view class="ring outer"></view>
        <view class="ring middle"></view>
        <view class="ring inner"></view>

        <view
          class="sweep"
          v-if="scanning || current.connecting"
        ></view>

        <view class="center">
          <text>
            {{ current.connecting ? '连接中' : devices.length }}
          </text>
        </view>
      </view>

      <text class="hint">
        请开启手机蓝牙，将手环靠近手机
      </text>

      <view
        class="device-list"
        v-if="devices.length && !current.connecting"
      >
        <text class="list-title">发现以下设备</text>

        <view
          class="device"
          v-for="device in devices"
          :key="device.deviceId"
          @click="connect(device)"
        >
          <view class="device-info">
            <text>
              {{ device.name || device.localName || 'JCV8B' }}
            </text>

            <text class="signal">
              信号 {{ device.RSSI }} dBm
            </text>
          </view>

          <text class="arrow">›</text>
        </view>
      </view>
    </view>

    <view class="connected" v-else>
      <view class="check">✓</view>
      <text class="success">连接成功</text>

      <text class="device-name">{{ current.name }}</text>
      <text class="hint">{{ current.mac }}</text>

      <button class="done" @click="finish">
        完成
      </button>

      <button class="disconnect" @click="disconnect">
        断开连接
      </button>
    </view>

    <text v-if="message" class="error">
      {{ message }}
    </text>
  </view>
</template>

<script>
import {
  getBleState,
  scanDevices,
  stopScan,
  connectBle,
  disconnectBle
} from '@/utils/bleManager.js'

export default {
  data: () => ({
    current: getBleState(),
    devices: [],
    scanning: false,
    message: ''
  }),

  onLoad() {
    this.onState = s => {
      this.current = s

      if (s.ready) {
        this.endScan()
      }
    }

    this.onFound = res => {
      for (const d of res.devices || []) {
        const name = d.name || d.localName || ''

        if (!/JCV8/i.test(name)) continue

        const i = this.devices.findIndex(
          x => x.deviceId === d.deviceId
        )

        if (i < 0) {
          this.devices.push(d)
        } else {
          this.devices.splice(i, 1, d)
        }
      }
    }

    uni.$on('ble-state', this.onState)
  },

  onShow() {
    this.pageVisible = true

    const u = uni.getStorageSync('userInfo') || {}

    if (
      !uni.getStorageSync('authToken') ||
      !(u._id || u.userId)
    ) {
      uni.reLaunch({
        url: '/pages/login/login?action=login'
      })
      return
    }

    this.current = getBleState()

    if (!this.current.ready && !this.current.connecting) {
      this.scan()
    }
  },

  onHide() {
    this.pageVisible = false
    this.endScan()
  },

  onUnload() {
    this.pageVisible = false
    this.endScan()
    uni.$off('ble-state', this.onState)
  },

  methods: {
    endScan() {
      if (this.scanTimer) {
        clearTimeout(this.scanTimer)
        this.scanTimer = null
      }

      stopScan(this.onFound)
      this.scanning = false
    },

    async scan() {
      if (
        !this.pageVisible ||
        this.scanning ||
        this.current.connecting ||
        this.current.ready
      ) {
        return
      }

      this.endScan()
      this.message = ''
      this.devices = []
      this.scanning = true

      try {
        await scanDevices(this.onFound)

        if (!this.pageVisible) {
          this.endScan()
          return
        }

        this.scanTimer = setTimeout(
          () => this.endScan(),
          20000
        )
      } catch (e) {
        this.endScan()

        this.message =
          e.errMsg ||
          e.message ||
          '请开启蓝牙并检查微信蓝牙权限'
      }
    },

    async connect(device, replaceBinding = false) {
      if (this.current.connecting) return

      this.endScan()
      this.message = ''

      try {
        await connectBle(device, {
          replaceBinding
        })
      } catch (e) {
        if (!this.pageVisible) return

        this.message =
          e.message ||
          e.errMsg ||
          '连接失败'

        if (this.message.includes('确认更换')) {
          uni.showModal({
            title: '更换绑定手环',
            content:
              '当前账号绑定了另一只手环。确认后更换绑定，原手环历史数据保留。',

            success: r => {
              if (r.confirm && this.pageVisible) {
                this.connect(device, true)
              }
            }
          })
        }
      }
    },

    async disconnect() {
      try {
        await disconnectBle()
        this.current = getBleState()
        this.scan()
      } catch (e) {
        this.message = e.message || '断开失败'
      }
    },

    finish() {
      const u = uni.getStorageSync('userInfo') || {}

      uni.reLaunch({
        url: u.activeProfileId
          ? '/pages/index/index'
          : '/pages/login/login?view=info'
      })
    },

    goBack() {
      if (getCurrentPages().length > 1) {
        uni.navigateBack()
      } else {
        this.finish()
      }
    }
  }
}
</script>

<style scoped>
.pair-page {
  min-height: 100vh;
  box-sizing: border-box;
  background: #0b0f1a;
  color: #fff;
  padding: calc(env(safe-area-inset-top) + 24rpx) 36rpx 50rpx;
}

.nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 90rpx;
  font-size: 32rpx;
}

.nav > text:first-child,
.nav > text:last-child {
  width: 120rpx;
}

.nav > text:last-child {
  text-align: right;
}

.search-icon {
  font-size: 46rpx;
}

.search-area,
.connected {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.status {
  margin: 65rpx 0 35rpx;
  font-size: 30rpx;
}

.radar {
  position: relative;
  width: 480rpx;
  height: 480rpx;
  margin: 20rpx auto 40rpx;
  border-radius: 50%;
  overflow: hidden;
  background: radial-gradient(
    circle,
    rgba(0, 229, 255, 0.08),
    transparent
  );
}

.ring {
  position: absolute;
  border: 2rpx solid rgba(0, 229, 255, 0.25);
  border-radius: 50%;
  box-sizing: border-box;
}

.outer {
  inset: 0;
}

.middle {
  inset: 70rpx;
}

.inner {
  inset: 140rpx;
}

.center {
  position: absolute;
  left: 190rpx;
  top: 190rpx;
  width: 100rpx;
  height: 100rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #123744;
  color: #00e5ff;
  font-size: 30rpx;
  z-index: 2;
}

.sweep {
  position: absolute;
  left: 50%;
  top: 0;
  width: 50%;
  height: 50%;
  transform-origin: left bottom;
  background: linear-gradient(
    35deg,
    transparent,
    rgba(0, 229, 255, 0.35)
  );
  animation: rotate 2.5s linear infinite;
}

.scanning .ring {
  animation: pulse 2.5s ease-in-out infinite;
}

.hint {
  font-size: 26rpx;
  color: #a4b0c3;
  line-height: 1.8;
}

.device-list {
  margin-top: 55rpx;
  padding: 30rpx;
  width: 100%;
  box-sizing: border-box;
  background: #182230;
  border-radius: 24rpx;
}

.list-title {
  font-size: 28rpx;
  color: #a4b0c3;
}

.device {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #2a3c4a;
}

.device-info {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}

.signal {
  font-size: 24rpx;
  color: #91a2b6;
}

.arrow {
  font-size: 45rpx;
  color: #00e5ff;
}

.connected {
  padding-top: 100rpx;
}

.check {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 140rpx;
  height: 140rpx;
  border-radius: 50%;
  background: rgba(82, 196, 26, 0.15);
  color: #52c41a;
  font-size: 90rpx;
}

.success {
  font-size: 44rpx;
  margin: 35rpx 0;
}

.device-name {
  font-size: 32rpx;
  margin-bottom: 12rpx;
}

button {
  width: 100%;
  font-size: 30rpx;
  border-radius: 50rpx;
}

.done {
  margin-top: 90rpx;
  background: #00c8df;
  color: #09202a;
}

.disconnect {
  margin-top: 30rpx;
  background: #202b3c;
  color: #fff;
}

.error {
  display: block;
  color: #ffb5aa;
  margin-top: 35rpx;
  text-align: center;
  line-height: 1.7;
}

@keyframes rotate {
  to {
    transform: rotate(360deg);
  }
}

@keyframes pulse {
  50% {
    border-color: rgba(0, 229, 255, 0.6);
  }
}
</style>