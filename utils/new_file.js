import { repairHrMinutes } from './hrBackfill.js'

import {
  SERVICE,
  TX,
  RX,
  frame,
  clockFrame,
  dateKey,
  deviceTime,
  parseHistory,
  HistoryDecoder,
  uint32,
  float32,
  decodeBcd,
  notificationFrameLength
} from './bleProtocol.js'

import {
  setBleWriter,
  setBleConnectedChecker,
  setSharedDeviceId
} from './bleShared.js'

import {
  setUserId as setHistoryUser,
  syncSleep,
  syncStepSegments,
  syncSportRecord,
  retryPendingSportRecords
} from './cloudHistorySync.js'

import {
  setUserId as setQueryUser,
  invalidateStepCache
} from './cloudQuery.js'

import {
  setUserId as setSportUser,
  push as pushSport,
  flushNow as flushSport,
  setSessionStartAt,
  setSessionSportMode
} from './sportLive.js'

import {
  setUserId as setSportHistoryUser,
  syncSportHistoryPage
} from './cloudSportHistorySync.js'

import {
  setUserId as setErrorUser,
  reportError
} from './errorReport.js'

const state = {
  connected: false,
  connecting: false,
  ready: false,
  deviceId: '',
  mac: '',
  name: '',
  sport: false,
  syncing: false
}

let initialized = false
let epoch = 0
let desired = false
let paused = false
let writer = Promise.resolve()
let syncTask = null

let activePage = null
let controlWaiter = null
let poll = null
let reconnectTimer = null
let logId = ''

let ctx = {
  uid: 'anonymous',
  pid: '',
  mac: '',
  token: ''
}

let stepBase = null
let sportBase = null
let sportLastElapsed = 0

let stepBuckets = new Map()
let hrBuckets = new Map()
let flushChain = Promise.resolve()
let receiveBuffer = new Uint8Array(0)
let notifyId = RX

const api = (name, args = {}) =>
  new Promise((resolve, reject) => {
    let done = false

    const timer = setTimeout(() => {
      if (!done) {
        done = true
        reject(new Error(`${name}_TIMEOUT`))
      }
    }, 15000)

    const finish = (fn, value) => {
      if (done) return

      done = true
      clearTimeout(timer)
      fn(value)
    }

    try {
      uni[name]({
        ...args,
        success: r => finish(resolve, r),
        fail: e => finish(reject, e)
      })
    } catch (e) {
      finish(reject, e)
    }
  })

const delay = ms =>
  new Promise(r => setTimeout(r, ms))

const normalizeMac = v =>
  String(v || '')
    .replace(/[^a-fA-F0-9]/g, '')
    .toUpperCase()
    .match(/.{2}/g)
    ?.join(':') || ''

const snapshot = () => ({ ...ctx })

const validCtx = c =>
  c.uid &&
  c.uid !== 'anonymous' &&
  c.pid &&
  c.mac

const sameCtx = c =>
  c.uid === ctx.uid &&
  c.pid === ctx.pid &&
  c.mac === ctx.mac

const cloud = async (name, data) => {
  const res = await uniCloud.callFunction({
    name,
    data
  })

  const r = res.result || {}

  if (r.code !== 0) {
    throw new Error(`${name}: ${r.msg || r.code}`)
  }

  return r
}

function publish() {
  uni.$emit('ble-state', { ...state })
}

export const getBleState = () => ({ ...state })

function trace(direction, bytes) {
  // Bounded raw evidence; no auth tokens.
  const rows =
    uni.getStorageSync('ble_diagnostics_v2') || []

  rows.push({
    at: Date.now(),
    direction,
    mac: state.mac,
    hex: Array.from(
      bytes,
      b => b.toString(16).padStart(2, '0')
    ).join(' '),
    length: bytes.length
  })

  if (rows.length > 160) {
    rows.splice(0, rows.length - 160)
  }

  uni.setStorageSync('ble_diagnostics_v2', rows)
}

function cancelPending(reason) {
  const err = new Error(reason)

  if (activePage) {
    activePage.reject(err)
    activePage = null
  }

  if (controlWaiter) {
    controlWaiter.reject(err)
    controlWaiter = null
  }

  receiveBuffer = new Uint8Array(0)
}

export function refreshBleContext() {
  const u = uni.getStorageSync('userInfo') || {}

  const next = {
    uid: u._id || u.userId || 'anonymous',
    pid: u.activeProfileId || '',
    mac: normalizeMac(u.boundDeviceMac),
    token: uni.getStorageSync('authToken') || ''
  }

  const changed = !sameCtx(next)

  if (changed) {
    const saved =
      uni.getStorageSync('sport_active_session')

    if (
      saved &&
      (
        saved.userId !== next.uid ||
        saved.profileId !== next.pid ||
        saved.firmwareMac !== next.mac
      )
    ) {
      for (const k of [
        'sport_active_session',
        'sport_ui_state',
        'live_sport_sample',
        'vo2max_manual_override',
        'live_steps',
        'live_steps_date',
        'live_calories',
        'live_distance',
        'live_hr',
        'live_hr_ts',
        'step_daily_history'
      ]) {
        uni.removeStorageSync(k)
      }
    }

    const identityChanged =
      ctx.uid !== next.uid ||
      (state.mac && next.mac !== state.mac)

    epoch++
    cancelPending('CONTEXT_CHANGED')

    stepBuckets.clear()
    hrBuckets.clear()

    stepBase = null
    sportBase = null

    invalidateStepCache()

    if (identityChanged && state.deviceId) {
      disconnectBle().catch(e =>
        reportError('ble.context.disconnect', e)
      )
    }
  }

  ctx = next

  setHistoryUser(ctx.uid)
  setQueryUser(ctx.uid)
  setSportUser(ctx.uid)
  setSportHistoryUser(ctx.uid)
  setErrorUser(ctx.uid)

  if (validCtx(ctx)) {
    retryPendingSportRecords().catch(e =>
      reportError('sport.retry', e)
    )
  }

  if (changed && state.ready && validCtx(ctx)) {
    syncHistory().catch(e =>
      reportError('ble.sync', e)
    )
  }
}

export function initializeBle() {
  if (initialized) return

  initialized = true
  refreshBleContext()

  setBleWriter(send)

  setBleConnectedChecker(
    () => state.connected && state.ready
  )

  uni.onBLECharacteristicValueChange(onValue)

  uni.onBLEConnectionStateChange(res => {
    if (
      res.deviceId !== state.deviceId ||
      res.connected
    ) {
      return
    }

    flushLive().catch(e =>
      reportError('ble.flush', e)
    )

    epoch++
    cancelPending('DISCONNECTED')

    state.connected = false
    state.ready = false
    state.connecting = false
    state.sport = false

    if (poll) {
      clearInterval(poll)
      poll = null
    }

    uni.setStorageSync('bleConnected', false)
    setSharedDeviceId('')

    publish()
    uni.$emit('ble-connection-lost', {})

    if (desired && !reconnectTimer) {
      const id = state.deviceId

      reconnectTimer = setTimeout(() => {
        reconnectTimer = null

        if (desired) {
          connectBle({
            deviceId: id,
            name: state.name
          }).catch(e =>
            reportError('ble.reconnect', e)
          )
        }
      }, 4000)
    }
  })

  uni.$on(
    'user-context-changed',
    refreshBleContext
  )

  uni.$on('user-logout', () => {
    ctx = {
      uid: 'anonymous',
      pid: '',
      mac: '',
      token: ''
    }

    disconnectBle().catch(e =>
      reportError('ble.logout', e)
    )
  })

  uni.$on('force-stop-all-sync', () =>
    disconnectBle().catch(e =>
      reportError('ble.stop', e)
    )
  )

  uni.$on('ble-force-stop-background-sync', () => {
    paused = true
  })

  uni.$on('ble-resume-background-sync', () => {
    paused = false

    syncHistory().catch(e =>
      reportError('ble.sync', e)
    )
  })

  uni.$on('sport-started', () => {
    state.sport = true
    paused = true
    setSessionSportMode(true)
  })

  uni.$on('sport-stopped', () => {
    state.sport = false
    paused = false

    flushLive()
      .then(() => syncHistory())
      .catch(e =>
        reportError('ble.sport.end', e)
      )
  })

  for (const event of [
    'step-need-total-pull',
    'step-need-full-backfill',
    'start-full-history-step-sync',
    'hr-need-full-backfill',
    'start-full-history-hr-sync',
    'sleep-need-full-backfill'
  ]) {
    uni.$on(event, () =>
      syncHistory({ force: true }).catch(e =>
        reportError('ble.sync', e)
      )
    )
  }

  uni.$on('flush-hr09', () =>
    flushLive().catch(e =>
      reportError('ble.flush', e)
    )
  )

  uni.onAppHide(() => {
    flushLive().catch(e =>
      reportError('ble.flush', e)
    )

    flushSport().catch(e =>
      reportError('sport.flush', e)
    )
  })
}

export async function ensureBluetooth() {
  initializeBle()

  try {
    return await api('openBluetoothAdapter', {
      mode: 'central'
    })
  } catch (e) {
    reportError('ble.adapter', e)
    throw e
  }
}

export async function scanDevices(handler) {
  await ensureBluetooth()

  uni.onBluetoothDeviceFound(handler)

  await api('startBluetoothDevicesDiscovery', {
    allowDuplicatesKey: false
  })
}

export function stopScan(handler) {
  if (handler) {
    uni.offBluetoothDeviceFound(handler)
  }

  uni.stopBluetoothDevicesDiscovery({
    fail: () => {}
  })
}

export function send(buffer, retry = 1) {
  const a = new Uint8Array(buffer)
  const mine = epoch
  const id = state.deviceId

  const task = async () => {
    if (
      mine !== epoch ||
      !state.connected ||
      !id
    ) {
      throw new Error('BLE_NOT_CONNECTED')
    }

    // Drain the already-sent history response
    // before switching the device to exercise.
    if (
      a[0] === 0x19 &&
      activePage?.requestSent
    ) {
      await activePage.done
    }

    if (mine !== epoch || !state.connected) {
      throw new Error('STALE_BLE_COMMAND')
    }

    if (activePage?.cmd === a[0]) {
      activePage.requestSent = true
    }

    if (a[0] === 0x19) {
      state.sportCommand = a[1]
      state.sportCommandAt = Date.now()

      if (a[1] === 2) {
        state.sportPaused = true
      }

      if (a[1] === 3) {
        state.sportPaused = false
      }

      if (a[1] === 1) {
        state.sport = false
        state.sportPaused = false
        sportBase = null
        sportLastElapsed = 0
        state.sportStartedAt = Date.now()
      }
    }

    trace('TX', a)

    for (let i = 0; ; i++) {
      if (mine !== epoch) {
        throw new Error('STALE_BLE_COMMAND')
      }

      try {
        await api('writeBLECharacteristicValue', {
          deviceId: id,
          serviceId: SERVICE,
          characteristicId: TX,
          value: buffer
        })

        break
      } catch (e) {
        if (i >= retry) throw e
        await delay(150)
      }
    }

    await delay(100)

    return true
  }

  const p = writer.then(task)
  writer = p.catch(() => {})

  return p
}

function control(cmd, buffer, timeout = 7000) {
  if (controlWaiter) {
    return Promise.reject(
      new Error('CONTROL_BUSY')
    )
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (controlWaiter?.cmd === cmd) {
        controlWaiter = null

        reject(
          new Error(
            `CONTROL_TIMEOUT_${cmd.toString(16)}`
          )
        )
      }
    }, timeout)

    controlWaiter = {
      cmd,

      resolve: a => {
        clearTimeout(timer)
        resolve(a)
      },

      reject: e => {
        clearTimeout(timer)
        reject(e)
      }
    }

    send(buffer).catch(e => {
      if (controlWaiter?.cmd === cmd) {
        const w = controlWaiter
        controlWaiter = null
        w.reject(e)
      }
    })
  })
}

export async function connectBle(
  device,
  { replaceBinding = false } = {}
) {
  initializeBle()

  if (state.connecting) {
    throw new Error('BLE_CONNECTING')
  }

  if (
    state.ready &&
    state.deviceId === device.deviceId
  ) {
    return getBleState()
  }

  await disconnectBle()
  await ensureBluetooth()
  refreshBleContext()

  if (
    ctx.uid === 'anonymous' ||
    !ctx.token
  ) {
    throw new Error('请先登录')
  }

  desired = true

  state.connecting = true
  state.deviceId = device.deviceId
  state.name = device.name || 'JCV8B'

  publish()

  const owner = ctx.uid

  try {
    await api('createBLEConnection', {
      deviceId: state.deviceId,
      timeout: 12000
    })

    state.connected = true

    const services = await api(
      'getBLEDeviceServices',
      {
        deviceId: state.deviceId
      }
    )

    if (
      !services.services.some(
        s => s.uuid.toUpperCase() === SERVICE
      )
    ) {
      throw new Error('未找到手环服务 FFF0')
    }

    const chars = await api(
      'getBLEDeviceCharacteristics',
      {
        deviceId: state.deviceId,
        serviceId: SERVICE
      }
    )

    const rx = chars.characteristics.find(
      c =>
        c.uuid.toUpperCase() === RX &&
        (
          c.properties.notify ||
          c.properties.indicate
        )
    )

    const tx = chars.characteristics.find(
      c =>
        c.uuid.toUpperCase() === TX &&
        (
          c.properties.write ||
          c.properties.writeNoResponse
        )
    )

    if (!rx || !tx) {
      throw new Error(
        '未找到 FFF6/FFF7 读写特征'
      )
    }

    notifyId = rx.uuid

    await api(
      'notifyBLECharacteristicValueChange',
      {
        deviceId: state.deviceId,
        serviceId: SERVICE,
        characteristicId: notifyId,
        state: true
      }
    )

    const macPacket = await control(
      0x22,
      frame(0x22)
    )

    const mac = Array.from(
      macPacket.slice(1, 7),
      b => b.toString(16).padStart(2, '0')
    ).join(':').toUpperCase()

    if (
      mac === '00:00:00:00:00:00' ||
      owner !== ctx.uid
    ) {
      throw new Error(
        '设备身份无效或账号已切换'
      )
    }

    const bound = await cloud(
      'deviceBind',
      {
        action: 'getBound',
        userId: ctx.uid,
        token: ctx.token
      }
    )

    const old = normalizeMac(
      bound.data?.firmwareMac
    )

    if (
      old &&
      old !== mac &&
      !replaceBinding
    ) {
      throw new Error(
        '账号已绑定其他手环，请确认更换后再连接'
      )
    }

    await cloud('deviceBind', {
      action: 'bind',
      userId: ctx.uid,
      token: ctx.token,
      firmwareMac: mac,
      displayName: state.name,
      forceRebind: replaceBinding
    })

    const u =
      uni.getStorageSync('userInfo') || {}

    u.boundDeviceMac = mac
    uni.setStorageSync('userInfo', u)

    state.mac = mac
    ctx.mac = mac

    uni.setStorageSync('firmwareMac', mac)

    uni.setStorageSync(
      `ble_device_${ctx.uid}_${mac}`,
      {
        deviceId: state.deviceId,
        name: state.name
      }
    )

    uni.setStorageSync(
      'device_info_cache',
      {
        macAddress: mac,
        name: state.name
      }
    )

    // Preserve the original 0x01 BCD format,
    // but require the device acknowledgement.
    const clockPacket = clockFrame()
    const clockSentAt = Date.now()

    const clockReply = await control(
      0x01,
      clockPacket
    )

    uni.setStorageSync(
      'ble_calibration_v2',
      {
        mac,
        sentAt: clockSentAt,
        ackAt: Date.now(),
        request: Array.from(
          new Uint8Array(clockPacket)
        ),
        reply: Array.from(clockReply)
      }
    )

    state.ready = true
    state.connecting = false

    setSharedDeviceId(state.deviceId)
    uni.setStorageSync('bleConnected', true)

    await send(frame(0x09, [1]))
    await send(frame(0x13))
    await send(frame(0x27))

    const info = uni.getSystemInfoSync()

    const log = await cloud(
      'connectionLog',
      {
        action: 'logConnect',
        userId: ctx.uid,
        token: ctx.token,
        firmwareMac: mac,
        profileId: ctx.pid,
        platform: info.platform,
        deviceModel: info.model
      }
    ).catch(e => {
      reportError('ble.log', e)
      return {}
    })

    logId = log.data?.logId || ''

    poll = setInterval(() => {
      flushLive().catch(e =>
        reportError('ble.flush', e)
      )

      if (!paused && !state.sport) {
        syncHistory().catch(e =>
          reportError('ble.sync', e)
        )
      }
    }, 5 * 60000)

    publish()

    uni.$emit('ble-connected', {
      deviceId: state.deviceId,
      name: state.name,
      firmwareMac: mac
    })

    uni.$emit('user-context-changed')

    syncHistory().catch(e =>
      reportError('ble.sync', e)
    )

    return getBleState()
  } catch (e) {
    desired = false

    await disconnectBle()

    reportError('ble.connect', e)
    uni.$emit('ble-connect-failed', e)

    throw e
  }
}

export async function resumeBoundDevice() {
  initializeBle()
  refreshBleContext()

  if (
    !ctx.mac ||
    !ctx.token ||
    state.connected ||
    state.connecting
  ) {
    return
  }

  const cached = uni.getStorageSync(
    `ble_device_${ctx.uid}_${ctx.mac}`
  )

  if (cached?.deviceId) {
    return connectBle(cached)
  }
}

export async function disconnectBle() {
  desired = false
  epoch++

  cancelPending('DISCONNECTED')

  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }

  if (poll) {
    clearInterval(poll)
    poll = null
  }

  const id = state.deviceId
  const c = snapshot()
  const oldLog = logId

  logId = ''

  await flushLive().catch(e =>
    reportError('ble.flush', e)
  )

  await flushSport().catch(e =>
    reportError('sport.flush', e)
  )

  state.connected = false
  state.ready = false
  state.connecting = false
  state.sport = false
  state.deviceId = ''
  state.mac = ''

  paused = false
  stepBase = null
  sportBase = null
  receiveBuffer = new Uint8Array(0)

  setSharedDeviceId('')
  uni.setStorageSync('bleConnected', false)

  publish()

  if (id) {
    await api('closeBLEConnection', {
      deviceId: id
    }).catch(() => {})
  }

  if (oldLog) {
    await cloud('connectionLog', {
      action: 'logDisconnect',
      logId: oldLog,
      userId: c.uid,
      token: c.token
    }).catch(e =>
      reportError('ble.log', e)
    )
  }
}

function addSteps(ts, n, source) {
  if (n <= 0) return

  const minute =
    Math.floor(ts / 60000) * 60000

  const key = `${minute}_${source}`

  const b = stepBuckets.get(key) || {
    ts: minute,
    steps: 0,
    source
  }

  b.steps += n
  stepBuckets.set(key, b)
}

function addHr(ts, hr, source) {
  if (hr < 1 || hr > 250) return

  const minute =
    Math.floor(ts / 60000) * 60000

  const b = hrBuckets.get(minute) || {
    ts: minute,
    samples: []
  }

  b.samples.push({
    v: hr,
    sec: Math.floor(ts / 1000) % 60,
    src: source
  })

  hrBuckets.set(minute, b)
}

export function flushLive() {
  const c = snapshot()

  if (!validCtx(c)) {
    return Promise.resolve()
  }

  const steps = Array.from(
    stepBuckets.values(),
    b => ({ ...b })
  )

  const hrs = Array.from(
    hrBuckets.values(),
    b => ({
      ts: b.ts,
      samples: b.samples.slice()
    })
  )

  const job = async () => {
    for (const b of steps) {
      try {
        await cloud('stepSync', {
          action: 'syncRealtimeMinute',
          payload: {
            userId: c.uid,
            firmwareMac: c.mac,
            profileId: c.pid,
            ...b
          }
        })

        const key = `${b.ts}_${b.source}`

        if (
          sameCtx(c) &&
          b.ts <
            Math.floor(Date.now() / 60000) * 60000 &&
          stepBuckets.get(key)?.steps === b.steps
        ) {
          stepBuckets.delete(key)
        }
      } catch (e) {
        reportError('steps.flush', e)
      }
    }

    if (hrs.length) {
      try {
        await cloud(
          'fillHrMinuteFrom09',
          {
            userId: c.uid,
            firmwareMac: c.mac,
            profileId: c.pid,
            docs: hrs
          }
        )

        if (sameCtx(c)) {
          for (const b of hrs) {
            if (
              b.ts <
                Math.floor(Date.now() / 60000) * 60000 &&
              hrBuckets.get(b.ts)?.samples.length ===
                b.samples.length
            ) {
              hrBuckets.delete(b.ts)
            }
          }
        }
      } catch (e) {
        reportError('hr.flush', e)
      }
    }

    invalidateStepCache()
  }

  const p = flushChain.then(job)

  flushChain = p.catch(() => {})

  return p
}

function onValue(res) {
  if (
    res.deviceId !== state.deviceId ||
    String(res.characteristicId).toUpperCase() !==
      notifyId.toUpperCase()
  ) {
    return
  }

  const a = new Uint8Array(res.value)

  trace('RX', a)

  try {
    // A history continuation owns its buffer.
    if (
      activePage &&
      (
        activePage.decoder.pending.length ||
        a[0] === activePage.cmd
      )
    ) {
      if (activePage.decoder.push(a)) {
        const p = activePage
        activePage = null

        p.resolve(p.decoder.records)
      }

      return
    }

    const m = new Uint8Array(
      receiveBuffer.length + a.length
    )

    m.set(receiveBuffer)
    m.set(a, receiveBuffer.length)

    receiveBuffer = m

    while (receiveBuffer.length) {
      const cmd = receiveBuffer[0]

      const size =
        notificationFrameLength(receiveBuffer)

      if (receiveBuffer.length < size) {
        return
      }

      const one = receiveBuffer.slice(0, size)

      receiveBuffer =
        receiveBuffer.slice(size)

      if (
        cmd !== 0x09 &&
        cmd !== 0x18 &&
        one.slice(0, 15).reduce(
          (s, v) => s + v,
          0
        ) % 256 !== one[15]
      ) {
        throw new Error(
          'CONTROL_CRC_MISMATCH'
        )
      }

      if (
        controlWaiter &&
        cmd === controlWaiter.cmd
      ) {
        const w = controlWaiter
        controlWaiter = null

        w.resolve(one)
      }

      handleControl(one)
    }
  } catch (e) {
    receiveBuffer = new Uint8Array(0)

    if (activePage) {
      const p = activePage
      activePage = null

      p.reject(e)
    }

    reportError(
      'ble.dispatch',
      e,
      {
        cmd: a[0],
        length: a.length
      }
    )
  }
}

function handleControl(a) {
  const cmd = a[0]
  const now = Date.now()

  if (cmd === 0x09) {
    if (!state.ready) return

    const steps = uint32(a, 1)
    const cal = uint32(a, 5) / 100
    const dist = uint32(a, 9) / 100
    const hr = a[22]

    if (
      stepBase &&
      stepBase.day === dateKey(now) &&
      steps >= stepBase.steps
    ) {
      addSteps(
        now,
        steps - stepBase.steps,
        '0x09'
      )
    }

    stepBase = {
      day: dateKey(now),
      steps
    }

    uni.setStorageSync('live_steps', steps)

    uni.setStorageSync(
      'live_steps_date',
      dateKey(now)
    )

    uni.setStorageSync('live_calories', cal)
    uni.setStorageSync('live_distance', dist)

    if (hr > 0 && hr <= 250) {
      uni.setStorageSync('live_hr', hr)
      uni.setStorageSync('live_hr_ts', now)
    }

    addHr(now, hr, '0x09')

    uni.$emit('ble-realtime', {
      source: 'realtime-0x09',
      hr,
      steps,
      calories: cal,
      distance: dist,
      ts: now
    })
  } else if (cmd === 0x19) {
    const action = state.sportCommand

    if (action === 1) {
      if (a[1] === 1) {
        state.sport = true

        const t = deviceTime(a, 2)

        setSessionStartAt(t)
        setSessionSportMode(true)

        uni.$emit('sport-start-ok', {
          devStartTs: t
        })
      } else {
        uni.$emit('sport-start-failed', {
          reason: 'device_busy'
        })
      }
    } else if (action === 5) {
      uni.$emit('sport-status-ok', {
        status: a[1],
        mode: a[2],
        startTs: deviceTime(a, 3)
      })
    }
  } else if (cmd === 0x18) {
    if (a[1] === 255) {
      state.sport = false

      flushLive().catch(e =>
        reportError('ble.flush', e)
      )

      uni.$emit('sport-auto-stopped', {
        reason: a[2],
        source: '0x18'
      })

      return
    }

    if (
      a[1] === 170 &&
      a.length === 16
    ) {
      uni.$emit('sport-inactive-warning', {
        level: a[2]
      })

      return
    }

    if (
      !state.sport ||
      state.sportPaused
    ) {
      return
    }

    const hr = a[1]
    const steps = uint32(a, 2)
    const calories = float32(a, 6)
    const elapsed = uint32(a, 10)
    const distance = float32(a, 14)

    if (
      !Number.isFinite(calories) ||
      !Number.isFinite(distance) ||
      calories < 0 ||
      distance < 0
    ) {
      throw new Error(
        'INVALID_SPORT_FRAME'
      )
    }

    if (
      sportBase !== null &&
      steps >= sportBase
    ) {
      addSteps(
        now,
        steps - sportBase,
        '0x18'
      )
    } else if (
      sportBase === null &&
      elapsed < 30
    ) {
      addSteps(
        now,
        steps,
        '0x18'
      )
    }

    sportBase = steps
    sportLastElapsed = elapsed

    addHr(now, hr, '0x18')

    if (hr > 0 && hr <= 250) {
      uni.setStorageSync('live_hr', hr)
      uni.setStorageSync('live_hr_ts', now)
    }

    pushSport({
      hr,
      steps,
      calories,
      distance,
      elapsed
    })

    uni.setStorageSync(
      'live_sport_sample',
      {
        hr,
        steps,
        calories,
        distance,
        elapsed,
        ts: now,
        mac: ctx.mac,
        profileId: ctx.pid
      }
    )

    uni.$emit('ble-realtime', {
      source: 'sport',
      hr,
      sportSteps: steps,
      sportCalories: calories,
      sportDistance: distance,
      sportElapsed: elapsed,
      ts: now
    })
  } else if (
    cmd === 0x13 ||
    cmd === 0x27
  ) {
    const partial = cmd === 0x13
      ? {
          batteryLevel: a[1],
          chargingState: a[2]
        }
      : {
          firmwareVersion: Array.from(
            a.slice(1, 5),
            decodeBcd
          ).join('.')
        }

    const cached =
      uni.getStorageSync('device_info_cache') || {}

    uni.setStorageSync(
      'device_info_cache',
      {
        ...cached,
        ...partial
      }
    )

    if (ctx.mac) {
      cloud('deviceBind', {
        action: 'updateInfo',
        userId: ctx.uid,
        token: ctx.token,
        firmwareMac: ctx.mac,
        profileId: ctx.pid,
        partial
      }).catch(e =>
        reportError('ble.info', e)
      )
    }
  }

  if (
    (stepBuckets.size || hrBuckets.size) &&
    now - (state.lastFlush || 0) > 60000
  ) {
    state.lastFlush = now

    flushLive().catch(e =>
      reportError('ble.flush', e)
    )
  }
}

function readPage(
  cmd,
  mode,
  startTs = 0
) {
  const promise = new Promise(
    (resolve, reject) => {
      const timer = setTimeout(() => {
        if (activePage?.cmd === cmd) {
          activePage = null

          reject(
            new Error(
              `HISTORY_TIMEOUT_${cmd.toString(16)}`
            )
          )
        }
      }, 20000)

      activePage = {
        cmd,
        decoder: new HistoryDecoder(cmd),

        resolve: r => {
          clearTimeout(timer)
          resolve(r)
        },

        reject: e => {
          clearTimeout(timer)
          reject(e)
        }
      }

      let payload = [
        mode,
        0, 0, 0, 0, 0, 0, 0, 0, 0
      ]

      if (
        mode === 0 &&
        startTs > 0
      ) {
        const a = new Uint8Array(
          clockFrame(startTs)
        )

        payload = [
          mode,
          0,
          0,
          ...a.slice(1, 7),
          0
        ]
      }

      send(
        frame(cmd, payload)
      ).catch(e => {
        if (activePage?.cmd === cmd) {
          const p = activePage
          activePage = null

          p.reject(e)
        }
      })
    }
  )

  if (activePage?.cmd === cmd) {
    activePage.done = promise.then(
      () => {},
      () => {}
    )
  }

  return promise
}

async function saveHistory(
  cmd,
  packets,
  c
) {
  const rows = []

  for (const a of packets) {
    try {
      const r = parseHistory(cmd, a)

      if (
        r.startTs &&
        r.startTs > Date.now() + 86400000
      ) {
        throw new Error(
          'FUTURE_DEVICE_TIMESTAMP'
        )
      }

      rows.push(r)
    } catch (e) {
      reportError(
        'ble.history.invalid',
        e,
        {
          cmd,
          hex: Array.from(a)
            .map(
              v => v.toString(16).padStart(2, '0')
            )
            .join(' ')
        }
      )

      throw e
    }
  }

  if (!rows.length) return 0

  if (cmd === 0x51) {
    await cloud('stepSync', {
      action: 'syncDailyTotalBatch',
      payload: {
        userId: c.uid,
        firmwareMac: c.mac,
        profileId: c.pid,
        records: rows.map(r => ({
          ...r,
          exerciseMinutes:
            Math.round(r.exerciseSec / 60)
        }))
      }
    })
  } else if (cmd === 0x52) {
    await syncStepSegments(rows)
  } else if (
    cmd === 0x53 ||
    cmd === 0x6B
  ) {
    await syncSleep(rows)
  } else if (cmd === 0x54) {
    const docs = rows.map((r, index) => ({
      deviceTimeHex: Array.from(
        packets[index].slice(3, 9),
        b => b.toString(16).padStart(2, '0')
      ).join(' '),

      decoderVersion: 'AIM-fix-20261117',
      receivedAt: Date.now(),
      userId: c.uid,
      firmwareMac: c.mac,
      profileId: c.pid,
      ts: r.startTs,
      dateKey: dateKey(r.startTs),
      dataId: r.id,
      arrayDynamicHR: r.hrs,
      intervalSec: 5,
      source: '0x54'
    }))

    const r = await cloud(
      'hrRaw54Sync',
      {
        docs,
        query: {
          userId: c.uid,
          firmwareMac: c.mac,
          profileId: c.pid
        }
      }
    )

    if (r.errors || r.skippedTs) {
      throw new Error(
        'HR_RAW_PARTIAL_WRITE'
      )
    }

    const lo = Math.min(
      ...rows.map(r => r.startTs)
    )

    const hi = Math.max(
      ...rows.map(r => r.startTs)
    ) + 75000

    await repairHrMinutes(c, lo, hi)
  } else if (cmd === 0x5C) {
    const r =
      await syncSportHistoryPage(rows)

    if (r.code !== 0 || r.failed) {
      throw new Error(
        r.msg || 'SPORT_HISTORY_PARTIAL_WRITE'
      )
    }
  }

  invalidateStepCache()

  return rows.length
}

export function syncHistory({
  force = false
} = {}) {
  if (syncTask) return syncTask

  if (
    !state.ready ||
    paused ||
    state.sport ||
    !validCtx(ctx)
  ) {
    return Promise.resolve()
  }

  const mine = epoch
  const c = snapshot()

  state.syncing = true
  publish()

  const jobs = [
    ['每日步数', 0x51],
    ['离线步数', 0x52],
    ['历史心率', 0x54],
    ['睡眠分期', 0x53],
    ['睡眠活动', 0x6B],
    ['运动历史', 0x5C]
  ]

  syncTask = (async () => {
    for (let i = 0; i < jobs.length; i++) {
      if (
        mine !== epoch ||
        paused ||
        state.sport ||
        !state.ready
      ) {
        break
      }

      const [name, cmd] = jobs[i]

      const cursorKey =
        `ble_cursor_v2_${c.uid}_${c.pid}_${c.mac}_${cmd}`

      const cursor = force
        ? 0
        : Number(
            uni.getStorageSync(cursorKey)
          ) || 0

      let newest = cursor
      let total = 0
      let reason = 'done'

      const begin = Date.now()
      const seen = new Set()

      uni.$emit('sync-progress', {
        current: i,
        total: jobs.length,
        name
      })

      try {
        for (
          let page = 0;
          page < 500;
          page++
        ) {
          if (
            mine !== epoch ||
            paused ||
            state.sport
          ) {
            throw new Error(
              'SYNC_INTERRUPTED'
            )
          }

          const packets = await readPage(
            cmd,
            page === 0 ? 0 : 2,
            page === 0 && cursor
              ? cursor - 86400000
              : 0
          )

          if (
            mine !== epoch ||
            !sameCtx(c)
          ) {
            throw new Error(
              'CONTEXT_CHANGED'
            )
          }

          if (!packets.length) break

          const fingerprint = packets
            .map(
              a => Array.from(a).join(',')
            )
            .join('|')

          if (seen.has(fingerprint)) {
            throw new Error(
              'DEVICE_REPEATED_PAGE'
            )
          }

          seen.add(fingerprint)

          total += await saveHistory(
            cmd,
            packets,
            c
          )

          if (cmd !== 0x51) {
            for (const a of packets) {
              newest = Math.max(
                newest,
                parseHistory(cmd, a).startTs
              )
            }
          }

          if (
            cmd === 0x51 ||
            packets.length < 50
          ) {
            break
          }

          if (page === 499) {
            throw new Error(
              'HISTORY_PAGE_LIMIT'
            )
          }

          await delay(150)
        }

        if (
          newest &&
          cmd !== 0x51
        ) {
          uni.setStorageSync(
            cursorKey,
            newest
          )
        }

        const event =
          cmd === 0x54
            ? 'hr-sync-done'
            : cmd === 0x52
              ? 'step-full-history-sync-done'
              : cmd === 0x51
                ? 'step-total-sync-done'
                : cmd === 0x5C
                  ? 'sport-history-sync-done'
                  : 'sleep-sync-done'

        uni.$emit(event, {
          total,
          reason: cmd === 0x54
            ? 'full-history-done'
            : 'done'
        })
      } catch (e) {
        reason = e.message

        reportError(
          'ble.history',
          e,
          {
            cmd,
            total
          }
        )

        if (
          mine !== epoch ||
          paused
        ) {
          break
        }
      }

      await cloud('syncLogWrite', {
        userId: c.uid,
        firmwareMac: c.mac,
        profileId: c.pid,
        taskName: name,
        startTime: begin,
        endTime: Date.now(),

        status: reason === 'done'
          ? 'success'
          : 'partial',

        recordsCount: total,
        endFlag: reason === 'done',

        errorMessage: reason === 'done'
          ? ''
          : reason
      }).catch(e =>
        reportError('ble.sync.log', e)
      )
    }
  })().finally(() => {
    syncTask = null
    state.syncing = false

    publish()

    uni.$emit('sync-progress', {
      current: 0,
      total: 0,
      name: ''
    })
  })

  return syncTask
}

export async function rebuildCloudHr() {
  const c = snapshot()

  if (!validCtx(c)) {
    throw new Error(
      '请先登录并选择佩戴者档案'
    )
  }

  return repairHrMinutes(
    c,
    Date.now() - 14 * 86400000,
    Date.now()
  )
}