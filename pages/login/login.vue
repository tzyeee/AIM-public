<template>
  <view class="page" :style="{ backgroundImage: 'url(' + bgImage + ')' }">
    <view class="overlay"></view>

    <!-- 1. 启动页 -->
    <view class="view-section" v-if="currentView === 'splash'">
      <view class="logo-section">
        <image class="logo" :src="logoUrl" mode="aspectFit" />
        <text class="app-name">AIM</text>
        <text class="app-desc">Activity Is Medicine</text>
      </view>
      <view class="slogan">挑战自我，持续蜕变，活出健康好状态</view>
      <view class="bottom-action">
        <view class="btn-main" @click="goLogin"><text>登录 / 注册</text></view>
        <view class="agreement">
          <radio :checked="isAgreed" @click="isAgreed = !isAgreed" color="#C6FF00" style="transform:scale(0.7)" />
          <text>我已阅读并同意 <text class="link">用户协议</text> 和 <text class="link">隐私条款</text></text>
        </view>
      </view>
    </view>

    <!-- 2. 登录页 -->
    <view class="view-section" v-if="currentView === 'login'">
      <view class="nav-header">
        <text class="back" @click="goBackHome">←</text>
        <view class="titles">
          <text class="title-main">欢迎</text>
          <text class="title-sub">登录 / 注册</text>
        </view>
      </view>

      <view class="form-card">
        <view class="input-group">
          <text class="input-label">用户名</text>
          <view class="input-box">
            <input class="input-field" v-model="formData.username" maxlength="20" placeholder="3-20 位字母、数字或下划线" placeholder-style="color:#666" />
          </view>
        </view>

        <view class="input-group">
          <text class="input-label">密码</text>
          <view class="input-box row-box">
            <input class="input-field flex-1" v-model="formData.password" :password="!showPassword" maxlength="16" placeholder="8-16 位，含大小写字母和数字" placeholder-style="color:#666" />
            <view class="eye-btn" @click="showPassword = !showPassword">{{ showPassword ? '隐藏' : '显示' }}</view>
          </view>
        </view>

        <view class="btn-main" :class="{ disabled: isSubmitting }" @click="handleLogin">
          <text>{{ isSubmitting ? '处理中...' : '登录 / 注册' }}</text>
        </view>

        <view class="form-footer">
          <text class="footer-hint">密码 8-16 位，必须含大写、小写和数字，特殊字符仅支持 . 和 @</text>
          <text class="footer-hint" style="margin-top: 6px;">未注册的用户名将自动创建账号</text>
        </view>
      </view>

      <view class="admin-entry" @click="showAdminInput = !showAdminInput">
        <text v-if="!showAdminInput">管理员入口</text>
        <view v-else class="admin-panel">
          <input class="input-field admin-input" v-model="adminCode" type="password" placeholder="输入管理员密钥" />
          <text class="admin-btn" @click="handleAdminLogin">验证</text>
        </view>
      </view>
    </view>

    <!-- 3. 个人信息（首次必填 / 编辑模式） -->
    <view class="view-section" v-if="currentView === 'info'">
      <view class="info-card" v-if="isEditMode">
        <view class="info-row" @click="changeAvatar">
          <text class="row-label">修改头像</text>
          <view class="row-right">
            <view class="avatar-circle">
              <image v-if="avatarUrl" :src="avatarUrl" class="avatar-img" mode="aspectFill" />
              <text v-else style="color: #888; font-size: 24rpx;">头像</text>
            </view>
            <view class="arrow-right">→</view>
          </view>
        </view>
        <view class="info-row last-row" @click="editNickname">
          <text class="row-label">账号昵称</text>
          <view class="row-right">
            <text class="row-value">{{ userInfo.nickname || '未设置' }}</text>
            <view class="arrow-right">→</view>
          </view>
        </view>
      </view>

      <view class="info-card">
        <view class="info-row">
          <text class="row-label">佩戴者姓名</text>
          <view class="row-right">
            <input class="input-field input-right" v-model="personalInfo.name" maxlength="10" placeholder="" placeholder-style="color:#666" />
          </view>
        </view>

        <picker mode="date" :value="personalInfo.birthDate || today" start="1900-01-01" :end="today" @change="onBirthDateChange">
          <view class="info-row">
            <text class="row-label">出生日期</text>
            <view class="row-right">
              <text class="row-value">{{ personalInfo.birthDate || '选择' }}</text>
              <view class="arrow-right">→</view>
            </view>
          </view>
        </picker>
        <picker mode="selector" :range="genderOptions" :value="genderIndex" @change="onGenderChange">
          <view class="info-row">
            <text class="row-label">性别</text>
            <view class="row-right">
              <text class="row-value">{{ personalInfo.gender || '选择' }}</text>
              <view class="arrow-right">→</view>
            </view>
          </view>
        </picker>
        <picker mode="selector" :range="heightOptions" :value="heightIndex" @change="onHeightChange">
          <view class="info-row">
            <text class="row-label">身高</text>
            <view class="row-right">
              <text class="row-value">{{ personalInfo.height ? personalInfo.height + ' 厘米' : '选择' }}</text>
              <view class="arrow-right">→</view>
            </view>
          </view>
        </picker>
        <picker mode="selector" :range="weightOptions" :value="weightIndex" @change="onWeightChange">
          <view class="info-row">
            <text class="row-label">体重</text>
            <view class="row-right">
              <text class="row-value">{{ personalInfo.weight ? personalInfo.weight + ' 公斤' : '选择' }}</text>
              <view class="arrow-right">→</view>
            </view>
          </view>
        </picker>

        <!-- 静息心率（选填，整数 bpm，保存时四舍五入） -->
        <view class="info-row">
          <text class="row-label">静息心率</text>
          <view class="row-right">
            <input
              class="input-field input-right"
              v-model="personalInfo.hrRest"
              type="digit"
              placeholder="选填，如 60（整数）"
              placeholder-style="color:#666"
            />
            <text class="unit-text">bpm</text>
          </view>
        </view>

        <!-- 最大摄氧量（选填，允许小数） -->
        <view class="info-row last-row">
          <text class="row-label">最大摄氧量</text>
          <view class="row-right">
            <input
              class="input-field input-right"
              v-model="personalInfo.vo2max"
              type="digit"
              placeholder="选填，如 45"
              placeholder-style="color:#666"
            />
            <text class="unit-text">mL/kg/min</text>
          </view>
        </view>
      </view>

      <view class="info-card">
        <view class="info-row">
          <text class="row-label">登录账号</text>
          <view class="row-right">
            <text class="row-value">{{ userInfo.username || '未登录' }}</text>
          </view>
        </view>
        <view class="info-row last-row" @click="handleCancelAccount">
          <text class="row-label" style="color: #ff4d4f;">注销账号</text>
          <view class="row-right">
            <text class="row-value" style="color: #ff4d4f; font-size: 24rpx;">注销后无法恢复</text>
            <view class="arrow-right">→</view>
          </view>
        </view>
      </view>

      <view class="info-card" v-if="userInfo._id || userInfo.userId">
        <view class="info-row">
          <text class="row-label">绑定手环</text>
          <text class="row-value" style="font-size:24rpx;">{{ userInfo.boundDeviceMac || '未绑定' }}</text>
        </view>
        <view class="info-row last-row" @click="handleBandBinding">
          <text class="row-label" :style="{ color: userInfo.boundDeviceMac ? '#ff4d4f' : '#C6FF00' }">{{ unbindingBand ? '处理中...' : (userInfo.boundDeviceMac ? '解绑手环' : '绑定手环') }}</text>
          <view class="arrow-right">→</view>
        </view>
      </view>
      <text v-if="userInfo.boundDeviceMac" class="footer-hint">换手机登录同一账号无需解绑；解绑保留账号、个人资料和已上传历史。</text>

      <view class="btn-logout" @click="handleInfoAction">
        <text>{{ isSubmitting ? '保存中...' : (isEditMode ? '保存' : '下一步') }}</text>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, reactive, computed } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { applyAccountSession } from '@/utils/accountSession.js'
import { requestUnbindBand } from '@/utils/deviceBinding.js'
import { callCloud } from '@/utils/cloudCall.js'

async function callFn(name, data) {
  try {
    const res = await callCloud(name, data, {timeoutMs:15000})
    return (res && res.result) || { code: -1, msg: 'no result' }
  } catch (e) {
    return { code: Number(e?.code) || -1, msg: (e && (e.message || e.errMsg)) || String(e) }
  }
}

const PWD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d.@]{8,16}$/
function validatePassword(pwd) {
  if (!pwd) return '请输入密码'
  if (pwd.length < 8) return '密码至少 8 位'
  if (pwd.length > 16) return '密码最多 16 位'
  if (!PWD_RE.test(pwd)) return '密码需含大写、小写、数字，特殊字符仅支持 . 和 @'
  return ''
}

const autoLogin = ref(true)
const bgImage = ref('/static/4.jpg')
const logoUrl = ref('/static/1.png')
const currentView = ref('splash')
const isAgreed = ref(false)

const showAdminInput = ref(false)
const adminCode = ref('')

const formData = reactive({ username: '', password: '' })
const showPassword = ref(false)
const isSubmitting = ref(false)

// hrRest / vo2max 均为选填，input 双向绑定用字符串，提交时归一化为数字或 null
const personalInfo = reactive({
  name: '',
  birthDate: '',
  gender: '',
  height: '',
  weight: '',
  hrRest: '',
  vo2max: ''
})
const isEditMode = ref(false)
const userInfo = ref({})
const avatarUrl = ref('')
const unbindingBand = ref(false)
const handleBandBinding = async () => {
  if (unbindingBand.value || isSubmitting.value) return
  if (!userInfo.value.boundDeviceMac) return uni.navigateTo({ url: '/pages/pair-device/pair-device?from=bind' })
  unbindingBand.value = true
  try {
    const r = await requestUnbindBand()
    userInfo.value = uni.getStorageSync('userInfo') || {}
    if (!r.cancelled) uni.showToast({ title: r.unbound ? '手环已解绑' : '当前未绑定手环', icon: 'none' })
  } catch (e) { uni.showToast({ title: e.message || '解绑未完成，请重试', icon: 'none' }) }
  finally { unbindingBand.value = false }
}

const today = new Date().toISOString().split('T')[0]
const genderOptions = ['男', '女']
const heightOptions = Array.from({ length: 151 }, (_, i) => (100 + i) + 'cm')
const weightOptions = Array.from({ length: 241 }, (_, i) => (30 + i * 0.5).toFixed(1) + 'kg')

const genderIndex = computed(() => Math.max(0, genderOptions.indexOf(personalInfo.gender)))
const heightIndex = computed(() => personalInfo.height ? Math.max(0, heightOptions.indexOf(personalInfo.height + 'cm')) : 50)
const weightIndex = computed(() => personalInfo.weight ? Math.max(0, weightOptions.indexOf(Number(personalInfo.weight).toFixed(1) + 'kg')) : 40)

// 选填数字字段归一化：
// - '' / null / NaN / 非正数 一律转 null，防止污染缓存/数据库
// - isInt=true 时四舍五入取整（用于静息心率这类整数指标）
const normalizeOptionalNumber = (v, isInt = false) => {
  if (v === '' || v == null) return null
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return null
  return isInt ? Math.round(n) : n
}

const buildProfilePayload = () => ({
  name: personalInfo.name,
  birthDate: personalInfo.birthDate,
  gender: personalInfo.gender,
  height: personalInfo.height,
  weight: personalInfo.weight,
  hrRest: normalizeOptionalNumber(personalInfo.hrRest, true),  // ★ 整数（四舍五入）
  vo2max: normalizeOptionalNumber(personalInfo.vo2max, false) // 允许小数
})

async function syncDeviceActiveProfile(userId, token, firmwareMac, profileId) {
  if (!userId || !token || !firmwareMac || !profileId) return
  try {
    await callFn('deviceBind', {
      action: 'updateInfo',
      userId,
      token,
      firmwareMac: firmwareMac.toUpperCase(),
      profileId,
      partial: { activeProfileId: profileId }
    })
  } catch (e) {}
}

const goBackHome = () => {
  uni.reLaunch({ url: '/pages/index/index' })
}

onLoad(async (options) => {
  if (options && options.view === 'info') {
    currentView.value = 'info'
    if (options.edit === 'true') isEditMode.value = true

    const user = uni.getStorageSync('userInfo') || {}
    user.userId=user.userId||user._id||''
    user._id=user._id||user.userId
    userInfo.value = user

    const token = uni.getStorageSync('authToken') || ''
    if (token && user.userId && user.activeProfileId) {
      const r = await callFn('profileManage', { action: 'get', userId: user.userId, token, profileId: user.activeProfileId })
      if (r.code === 0 && r.data) {
        Object.assign(personalInfo, {
          name: r.data.name || '',
          birthDate: r.data.birthDate || '',
          gender: r.data.gender || '',
          height: r.data.height || '',
          weight: r.data.weight || '',
          hrRest: r.data.hrRest != null ? String(r.data.hrRest) : '',
          vo2max: r.data.vo2max != null ? String(r.data.vo2max) : ''
        })
      }
    } else {
      const cachedPersonal = uni.getStorageSync('personalInfo')
      if (cachedPersonal) {
        Object.assign(personalInfo, {
          name: cachedPersonal.name || '',
          birthDate: cachedPersonal.birthDate || '',
          gender: cachedPersonal.gender || '',
          height: cachedPersonal.height || '',
          weight: cachedPersonal.weight || '',
          hrRest: cachedPersonal.hrRest != null ? String(cachedPersonal.hrRest) : '',
          vo2max: cachedPersonal.vo2max != null ? String(cachedPersonal.vo2max) : ''
        })
      }
    }

    const cachedAvatar = uni.getStorageSync('userAvatar')
    if (cachedAvatar) avatarUrl.value = cachedAvatar
  } else if (options && options.action === 'login') {
    currentView.value = 'login'
  }
})

onShow(async () => {
  if (currentView.value === 'info') {
    userInfo.value = uni.getStorageSync('userInfo') || {}
    return
  }
  if (!autoLogin.value) return
  if (currentView.value !== 'splash' && currentView.value !== 'login') return

  const token = uni.getStorageSync('authToken')
  if (!token) {
    currentView.value = 'login'
    return
  }

  const r = await callFn('userAuth', { action: 'verify', token })
  if(r.code===401&&!uni.getStorageSync('authToken')){userInfo.value={};currentView.value='login';return}
  if (uni.getStorageSync('authToken') !== token) return
  if (r.code !== 0 && r.code !== 401) return
  if (r.code === 401) {
    uni.removeStorageSync('authToken')
    uni.removeStorageSync('userInfo')
    currentView.value = 'login'
    return
  }

  const d = r.data || {}
  const user = applyAccountSession(d, token)
  userInfo.value = user

  if (!d.boundDeviceMac) {
    uni.reLaunch({ url: '/pages/pair-device/pair-device?from=bind' })
    return
  }
  if (!d.activeProfileId) {
    currentView.value = 'info'
    return
  }
  uni.reLaunch({ url: '/pages/index/index' })
})

const goLogin = () => {
  if (!isAgreed.value) return uni.showToast({ title: '请先同意协议', icon: 'none' })
  currentView.value = 'login'
}

const handleLogin = async () => {
  if (isSubmitting.value) return
  const username = formData.username.trim()
  const password = formData.password

  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    return uni.showToast({ title: '用户名需 3-20 位字母、数字或下划线', icon: 'none' })
  }
  const pwdErr = validatePassword(password)
  if (pwdErr) return uni.showToast({ title: pwdErr, icon: 'none' })

  isSubmitting.value = true
  uni.showLoading({ title: '登录中', mask: true })

  try {
    let r = await callFn('userAuth', { action: 'login', username, password })
    if (r.code === 1001) {
      const reg = await callFn('userAuth', { action: 'register', username, password })
      if (reg.code !== 0 && reg.code !== 1003) throw new Error(reg.msg || '注册失败')
      r = await callFn('userAuth', { action: 'login', username, password })
    }
    if (r.code !== 0) throw new Error(r.msg || '用户名或密码错误')

    const d = r.data || {}
    const user = applyAccountSession(d, d.token)
    userInfo.value = user
    uni.hideLoading()

    if (!d.boundDeviceMac) {
      uni.showToast({ title: '请先绑定手环', icon: 'none' })
      setTimeout(() => uni.reLaunch({ url: '/pages/pair-device/pair-device?from=bind' }), 600)
      return
    }
    if (!d.activeProfileId) {
      currentView.value = 'info'
      return
    }

    const p = await callFn('profileManage', { action: 'get', userId: d.userId, token: d.token, profileId: d.activeProfileId })
    if (p.code === 0 && p.data) {
      Object.assign(personalInfo, {
        name: p.data.name || '',
        birthDate: p.data.birthDate || '',
        gender: p.data.gender || '',
        height: p.data.height || '',
        weight: p.data.weight || '',
        hrRest: p.data.hrRest != null ? String(p.data.hrRest) : '',
        vo2max: p.data.vo2max != null ? String(p.data.vo2max) : ''
      })
      uni.setStorageSync('personalInfo', { ...buildProfilePayload() })
    }
    uni.reLaunch({ url: '/pages/index/index' })
  } catch (e) {
    uni.hideLoading()
    uni.showToast({ title: e.message || '登录失败', icon: 'none' })
  } finally {
    isSubmitting.value = false
  }
}

const handleAdminLogin = () => {
  if (adminCode.value === 'PA001') {
    uni.setStorageSync('userInfo', { _id: 'admin001', username: 'PA001', role: 'super_admin' })
    uni.reLaunch({ url: '/pages/admin/activity/activity' })
  } else {
    uni.showToast({ title: '管理员密钥错误', icon: 'none' })
  }
}

const editNickname = async () => {
  uni.showModal({
    title: '修改账号昵称',
    editable: true,
    placeholderText: '请输入新昵称',
    success: async (res) => {
      if (!res.confirm || !res.content) return
      const next = res.content.trim()
      if (!next) return uni.showToast({ title: '昵称不能为空', icon: 'none' })

      const token = uni.getStorageSync('authToken')
      const user = uni.getStorageSync('userInfo') || {}
    user.userId=user.userId||user._id||''
    user._id=user._id||user.userId
      if (!token || !user.userId) return uni.showToast({ title: '登录已失效', icon: 'none' })

      uni.showLoading({ title: '保存中', mask: true })
      const r = await callFn('userAuth', { action: 'updateNickname', userId: user.userId, token, nickname: next })
      uni.hideLoading()

      if (r.code !== 0) return uni.showToast({ title: r.msg || '保存失败', icon: 'none' })

      user.nickname = next
      uni.setStorageSync('userInfo', user)
      userInfo.value = user
      uni.showToast({ title: '昵称已更新', icon: 'success' })
    }
  })
}

const handleInfoAction = async () => {
  // 必填校验（仅姓名 + 出生日期 + 性别 + 身高 + 体重；hrRest / vo2max 不校验必填）
  if (!personalInfo.name.trim()) return uni.showToast({ title: '请输入佩戴者姓名', icon: 'none' })
  if (!personalInfo.birthDate || !personalInfo.gender || !personalInfo.height || !personalInfo.weight) {
    return uni.showToast({ title: '请完善健康信息', icon: 'none' })
  }

  const token = uni.getStorageSync('authToken')
  const user = uni.getStorageSync('userInfo') || {}
    user.userId=user.userId||user._id||''
    user._id=user._id||user.userId
  if (!token || !user.userId) return uni.showToast({ title: '登录已失效，请重新登录', icon: 'none' })

  let profilePayload = buildProfilePayload()

  // 选填字段若填了但超范围，给出提示
  if (profilePayload.hrRest != null && (profilePayload.hrRest <= 0 || profilePayload.hrRest > 250)) {
    return uni.showToast({ title: '静息心率需在 1-250 之间', icon: 'none' })
  }
  if (profilePayload.vo2max != null && (profilePayload.vo2max <= 0 || profilePayload.vo2max > 100)) {
    return uni.showToast({ title: '最大摄氧量需在 1-100 之间', icon: 'none' })
  }

  isSubmitting.value = true
  uni.showLoading({ title: '保存中...', mask: true })

  try {
    if (!user.activeProfileId) {
      // 首次建档
      const r = await callFn('profileManage', { action: 'createAndActivate', userId: user.userId, token, profile: profilePayload })
      if (r.code !== 0) throw new Error(r.msg || '创建档案失败')

      if (r.data.profile) {
        for (const key of ['name','birthDate','gender','height','weight','hrRest','vo2max']) personalInfo[key] = r.data.profile[key] ?? ''
        profilePayload = buildProfilePayload()
      }
      user.activeProfileId = r.data.profileId
      uni.setStorageSync('userInfo', user)
      userInfo.value = user

      await syncDeviceActiveProfile(user.userId, token, user.boundDeviceMac, user.activeProfileId)
      uni.$emit('user-context-changed')

    } else {
      const r = await callFn('profileManage', {
        action: 'update',
        userId: user.userId,
        token,
        profileId: user.activeProfileId,
        profile: profilePayload
      })
      if (r.code !== 0) throw new Error(r.msg || '保存失败')

      if (r.data && r.data.isSwitched) {
        user.activeProfileId = r.data.newProfileId
        uni.setStorageSync('userInfo', user)
        userInfo.value = user
        await syncDeviceActiveProfile(user.userId, token, user.boundDeviceMac, user.activeProfileId)
        uni.$emit('user-context-changed')
        uni.showToast({ title: '已记录为新佩戴者，绑定当前手环', icon: 'none' })
      } else {
        uni.$emit('user-context-changed')
      }
    }

    uni.setStorageSync('personalInfo', { ...profilePayload })
    uni.hideLoading()

    setTimeout(() => {
      if (isEditMode.value) uni.navigateBack()
      else uni.reLaunch({ url: '/pages/index/index' })
    }, 800)

  } catch (e) {
    uni.hideLoading()
    uni.showToast({ title: e.message || '操作失败', icon: 'none' })
  } finally {
    isSubmitting.value = false
  }
}

const changeAvatar = () => {
  uni.chooseImage({
    count: 1,
    success: async (res) => {
      const tempPath = res.tempFilePaths[0]
      uni.showLoading({ title: '上传中', mask: true })
      try {
        const uploadRes = await uniCloud.uploadFile({ filePath: tempPath, cloudPath: `avatars/${userInfo.value.userId}_${Date.now()}.jpg` })
        avatarUrl.value = uploadRes.fileID
        uni.setStorageSync('userAvatar', avatarUrl.value)
        uni.showToast({ title: '头像已更新', icon: 'success' })
      } catch (e) {
        uni.showToast({ title: '上传失败', icon: 'none' })
      } finally {
        uni.hideLoading()
      }
    }
  })
}

const savePersonalInfo = () => { uni.setStorageSync('personalInfo', { ...buildProfilePayload() }) }
const onBirthDateChange = (e) => { personalInfo.birthDate = e.detail.value; savePersonalInfo() }
const onGenderChange = (e) => { personalInfo.gender = genderOptions[e.detail.value]; savePersonalInfo() }
const onHeightChange = (e) => { personalInfo.height = parseInt(heightOptions[e.detail.value].replace('cm', '')); savePersonalInfo() }
const onWeightChange = (e) => { personalInfo.weight = parseFloat(weightOptions[e.detail.value].replace('kg', '')); savePersonalInfo() }

const handleCancelAccount = () => {
  uni.showModal({
    title: '注销账号',
    content: '注销后所有数据将被清空且无法恢复，确定要继续吗？',
    confirmColor: '#ff4d4f',
    success: async (res) => {
      if (!res.confirm) return
      const token = uni.getStorageSync('authToken')
      const user = uni.getStorageSync('userInfo') || {}
    user.userId=user.userId||user._id||''
    user._id=user._id||user.userId

      if (token && user.userId) {
        uni.showLoading({ title: '注销中', mask: true })
        const r = await callFn('userAuth', { action: 'cancelAccount', userId: user.userId, token })
        uni.hideLoading()
        if (r.code !== 0) return uni.showToast({ title: r.msg || '注销失败', icon: 'none' })
      }

      uni.$emit('user-logout')
      uni.$emit('user-context-changed')
      uni.clearStorageSync()
      userInfo.value = {}
      avatarUrl.value = ''
      personalInfo.name = ''
      personalInfo.birthDate = ''
      personalInfo.gender = ''
      personalInfo.height = ''
      personalInfo.weight = ''
      personalInfo.hrRest = ''
      personalInfo.vo2max = ''

      uni.reLaunch({ url: '/pages/index/index' })
      uni.showToast({ title: '账号已注销', icon: 'none' })
    }
  })
}
</script>

<style scoped>
.page { position: relative; min-height: 100vh; background-size: cover; background-position: center; background-attachment: fixed; display: flex; flex-direction: column; align-items: center; justify-content: center; box-sizing: border-box; overflow: hidden; }
.overlay { position: absolute; top: 0; left: 0; right: 0; bottom: 0; background: linear-gradient(to bottom, rgba(0,0,0,0.7), rgba(18,18,18,0.95)); z-index: 1; }
.view-section { position: relative; z-index: 2; width: 100%; max-width: 400px; padding: 40px 24px; box-sizing: border-box; display: flex; flex-direction: column; min-height: 100vh; justify-content: center; }

.logo-section { display: flex; flex-direction: column; align-items: center; margin-bottom: 20px; }
.logo { width: 80px; height: 80px; border-radius: 20px; background: #fff; box-shadow: 0 4px 12px rgba(198, 255, 0, 0.15); }
.app-name { font-size: 24px; font-weight: 700; color: #fff; margin-top: 14px; }
.app-desc { font-size: 12px; color: #aaa; margin-top: 4px; letter-spacing: 1px; }
.slogan { color: #fff; font-size: 18px; font-weight: 500; line-height: 1.6; margin-bottom: 40px; text-align: left; }
.bottom-action { width: 100%; }
.agreement { display: flex; align-items: center; justify-content: center; margin-top: 20px; font-size: 12px; color: #aaa; }
.agreement .link { color: #C6FF00; }

.btn-main { width: 100%; height: 50px; background: #C6FF00; border-radius: 25px; display: flex; align-items: center; justify-content: center; color: #000; font-size: 16px; font-weight: 600; margin-bottom: 16px; }
.btn-main:active { opacity: 0.8; }
.btn-main.disabled { opacity: 0.5; pointer-events: none; }

.nav-header { display: flex; align-items: center; margin-bottom: 30px; }
.back { font-size: 24px; color: #fff; margin-right: 16px; }
.title-main { font-size: 24px; font-weight: 700; color: #fff; }
.title-sub { font-size: 14px; color: #aaa; display: block; }

.form-card { width: 100%; }
.input-group { margin-bottom: 18px; }
.input-label { font-size: 13px; color: #aaa; display: block; margin-bottom: 8px; }
.input-box { display: flex; align-items: center; background: #1E1E1E; border-radius: 12px; padding: 0 14px; height: 48px; }
.input-field { flex: 1; height: 100%; background: transparent; border: none; color: #fff; font-size: 14px; outline: none; }
.form-footer { text-align: center; margin-top: 16px; display: flex; flex-direction: column; gap: 4px; }
.footer-hint { font-size: 12px; color: #888; line-height: 1.5; }
.link { font-size: 13px; color: #C6FF00; }

.row-box { padding-right: 6px; }
.eye-btn { padding: 0 12px; height: 36px; background: rgba(198, 255, 0, 0.15); color: #C6FF00; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 500; }
.eye-btn:active { opacity: 0.7; }

.info-card { background-color: #1E1E1E; border-radius: 24rpx; padding: 0 32rpx; margin-bottom: 30rpx; }
.info-row { display: flex; justify-content: space-between; align-items: center; padding: 32rpx 0; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
.info-row:last-child, .last-row { border-bottom: none; }
.row-label { font-size: 30rpx; color: #ffffff; white-space: nowrap; }
.row-right { display: flex; align-items: center; flex: 1; justify-content: flex-end; }
.row-value { font-size: 28rpx; color: #888888; }
.arrow-right { color: #C6FF00; font-size: 32rpx; margin-left: 12rpx; font-weight: 600; }
.avatar-circle { width: 80rpx; height: 80rpx; border-radius: 50%; background-color: #333; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.avatar-img { width: 100%; height: 100%; }
.btn-logout { width: 100%; height: 90rpx; background: #C6FF00; border-radius: 45rpx; display: flex; align-items: center; justify-content: center; color: #000; font-size: 32rpx; font-weight: 600; margin-top: 60rpx; }
.btn-logout:active { opacity: 0.8; }

.input-right { text-align: right; }
.unit-text { font-size: 24rpx; color: #888; margin-left: 8rpx; }

.admin-entry { margin-top: 30px; text-align: center; font-size: 12px; color: #555; }
.admin-panel { display: flex; justify-content: center; align-items: center; margin-top: 10px; }
.admin-input { background: #1E1E1E; border-radius: 8px; height: 36px; padding: 0 10px; width: 140px; color: #fff; font-size: 13px; margin-right: 8px; }
.admin-btn { background: #C6FF00; color: #000; padding: 0 16px; border-radius: 8px; height: 36px; line-height: 36px; font-size: 13px; font-weight: 600; }

.flex-1 { flex: 1; }
</style>