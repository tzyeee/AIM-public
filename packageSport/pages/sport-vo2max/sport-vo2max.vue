<template>
  <view class="vo2-page">
    <view class="nav-bar">
      <view class="nav-left" @click="goBack">
        <uni-icons type="arrowleft" size="22" color="#ffffff" />
      </view>
      <text class="nav-title">最大摄氧量测试</text>
      <view class="nav-right"></view>
    </view>

    <view class="step-bar">
      <view
        v-for="(s, i) in steps"
        :key="i"
        class="step-item"
        :class="{ active: stepIndex >= i, current: stepIndex === i }"
      >
        <view class="step-dot">{{ i + 1 }}</view>
        <text class="step-name">{{ s }}</text>
      </view>
    </view>

    <scroll-view v-if="stepIndex === 0" class="content" scroll-y>
      <view class="profile-summary" :class="{ warn: !hasProfile }">
        <text class="profile-text">
          {{ hasProfile ? '当前个人信息：' + profileSummary : '请先在「我的 - 个人资料」中完善个人信息' }}
        </text>
      </view>

      <view class="hr-threshold-card">
        <view class="threshold-head">
          <text class="threshold-title">心率阈值参考</text>
          <view class="threshold-actions">
            <text class="threshold-source">{{ hrThresholdSourceText }}</text>
            <view class="refresh-btn" @click="forceRefreshHrThreshold">
              <text class="refresh-text">刷新</text>
            </view>
          </view>
        </view>
        <view class="threshold-grid">
          <view class="threshold-item">
            <text class="threshold-label">HRmax</text>
            <text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrMax) }}</text>
            <text class="threshold-unit">bpm</text>
          </view>
          <view class="threshold-item vt1">
            <text class="threshold-label">HR_VT1</text>
            <text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrVt1) }}</text>
            <text class="threshold-unit">bpm</text>
          </view>
          <view class="threshold-item vt2">
            <text class="threshold-label">HR_VT2</text>
            <text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrVt2) }}</text>
            <text class="threshold-unit">bpm</text>
          </view>
        </view>
        <view class="threshold-zones">
          <text class="zone-line">恢复区：≤ {{ formatThreshold(hrThresholdDisplay.hrVt1) }} bpm</text>
          <text class="zone-line">有氧区：{{ formatThreshold(hrThresholdDisplay.hrVt1) }} ~ {{ formatThreshold(hrThresholdDisplay.hrVt2) }} bpm</text>
          <text class="zone-line">无氧区：{{ formatThreshold(hrThresholdDisplay.hrVt2) }} ~ {{ formatThreshold(hrThresholdDisplay.hrMax) }} bpm</text>
        </view>
        <text v-if="hrThresholds?.warning" class="threshold-warning">⚠️ {{ hrThresholds.warning }}</text>
        <text class="threshold-formula">HR_VT1 = 4.866 + 0.405×HRmax + 0.542×HRrest；HR_VT2 = −2.606 + 0.773×HRmax + 0.254×HRrest；HRmax = 208 − 0.7×年龄</text>
      </view>
      <view v-if="!hrThresholds" class="hr-threshold-empty">
        <text class="empty-text">{{ hrRestSourceText }}</text>
      </view>

      <view class="ble-warning" v-if="!bleReady">
        <text class="ble-warning-text">⚠️ 检测到设备未连接，请先到「配对设备」页面连接手环后再开始测试</text>
      </view>

      <view class="section-title">可选测试项目</view>

      <view v-if="availableTests.length === 0" class="empty-tip">
        暂无匹配的测试项目，请先完善个人信息
      </view>

      <view
        v-for="t in availableTests"
        :key="t.id"
        class="test-card"
        :class="{ selected: selectedTestId === t.id }"
        @click="selectTest(t.id)"
      >
        <view class="test-head">
          <text class="test-name">{{ t.name }}</text>
          <view class="test-age-badge">{{ t.ageMin }}–{{ t.ageMax }} 岁</view>
        </view>
        <text class="test-sub">{{ t.subtitle }}</text>

        <view class="test-target">
          <text class="test-target-label">适用人群：</text>
          <text class="test-target-value">{{ t.target }}</text>
        </view>

        <view class="guide-block">
          <text class="guide-title">测试前指导</text>
          <view v-for="(g, gi) in t.guide" :key="gi" class="guide-item">
            <text class="guide-dot">{{ gi + 1 }}.</text>
            <text class="guide-text">{{ g }}</text>
          </view>
        </view>

        <text class="test-note">说明：{{ t.note }}</text>
      </view>

      <view class="btn-row">
        <view
          class="btn primary"
          :class="{ disabled: !selectedTestId }"
          @click="goStepTest"
        >
          <text>开始测试</text>
        </view>
      </view>

      <view class="history-section" v-if="historyList.length > 0">
        <view class="section-sub-title" style="margin-top: 40rpx;">历史测试记录</view>
        <view class="history-card" v-for="h in historyList" :key="h._id">
          <view class="history-left">
            <text class="history-name">{{ h.testName }}</text>
            <text class="history-date">{{ h.dateKey }}</text>
          </view>
          <view class="history-right">
            <text class="history-val">{{ (Number(h.vo2max) || 0).toFixed(2) }}</text>
            <view class="history-tags">
              <text class="history-level" :class="getLevelClass(h.adviceLevel)">{{ h.adviceLevel }}</text>
              <text v-if="h.vo2Source" class="source-badge" :class="'source-' + h.vo2Source">{{ sourceText(h.vo2Source) }}</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>

    <scroll-view v-if="stepIndex === 1" class="content" scroll-y>
      <view class="section-title">{{ currentTest?.name }}</view>

      <view class="hr-threshold-card compact">
        <view class="threshold-head">
          <text class="threshold-title">心率阈值参考</text>
          <view class="threshold-actions">
            <text class="threshold-source">{{ hrThresholdSourceText }}</text>
            <view v-if="!testRunning && !testStarting" class="refresh-btn" @click="forceRefreshHrThreshold"><text class="refresh-text">刷新</text></view>
          </view>
        </view>
        <view class="threshold-grid">
          <view class="threshold-item"><text class="threshold-label">HRmax</text><text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrMax) }}</text><text class="threshold-unit">bpm</text></view>
          <view class="threshold-item vt1"><text class="threshold-label">HR_VT1</text><text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrVt1) }}</text><text class="threshold-unit">bpm</text></view>
          <view class="threshold-item vt2"><text class="threshold-label">HR_VT2</text><text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrVt2) }}</text><text class="threshold-unit">bpm</text></view>
        </view>
        <text class="threshold-formula">{{ hrRestSourceText }}</text>
      </view>

      <view class="live-panel">
        <view class="live-row">
          <text class="live-label">时长</text>
          <text class="live-value">
            {{ formatDuration(testElapsed) }}
            <text v-if="currentTest?.duration" class="muted">
              / {{ formatDuration(currentTest.duration) }}
            </text>
          </text>
        </view>
        <view class="live-row">
          <text class="live-label">心率</text>
          <text class="live-value hr">{{ liveHr || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">步数</text>
          <text class="live-value">{{ liveSteps }}</text>
        </view>
        <view class="live-row">
          <text class="live-label">卡路里</text>
          <text class="live-value">{{ liveCalories.toFixed(2) }} kcal</text>
        </view>
        <view class="live-row">
          <text class="live-label">距离</text>
          <text class="live-value">{{ liveDistance.toFixed(2) }} km</text>
        </view>
        <view class="live-row">
          <text class="live-label">最大心率</text>
          <text class="live-value">{{ hrMax || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">平均心率</text>
          <text class="live-value">{{ hrAvg || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">{{ hrRestLabel }}</text>
          <text class="live-value">{{ hrRest || '--' }} bpm</text>
        </view>
        <view class="live-row">
          <text class="live-label">运动模式</text>
          <text class="live-value">{{ isSportModeRef ? '已开启' : (testRunning ? '实时测量记录中' : '未开启') }}</text>
        </view>
      </view>

      <view class="rest-hint" v-if="testRunning && liveSteps === 0 && testElapsed >= 20">
        <text class="rest-hint-text">手环当前报告0步，收到计步更新后将自动显示。</text>
      </view>

      <view class="progress-bar" v-if="currentTest?.duration">
        <view class="progress-fill" :style="{ width: progressPct + '%' }"></view>
      </view>

      <view v-if="testStarting" class="btn-row">
        <view class="btn ghost"><text>正在开启手环运动模式…</text></view>
      </view>
      <view v-else-if="testRunning" class="btn-row">
        <view class="btn danger" @click="stopTest"><text>结束测试</text></view>
        <view v-if="currentTest?.id === 'six_mwt'" class="btn ghost" @click="notifyRest">
          <text>提示休息</text>
        </view>
      </view>
      <view v-else class="btn-row">
        <view class="btn primary" @click="startTest"><text>开始记录</text></view>
        <view class="btn ghost" @click="backToSelectTest"><text>返回</text></view>
      </view>

      <view class="rest-hint" v-if="currentTest?.id === 'six_mwt' && testRunning">
        <text class="rest-hint-text">感觉累时请点上方「提示休息」，计时不会停止</text>
      </view>

      <view class="ref-card" v-if="currentTest">
        <view class="ref-title">本测试公式参考</view>
        <text class="ref-formula">{{ currentTest.formula }}</text>
        <text v-if="currentTest.formula2" class="ref-formula">{{ currentTest.formula2 }}</text>
        <text class="ref-note">{{ currentTest.note }}</text>
      </view>
    </scroll-view>

    <scroll-view v-if="stepIndex === 2" class="content" scroll-y>
      <view class="section-title">测试结果</view>

      <view class="result-summary">
        <view class="result-row"><text>测试项目</text><text>{{ currentTest?.name }}</text></view>
        <view class="result-row" v-if="currentTest?.duration">
          <text>时长</text><text>{{ formatDuration(testElapsed) }}</text>
        </view>
        <view class="result-row"><text>距离</text><text>{{ liveDistance.toFixed(2) }} km</text></view>
        <view class="result-row" v-if="avgPaceText"><text>平均配速</text><text>{{ avgPaceText }}</text></view>
        <view class="result-row"><text>平均心率</text><text>{{ hrAvg || '--' }} bpm</text></view>
        <view class="result-row"><text>最大心率</text><text>{{ hrMax || '--' }} bpm</text></view>
        <view class="result-row"><text>步数</text><text>{{ liveSteps }}</text></view>
        <view class="result-row"><text>卡路里</text><text>{{ liveCalories.toFixed(2) }} kcal</text></view>
      </view>

      <view class="hr-threshold-card compact">
        <view class="threshold-head">
          <text class="threshold-title">心率阈值</text>
          <view class="threshold-actions">
            <text class="threshold-source">{{ hrThresholdSourceText }}</text>
            <view class="refresh-btn" @click="forceRefreshHrThreshold">
              <text class="refresh-text">刷新</text>
            </view>
          </view>
        </view>
        <view class="threshold-grid">
          <view class="threshold-item vt1">
            <text class="threshold-label">HR_VT1</text>
            <text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrVt1) }}</text>
            <text class="threshold-unit">bpm</text>
          </view>
          <view class="threshold-item vt2">
            <text class="threshold-label">HR_VT2</text>
            <text class="threshold-value">{{ formatThreshold(hrThresholdDisplay.hrVt2) }}</text>
            <text class="threshold-unit">bpm</text>
          </view>
        </view>
        <text v-if="hrThresholds?.warning" class="threshold-warning">⚠️ {{ hrThresholds.warning }}</text>
        <text v-if="!hrThresholds" class="threshold-formula">{{ hrRestSourceText }}</text>
      </view>

      <view v-if="currentTest?.id === 'run_2km'" class="hr-valid-tip" :class="hrValidClass">
        <text>{{ hrValidText }}</text>
      </view>

      <view class="section-sub-title">手动录入 / 确认测量值</view>
      <view v-if="calcFailure" class="hr-valid-tip warn"><text>{{ calcFailure }}</text></view>
      <text class="field-tip">提示：设备距离基于步数推算，通常有 5~15% 偏差，请对照实际场地距离核对后手动修正 D / T 值。</text>
      <view v-for="m in currentTest?.inputs || []" :key="m.key" class="field">
        <text class="field-label">{{ m.label }}</text>
        <view class="input-row">
          <input
            class="field-input"
            type="digit"
            :value="measurements[m.key] ?? ''"
            @input="onMeasurementInput(m.key, $event)"
            :placeholder="getMeasurementPlaceholder(m)"
          />
          <text class="field-unit">{{ m.unit }}</text>
        </view>
        <text v-if="m.key === 'HRrest'" class="hex-preview">
          {{ hrRestSourceText }}
        </text>
      </view>

      <view class="section-sub-title">可选：手动填写最大摄氧量</view>
      <view class="priority-hint">
        <text class="priority-line">· 测试计算成功 → 采用测试结果（忽略手动值、忽略档案）</text>
        <text class="priority-line">· 测试计算失败 → 手动填写优先；未填写则回退到个人档案</text>
        <text class="priority-line">· 都无数据 → 提示手动填写</text>
      </view>
      <text class="field-tip">
        {{ manualVo2maxHint }}
      </text>
      <view class="field">
        <text class="field-label">最大摄氧量 VO₂max</text>
        <view class="input-row">
          <input
            class="field-input"
            type="digit"
            :value="manualVo2max ?? ''"
            @input="onVo2maxInput"
            :placeholder="getVo2maxPlaceholder()"
          />
          <text class="field-unit">mL/kg/min</text>
        </view>
      </view>

      <view v-if="currentTest?.id === 'run_2km'" class="monthly-card">
        <view class="monthly-head">
          <text class="monthly-title">本月 2 公里修正值</text>
          <text v-if="monthlyLoading" class="monthly-loading">加载中...</text>
        </view>
        <view v-if="monthlyData && monthlyData.vo2max != null" class="monthly-body">
          <view v-if="!monthlyData.isFullSample" class="monthly-badge">
            <text class="badge-text">仅供参考</text>
            <text class="badge-desc">本月仅 {{ monthlyData.count }} 次有效记录，满 3 次为完整样本</text>
          </view>
          <text class="monthly-value">{{ monthlyData.vo2max.toFixed(2) }}</text>
          <text class="monthly-unit">mL·kg⁻¹·min⁻¹</text>
          <text class="monthly-desc">
            {{ monthlyData.isFullSample
              ? `基于本月 ${monthlyData.count} 次有效记录（取平均 HR_V 最高的 3 次）`
              : `基于本月 ${monthlyData.count} 次有效记录取平均（不足 3 次，仅供参考）` }}
          </text>
          <view class="monthly-records">
            <view v-for="(r, idx) in monthlyData.records" :key="r._id || idx" class="monthly-record">
              <text class="record-date">{{ r.dateKey }}</text>
              <text class="record-hr">HR_V {{ r.hrAvg }}</text>
              <text class="record-vo2">{{ r.vo2max.toFixed(2) }}</text>
            </view>
          </view>
          <view class="monthly-actions">
            <view class="btn-mini" @click="applyMonthlyVo2max">
              <text>填入手动值</text>
            </view>
          </view>
        </view>
        <view v-else-if="!monthlyLoading" class="monthly-empty">
          <text class="monthly-empty-text">{{ monthlyData?.reason || '本月暂无有效记录（需至少 1 次，每次 ≥10 分钟）' }}</text>
        </view>
      </view>

      <view class="btn-row">
        <view class="btn ghost" @click="backToSelectTest"><text>重选项目</text></view>
        <view class="btn primary" @click="calcResult"><text>计算 VO₂max</text></view>
      </view>

      <view v-if="vo2Result != null" class="result-card">
        <text class="result-label">最大摄氧量</text>
        <text class="result-value">{{ vo2Result.toFixed(2) }}</text>
        <text class="result-unit">mL·kg⁻¹·min⁻¹</text>

        <view class="advice-block">
          <view class="advice-head">
            <text class="advice-level">水平：{{ advice.level }}</text>
            <text v-if="vo2Source" class="source-tag" :class="'source-' + vo2Source">
              来源：{{ sourceText(vo2Source) }}
            </text>
          </view>
          <text class="advice-text">{{ advice.advice }}</text>
        </view>

        <view class="result-formula">
          <text class="result-formula-label">使用公式</text>
          <text class="result-formula-value">{{ currentTest?.formula }}</text>
        </view>

        <view class="result-actions">
          <view class="btn primary" @click="saveResult"><text>保存结果 (必点)</text></view>
          <view class="btn ghost" @click="resetAll"><text>重新测试</text></view>
        </view>
      </view>

      <view v-if="currentTest?.id === 'run_2km' && monthlyExcludeTip" class="warn-tip">
        <text class="warn-text">{{ monthlyExcludeTip }}</text>
      </view>

      <view
        v-if="currentTest?.id === 'six_mwt' && profile.sex === 0 && vo2Result != null && vo2Result <= 0"
        class="warn-tip"
      >
        <text class="warn-text">提示：原 6MWT 公式针对健康男性建立，女性使用可能得到异常值，建议结合临床判断。</text>
      </view>

      <view class="history-section" v-if="historyList.length > 0">
        <view class="section-sub-title" style="margin-top: 40rpx;">最近测试记录</view>
        <view class="history-card" v-for="h in historyList" :key="h._id">
          <view class="history-left">
            <text class="history-name">{{ h.testName }}</text>
            <text class="history-date">{{ h.dateKey }}</text>
          </view>
          <view class="history-right">
            <text class="history-val">{{ (Number(h.vo2max) || 0).toFixed(2) }}</text>
            <view class="history-tags">
              <text class="history-level" :class="getLevelClass(h.adviceLevel)">{{ h.adviceLevel }}</text>
              <text v-if="h.vo2Source" class="source-badge" :class="'source-' + h.vo2Source">{{ sourceText(h.vo2Source) }}</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<script setup>
import { callCloudFunction } from '@/utils/cloudCall.js'
import { callCloud } from '@/utils/cloudCall.js'

import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onShow, onUnload } from '@dcloudio/uni-app'
import { VO2MAX_TESTS, filterTests, evaluateVo2max, getVo2Advice, calcHrThresholds } from '@/utils/vo2max.js'

import { startExerciseMode, getBleState } from '@/utils/bleManager.js'
import { repairSleepFromRaw, setUserId as setSleepSyncUserId } from '@/utils/cloudHistorySync.js'
import { summarizeSession, getSessionId, startSession, stopSession, setSessionStartAt } from '@/utils/sportLive.js'
import { reportError } from '@/utils/errorReport.js'
import { sendBle, buildStopSportMode, vibrateShort, vibrateLong, isBleConnected } from '@/utils/bleShared.js'
import { speak as ttsSpeak, stopVoice } from '@/utils/voice.js'
import { invalidateMetParamsCache } from '@/utils/metHelper.js'
import { getCachedVo2History, refreshVo2maxHistory } from '@/utils/vo2HistoryCache.js'

const steps = ['选择项目', '测试记录', '测试结果']
const stepIndex = ref(0)

const mapSportMode = (testId) => {
  if (testId === 'six_mwt') return 9
  return 0
}

const profile = ref({ sex: 0, age: null, height: null, weight: null, hrRest: null, vo2max: null })

const loadProfile = async () => {
  const user = uni.getStorageSync('userInfo') || {}
  const token = uni.getStorageSync('authToken')
  if (user._id && user.activeProfileId && token) {
    try {
      const r = await callCloudFunction({
        name: 'profileManage',
        data: { action: 'get', userId: user._id, token, profileId: user.activeProfileId }
      })
      if (r.result && r.result.code === 0 && r.result.data) {
        const p = r.result.data
        let sex = 0
        if (p.gender === '男') sex = 1
        else if (p.gender === '女') sex = 0
        let age = null
        if (p.birthDate) {
          const bd = new Date(p.birthDate)
          const now = new Date()
          let a = now.getFullYear() - bd.getFullYear()
          const m = now.getMonth() - bd.getMonth()
          if (m < 0 || (m === 0 && now.getDate() < bd.getDate())) a--
          age = a
        }
        profile.value = {
          sex, age,
          height: Number(p.height) || null,
          weight: Number(p.weight) || null,
          hrRest: p.hrRest != null ? Number(p.hrRest) : null,
          vo2max: p.vo2max != null ? Number(p.vo2max) : null
        }
        return
      }
    } catch (e) {
      console.warn('云端拉取档案失败，使用本地缓存', e)
    }
  }

  const p = uni.getStorageSync('personalInfo') || {}
  let sex = 0
  if (p.gender === '男') sex = 1
  else if (p.gender === '女') sex = 0
  let age = null
  if (p.birthDate) {
    const bd = new Date(p.birthDate)
    const now = new Date()
    let a = now.getFullYear() - bd.getFullYear()
    const m = now.getMonth() - bd.getMonth()
    if (m < 0 || (m === 0 && now.getDate() < bd.getDate())) a--
    age = a
  }
  profile.value = {
    sex, age,
    height: Number(p.height) || null,
    weight: Number(p.weight) || null,
    hrRest: p.hrRest != null ? Number(p.hrRest) : null,
    vo2max: p.vo2max != null ? Number(p.vo2max) : null
  }
}

const hasProfile = computed(() =>
  profile.value.age != null && profile.value.height != null && profile.value.weight != null
)

const profileSummary = computed(() => {
  const p = profile.value
  const sexText = p.sex === 1 ? '男' : '女'
  return `${sexText} · ${p.age ?? '--'} 岁 · ${p.height ?? '--'} cm · ${p.weight ?? '--'} kg`
})

const availableTests = computed(() => filterTests(profile.value))
const historyList = ref([])

const loadHistory = async () => {
  const key=getContextKey()
  historyList.value=getCachedVo2History()
  try {
    const rows=await refreshVo2maxHistory(true)
    if(!_disposed&&key===getContextKey())historyList.value=rows
  }catch(e){console.warn('拉取历史记录失败',e)}
}

const getLevelClass = (level) => {
  if (level === '优秀') return 'level-excellent'
  if (level === '良好') return 'level-good'
  if (level === '一般') return 'level-normal'
  if (level === '偏低') return 'level-low'
  return 'level-poor'
}

const sourceText = (s) => {
  if (s === 'test') return '测试'
  if (s === 'manual') return '手填'
  if (s === 'profile') return '档案'
  return ''
}

const bleReady = ref(false)
const checkBleReady = () => {
  bleReady.value = isBleConnected()
}

const selectedTestId = ref('')
const currentTest = ref(null)
const measurements = ref({})
const calcFailure = ref('')
const vo2Result = ref(null)
const advice = ref({ level: '--', advice: '' })

const manualVo2max = ref(null)
const vo2Source = ref('')

const testRunning = ref(false)
const testStarting = ref(false)
const saving = ref(false)
let _disposed = false
let _runToken = 0
let _resultContextKey = ''
let _testSessionId = '', _ownsTestDevice = false
let _saveIdentity = null
const testElapsed = ref(0)
const liveHr = ref(0)
const liveSteps = ref(0)
const liveCalories = ref(0)
const liveDistance = ref(0)
const hrMax = ref(0)
const hrRest = ref(0)
const hrRestSource = ref('none')
const hrRestSampleCount = ref(0)
const hrRestWindowText = ref('')
const hrRestEvidence = ref(null)
const hrRestUnavailableReason = ref('')
const REST_ALGORITHM = 'wake-month-v10'
const hrRestQueryStatus = ref('idle')
let _restRequest = null
let _restRefreshTimer = null, _lastRestRefreshAt = 0

const hrSamples = ref([])
const hrAvg = ref(0)

const isSportModeRef = ref(false)

const hrThresholds = ref(null)
const hrThresholdSource = ref('none')
const formatThreshold = value => Number.isFinite(value) ? value.toFixed(2) : '--'
const hrThresholdDisplay = computed(() => {
  const age=Number(profile.value.age)
  return {hrMax:age>0?208-0.7*age:null,hrVt1:hrThresholds.value?.hrVt1??null,hrVt2:hrThresholds.value?.hrVt2??null}
})
let _lastEstimateHrRestAt = 0
let _lastSleepRawRepairAt=0, _lastSleepRawRepairContext=''

const _shortCacheHrRest = { hr: 0, daysAvailable: 0, at: 0, ctxKey:'', monthKey:'', evidence:null }
const SHORT_CACHE_TTL = 30 * 60 * 1000

const monthlyData = ref(null)
const monthlyLoading = ref(false)
let _lastMonthlyLoadAt = 0

let durationTimer = null
let testStartedAt = 0
let voiceFired = new Set()

let _storagePollTimer = null
let _baselineSteps = 0
let _baselineCalories = 0
let _baselineDistance = 0
let _lastSportFrameAt = 0
let _lastHrFrameAt = 0
let _lastHrSampleSec = 0
let _pendingStartWaiter = null

const getRestMonthKey = () => new Date(Date.now()+8*3600000).toISOString().slice(0,7)

const getHrRestCacheKey = () => {
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || 'none'
  const mac = String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase() || 'nomac'
  return `vo2max_hrRest_v10_month_cache_${uid}_${pid}_${mac}_${getRestMonthKey()}`
}

const readHrRestMonthCache = () => {
  try {
    const raw = uni.getStorageSync(getHrRestCacheKey())
    if (!raw || typeof raw !== 'object') return null
    if (raw.algorithm !== REST_ALGORITHM) return null
    if (raw.monthKey !== getRestMonthKey()) return null
    if (!(Number(raw.hr) > 0)) return null
    if (Number(raw.daysAvailable) < 3) return null
    return raw
  } catch (e) { return null }
}

const writeHrRestMonthCache = (data) => {
  try {
    uni.setStorageSync(getHrRestCacheKey(), {
      hr: Number(data.hr) || 0,
      monthKey: getRestMonthKey(),
      daysAvailable: Number(data.daysAvailable) || 0,
      dailyResults: Array.isArray(data.dailyResults) ? data.dailyResults : [],
      algorithm: REST_ALGORITHM,
      computedAt: Date.now()
    })
  } catch (e) {}
}

const clearAllHrRestCache = () => {
  try { uni.removeStorageSync(getHrRestCacheKey()) } catch (e) {}
  _shortCacheHrRest.hr = 0
  _shortCacheHrRest.daysAvailable = 0
  _shortCacheHrRest.at = 0
  _shortCacheHrRest.evidence = null
  _shortCacheHrRest.ctxKey = ''
  _shortCacheHrRest.monthKey = ''
  _lastEstimateHrRestAt = 0
}

const pushHrSample = (h) => {
  const nowSec = Math.floor(Date.now() / 1000)
  if (nowSec === _lastHrSampleSec) return
  _lastHrSampleSec = nowSec
  hrSamples.value.push(h)
  if (hrSamples.value.length > 3600) hrSamples.value.shift()
  hrAvg.value = Math.round(hrSamples.value.reduce((a, b) => a + b, 0) / hrSamples.value.length)
}

// 仅检查运动数据是否超时，不从 0x09 或旧缓存补入测试数据。
const startStoragePoll = () => {
  if (_storagePollTimer) return
  _storagePollTimer = setInterval(() => {
    if (!testRunning.value) return
    const now = Date.now()
    if (_lastHrFrameAt && now - _lastHrFrameAt > 5000) { liveHr.value = 0 }

    checkVoiceCues()
  }, 1000)
}

const stopStoragePoll = () => {
  if (_storagePollTimer) { clearInterval(_storagePollTimer); _storagePollTimer = null }
}

const speak = (text, opts = {}) => {
  if (!text) return
  if (opts.vibrate === 'long') vibrateLong()
  else if (opts.vibrate === 'short') vibrateShort()
  ttsSpeak(text).catch((e) => reportError('vo2max.tts', e))
}

const hrRestLabel = computed(() => {
  if (hrRestSource.value === 'sleep') return '静息心率（醒后静止估计）'
  if (hrRestSource.value === 'profile') return '静息心率（来自个人档案）'
  if (hrRestSource.value === 'manual') return '静息心率（手动确认）'
  return '静息心率（请手动输入）'
})

const hrRestSourceText = computed(() => {
  if (hrRestSource.value === 'sleep') {
    const inferred=(hrRestEvidence.value?.dailyResults||[]).some(d=>d.evidence==='wake-first-minute-estimate')
    return `来源：本月 ${hrRestSampleCount.value || 1} 次醒后短时心率均值（${hrRestWindowText.value}）。${hrRestSampleCount.value<3?'已有1次即可使用，优先累计3次取均值。':'已按3次均值完成本月修正。'}${inferred?'起床活动记录不足，仅取醒后首分钟实际样本。':'遇到起床活动即截止，短于3分钟也按实际样本计算。'}无法直接确认是否仍在床，可核对修改。`
  }
  if (hrRestSource.value === 'profile') {
    return '来源：个人档案中填写的静息心率（可在上方手动修改覆盖档案值）'
  }
  if (hrRestSource.value === 'manual') return '来源：手动确认的静息心率'
  if(hrRestQueryStatus.value==='loading')return '正在读取本月醒后心率记录…'
  return hrRestUnavailableReason.value || '本月尚无可用的醒后静止区间，请刷新或手动确认静息心率'
})

const getMeasurementPlaceholder = (m) => {
  if (m.key === 'HRrest' && hrRestSource.value === 'sleep') return '醒后静止估计，可核对修改'
  if (m.key === 'HRrest' && hrRestSource.value === 'profile') return '个人档案：' + hrRest.value
  return '请输入已确认的测量值'
}

const manualVo2maxHint = computed(() => {
  if (manualVo2max.value != null && manualVo2max.value > 0) {
    return `当前手动填写值：${manualVo2max.value}。若测试计算成功，将忽略此值；若测试失败，将采用此值（覆盖个人档案）。`
  }
  if (profile.value.vo2max && profile.value.vo2max > 0) {
    return `当前个人档案值：${profile.value.vo2max}。若测试计算失败且此处留空，将采用个人档案值。`
  }
  return '个人档案未填写，若测试计算失败且此处留空，将无法得出结果。'
})

const getVo2maxPlaceholder = () => {
  if (profile.value.vo2max && profile.value.vo2max > 0) {
    return '测试失败时生效；档案默认：' + profile.value.vo2max
  }
  return '仅当测试计算失败时生效'
}

const hrThresholdSourceText = computed(() => {
  const s = hrThresholdSource.value
  if (s === 'sleep') return `本月醒后数据（${hrRestSampleCount.value || 1} 次）`
  if (s === 'profile') return '个人档案'
  if (s === 'manual') return '页面手动填写'
  return hrRestQueryStatus.value==='loading'?'正在读取静息心率':'待获取静息心率'
})

function getContextKey() {
  const user = uni.getStorageSync('userInfo') || {}
  const mac = String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()
  return `${user._id || user.userId || 'anonymous'}|${mac}|${user.activeProfileId || ''}`
}

function readOwnOverride() {
  const value = uni.getStorageSync('vo2max_manual_override')
  return value && value.ctxKey === getContextKey() ? { ...value } : {}
}

function invalidateCalculatedResult() {
  calcFailure.value = ''
  vo2Result.value = null
  vo2Source.value = ''
  advice.value = { level: '--', advice: '' }
}

const selectTest = (id) => {
  selectedTestId.value = id
  const t = VO2MAX_TESTS.find(x => x.id === id)
  currentTest.value = t
  measurements.value = {}
  invalidateCalculatedResult()
  if (id === 'run_2km') {
    monthlyData.value = null
    _lastMonthlyLoadAt = 0
    loadMonthlyVo2max(true).catch(() => {})
  } else {
    monthlyData.value = null
  }
}

const goStepTest = () => {
  if (!selectedTestId.value) return uni.showToast({ title: '请选择测试项目', icon: 'none' })
  if (!hasProfile.value) return uni.showToast({ title: '请先完善个人信息', icon: 'none' })
  resetLiveState()
  _resultContextKey = getContextKey()
  stepIndex.value = 1
  const contextKey=getContextKey()
  estimateHrRestFromSleep().then(hr=>{
    if(_disposed||contextKey!==getContextKey()||stepIndex.value!==1||testStarting.value||testRunning.value)return
    hrRest.value=hr>0?hr:Number(profile.value.hrRest)||0
    hrRestSource.value=hr>0?'sleep':hrRest.value>0?'profile':'none'
    loadHrThresholds().catch(()=>{})
  }).catch(()=>{})
}

const resetLiveState = () => {
  testStartedAt=0
  _saveIdentity=null
  testRunning.value = false
  testElapsed.value = 0
  liveHr.value = 0
  liveSteps.value = 0
  liveCalories.value = 0
  liveDistance.value = 0
  hrMax.value = 0
  hrRest.value = 0
  hrRestSource.value = 'none'
  hrRestSampleCount.value = 0
  hrRestWindowText.value = ''
  hrRestEvidence.value = null
  hrRestUnavailableReason.value = ''
  hrSamples.value = []
  hrAvg.value = 0
  vo2Result.value = null
  vo2Source.value = ''
  advice.value = { level: '--', advice: '' }
  manualVo2max.value = null
  isSportModeRef.value = false
  voiceFired = new Set()
  _lastSportFrameAt = 0
  _lastHrFrameAt = 0
  _lastHrSampleSec = 0
  if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
  stopStoragePoll()
}

const estimateHrRestOnce = async () => {
  const now = Date.now()
  if (now - _lastEstimateHrRestAt < 60 * 1000) return null
  _lastEstimateHrRestAt = now
  return await estimateHrRestFromSleep()
}

const loadHrThresholds = async (force = false) => {
  const contextKey=getContextKey()
  const age = Number(profile.value.age) || 0
  if (age <= 0) {
    hrThresholds.value = null
    hrThresholdSource.value = 'none'
    return
  }

  let effectiveHrRest = 0
  let source = 'none'

  const allowMeasurementOverride = stepIndex.value >= 2 && hrRestSource.value !== 'sleep'

  if (allowMeasurementOverride
      && measurements.value.HRrest != null
      && Number(measurements.value.HRrest) > 0) {
    effectiveHrRest = Number(measurements.value.HRrest)
    source = 'manual'
  }
  else if (hrRest.value > 0) {
    effectiveHrRest = hrRest.value
    source = hrRestSource.value || 'profile'
  }
  else if (profile.value.hrRest && profile.value.hrRest > 0) {
    effectiveHrRest = profile.value.hrRest
    source = 'profile'
  }

  if (effectiveHrRest <= 0) {
    try {
      const est = force
        ? await estimateHrRestFromSleep(true)
        : await estimateHrRestOnce()
      if (est != null && est > 0) {
        effectiveHrRest = est
        source = 'sleep'
        hrRest.value = est
        hrRestSource.value = 'sleep'
      }
    } catch (e) {}
  }

  if (effectiveHrRest <= 0) {
    hrThresholds.value = null
    hrThresholdSource.value = 'none'
    return
  }

  if(_disposed||contextKey!==getContextKey())return
  const reference=calcHrThresholds(age, effectiveHrRest)
  const maximum=208-0.7*age
  hrThresholds.value = reference ? {...reference,hrMax:maximum,hrRest:effectiveHrRest,
    hrVt1:4.866+0.405*maximum+0.542*effectiveHrRest,
    hrVt2:-2.606+0.773*maximum+0.254*effectiveHrRest} : null
  hrThresholdSource.value = source

}

let _isRefreshingHr = false
const forceRefreshHrThreshold = async () => {
  if (_isRefreshingHr) return
  if (testRunning.value || testStarting.value) return uni.showToast({title:'本次测试结束后可刷新静息心率',icon:'none'})
  _isRefreshingHr = true
  uni.showLoading({ title: '刷新中...' })
  try {
    clearAllHrRestCache()
    if (hrRestSource.value !== 'manual') {
      const est = await estimateHrRestFromSleep(true)
      if (_disposed) return
      hrRest.value = est > 0 ? est : Number(profile.value.hrRest) || 0
      hrRestSource.value = est > 0 ? 'sleep' : hrRest.value > 0 ? 'profile' : 'none'
      if (stepIndex.value === 2) {
        measurements.value.HRrest = hrRest.value || null
        invalidateCalculatedResult()
      }
    }
    await loadHrThresholds()
  } catch (e) {
  } finally {
    _isRefreshingHr = false
    uni.hideLoading()
    uni.showToast({ title: hrRestQueryStatus.value==='error'?'静息心率服务暂不可用':'已刷新', icon: hrRestQueryStatus.value==='error'?'none':'success', duration: 1800 })
  }
}

const loadMonthlyVo2max = async (force = false) => {
  if (currentTest.value?.id !== 'run_2km') return
  const now = Date.now()
  if (!force && now - _lastMonthlyLoadAt < 5 * 60 * 1000) return
  _lastMonthlyLoadAt = now

  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || ''
  const mac = String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()
  if (!uid || uid === 'anonymous' || !pid || !mac) return

  const d = new Date()
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

  monthlyLoading.value = true
  try {
    const res = await callCloudFunction({
      name: 'getRun2kmMonthlyVo2max',
      data: {
        userId: uid, firmwareMac: mac, profileId: pid,
        month,
        minDurationSec: 600,
        requiredCount: 1,
        fullRequiredCount: 3
      }
    })
    const r = (res && res.result) || {}
    if (r.code === 0) {
      monthlyData.value = r.data || null
    } else {
      monthlyData.value = { vo2max: null, count: 0, requiredCount: 1, fullRequiredCount: 3, isFullSample: false, reason: r.msg || '查询失败' }
    }
  } catch (e) {
    console.error('[VO2max] 本月修正查询失败', e)
    monthlyData.value = { vo2max: null, count: 0, requiredCount: 1, fullRequiredCount: 3, isFullSample: false, reason: '查询失败' }
  } finally {
    monthlyLoading.value = false
  }
}

const applyMonthlyVo2max = () => {
  if (monthlyData.value?.vo2max == null) return
  invalidateCalculatedResult()
  manualVo2max.value = Number(monthlyData.value.vo2max)
  const override = readOwnOverride()
  override.vo2max = manualVo2max.value
  const userCtx = uni.getStorageSync('userInfo') || {}
  override.ctxKey = `${userCtx._id || userCtx.userId || 'anonymous'}|${(userCtx.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()}|${userCtx.activeProfileId || ''}`
  uni.setStorageSync('vo2max_manual_override', override)
  uni.showToast({ title: '已填入手动值', icon: 'success' })
}

function restWindowTextOf(data) {
  const clock=ts=>Number.isFinite(Number(ts))?new Date(Number(ts)+8*3600000).toISOString().slice(11,16):'--'
  return (data?.dailyResults||[]).map(d=>`${d.dateKey} ${clock(d.windowStartTs)}–${clock(d.windowEndTs)}`).join('；')
}

const estimateHrRestFromSleep = async (force = false) => {
  const contextKey=getContextKey(),month=getRestMonthKey(),requestKey=contextKey+'|'+month
  const stale=()=>_disposed||contextKey!==getContextKey()||month!==getRestMonthKey()
  const useEvidence=data=>{
    hrRestSampleCount.value=Number(data.daysAvailable)||0
    hrRestEvidence.value=data
    hrRestWindowText.value=restWindowTextOf(data)||`${data.daysAvailable} 次均值`
    hrRestUnavailableReason.value=''
    hrRestQueryStatus.value='ready'
    return Number(data.hr)||null
  }
  if(!force){
    const cached=readHrRestMonthCache()
    if(cached)return useEvidence(cached)
    if(_shortCacheHrRest.ctxKey===contextKey&&_shortCacheHrRest.monthKey===month&&
       _shortCacheHrRest.hr>0&&Date.now()-_shortCacheHrRest.at<SHORT_CACHE_TTL){
      return useEvidence(_shortCacheHrRest.evidence)
    }
  }
  if(_restRequest?.key===requestKey)return _restRequest.task
  const user=uni.getStorageSync('userInfo')||{}
  const uid=user._id||user.userId||'anonymous',pid=user.activeProfileId||''
  const mac=String(user.boundDeviceMac||uni.getStorageSync('firmwareMac')||'').toUpperCase()
  if(!uid||uid==='anonymous'||!pid||!mac){
    hrRestQueryStatus.value='error'
    hrRestUnavailableReason.value='请先登录、绑定手环并选择个人档案。'
    return null
  }
  const task=(async()=>{
    hrRestQueryStatus.value='loading'
    hrRestUnavailableReason.value=''
    try{
      // Rebuild the calendar month, so an early-month wake record remains usable
      // at the end of the month. Both sleep sources retain their priority rules.
      try{
        if(force||_lastSleepRawRepairContext!==requestKey||Date.now()-_lastSleepRawRepairAt>60000){
          setSleepSyncUserId(uid)
          const monthStart=Date.parse(month+'-01T00:00:00+08:00')
          const repaired=await repairSleepFromRaw(monthStart,Date.now())
          if(stale())return null
          if(repaired.code===0){_lastSleepRawRepairAt=Date.now();_lastSleepRawRepairContext=requestKey}

        }
      }catch(e){}
      if(stale())return null
      const res=await callCloud('computeRestingHR',{userId:uid,firmwareMac:mac,profileId:pid})
      if(stale())return null
      const r=res?.result||{}

      if(r.code!==0)throw new Error(r.msg||'RESTING_HR_SERVICE_FAILED')
      if(r.data&&(r.data.algorithm!==REST_ALGORITHM||r.data.monthKey!==month)){
        hrRestQueryStatus.value='error'
        hrRestUnavailableReason.value='静息心率计算服务版本尚未更新，请更新后刷新，或手动确认。'
        hrRestEvidence.value=null

        return null
      }
      if(!r.data||!(Number(r.data.hr)>0)||!(Number(r.data.daysAvailable)>=1)){
        hrRestQueryStatus.value='empty'
        hrRestUnavailableReason.value=r.msg&&r.msg!=='ok'?r.msg:'本月暂无可用的醒后心率记录，可刷新或手动确认。'
        hrRestEvidence.value=null
        return null
      }
      const hr=useEvidence(r.data),days=Number(r.data.daysAvailable)
      if(days>=3){
        writeHrRestMonthCache(r.data)
        _shortCacheHrRest.hr=0;_shortCacheHrRest.at=0
      }else{
        Object.assign(_shortCacheHrRest,{hr,daysAvailable:days,at:Date.now(),ctxKey:contextKey,monthKey:month,evidence:r.data})
      }
      return hr
    }catch(e){
      if(stale())return null
      hrRestQueryStatus.value='error'
      hrRestEvidence.value=null
      hrRestUnavailableReason.value='静息心率计算服务执行失败，可刷新重试或手动确认。'

      console.warn('[VO2max] 静息心率服务执行失败，不等于没有睡眠数据',e)
      return null
    }
  })()
  _restRequest={key:requestKey,task}
  try{return await task}finally{if(_restRequest?.task===task)_restRequest=null}
}

const onSleepSyncDone = () => {
  // A full three-morning correction is retained for this month; manual refresh
  // can explicitly recompute it. Partial samples may grow from one to three.
  if(readHrRestMonthCache())return
  clearAllHrRestCache()
  // Preserve parameters already used by the current test/result. A new test
  // will request fresh evidence rather than reusing the old 15-minute mean.
  if (_disposed || testRunning.value || testStarting.value || stepIndex.value === 2) return
  if (Date.now() - _lastRestRefreshAt < 60000) return
  if (_restRefreshTimer) clearTimeout(_restRefreshTimer)
  _restRefreshTimer = setTimeout(async () => {
    _restRefreshTimer = null
    if (_disposed || testRunning.value || testStarting.value || stepIndex.value === 2) return
    _lastRestRefreshAt = Date.now()
    if (hrRestSource.value === 'sleep') { hrRest.value = 0; hrRestSource.value = 'none' }
    const estimated = await estimateHrRestFromSleep(true)
    if (_disposed || testRunning.value || testStarting.value || stepIndex.value === 2) return
    if (estimated > 0) { hrRest.value = estimated; hrRestSource.value = 'sleep' }
    loadHrThresholds().catch(() => {})
  },800)
}

const startTest = async () => {
  if (_disposed || testStarting.value || testRunning.value || !currentTest.value) return
  if (getSessionId() || getBleState().sportActive || getBleState().startingSport) {
    return uni.showToast({title:'请先结束当前运动后再测试',icon:'none'})
  }
  if (!hasProfile.value) return uni.showToast({ title: '请先完善个人信息', icon: 'none' })
  checkBleReady()
  if (!bleReady.value) {
    return uni.showModal({
      title: '设备未连接',
      content: '心率、步数需要连接手环才能获取。请先连接手环后再试。',
      confirmText: '去配对', cancelText: '取消',
      success: res => { if (res.confirm) uni.navigateTo({ url: '/pages/pair-device/pair-device' }) }
    })
  }
  testStarting.value = true
  const mine = ++_runToken
  const ctxKey = getContextKey()
  _resultContextKey = ctxKey
  try {
    await doStartTest(mine, ctxKey)
  } catch (e) {
    if (_disposed || mine !== _runToken) return
    testRunning.value = false
    if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
    stopStoragePoll()
    if (_testSessionId && getSessionId() === _testSessionId) await stopSession().catch(() => {})
    if (_ownsTestDevice) {
      await sendBle(buildStopSportMode()).catch(() => {})
      uni.$emit('sport-stopped')
    }
    _testSessionId = ''; _ownsTestDevice = false
    uni.$emit('ble-resume-background-sync')
    reportError('vo2max.start', e)
    uni.showToast({ title: '运动模式未开启，请检查连接和个人档案', icon: 'none' })
  } finally {
    if (mine === _runToken) testStarting.value = false
  }
}

const doStartTest = async (mine, ctxKey) => {
  const assertActive = () => {
    if (_disposed || mine !== _runToken || ctxKey !== getContextKey()) {
      throw new Error('VO2_TEST_CANCELLED')
    }
  }
  resetLiveState()

  _baselineSteps = Number(uni.getStorageSync('live_steps')) || 0
  _baselineCalories = Number(uni.getStorageSync('live_calories')) || 0
  _baselineDistance = Number(uni.getStorageSync('live_distance')) || 0

  // ★ 核心修复：运动开始时强制清零专属数据，防止跨日残留
  uni.setStorageSync('live_sport_steps', 0)
  uni.setStorageSync('live_sport_calories', 0)
  uni.setStorageSync('live_sport_distance', 0)

  liveSteps.value = 0
  liveDistance.value = 0
  liveCalories.value = 0
  liveHr.value = 0
  hrMax.value = 0
  hrAvg.value = 0
  testElapsed.value = 0

  const est = await estimateHrRestFromSleep()
  assertActive()
  if (est != null) {
    hrRest.value = est
    hrRestSource.value = 'sleep'
  } else if (profile.value.hrRest && profile.value.hrRest > 0) {
    hrRest.value = profile.value.hrRest
    hrRestSource.value = 'profile'
  } else {
    hrRest.value = 0
    hrRestSource.value = 'none'
    uni.showToast({ title: hrRestQueryStatus.value==='error'?'静息心率计算暂不可用，可稍后刷新':'本月暂无可用醒后心率，可手动确认', icon: 'none', duration: 3000 })
  }

  loadHrThresholds().catch(() => {})

  assertActive()
  const sportMode = mapSportMode(currentTest.value.id)
  // Create the local session before the device ACK so its very first18 frame
  // is retained, just as it is on the ordinary exercise page.
  const sid=startSession(currentTest.value.name,sportMode,Date.now(),'gps',false,false)
  if(!sid)throw new Error('SPORT_SESSION_CONTEXT_REQUIRED')
  _testSessionId=sid
  const startRes = await startExerciseMode({
    sportCode:sportMode,
    sportName:currentTest.value.name,
    cancelled:()=>_disposed || mine !== _runToken || ctxKey !== getContextKey()
  })
  _ownsTestDevice = true
  assertActive()

  const isSportMode = startRes.isSportMode !== false && startRes.ok === true
  isSportModeRef.value = isSportMode

  let finalStartTs = Date.now()
  if (startRes.ok) {
    uni.$emit('sport-started', { sport: currentTest.value.name, sportCode: sportMode, isSportMode })
    finalStartTs = startRes.devStartTs || Date.now()
    setSessionStartAt(finalStartTs)
  } else {
    throw new Error('SPORT_START_NOT_ACKNOWLEDGED')
  }

  testRunning.value = true
  testStartedAt = finalStartTs
  testElapsed.value = 0

  liveSteps.value = 0
  liveDistance.value = 0
  liveCalories.value = 0

  const first=getBleState().sportSample
  if(first&&first.sessionStartedAt===finalStartTs)onBleRealtime(first)

  durationTimer = setInterval(() => {
    testElapsed.value = Math.floor((Date.now() - testStartedAt) / 1000)
    checkVoiceCues()
    if (currentTest.value?.duration && testElapsed.value >= currentTest.value.duration) {
      stopTest()
    }
    if (currentTest.value?.id === 'run_2km' && liveDistance.value >= 2.0) {
      stopTest()
    }
  }, 1000)

  startStoragePoll()
  speak(currentTest.value.startVoice, { vibrate: 'long' })
}

const stopTest = async ({sendCommand=true}={}) => {
  if (_disposed || testStarting.value || !testRunning.value) return
  testElapsed.value = Math.max(0, Math.floor((Date.now() - testStartedAt) / 1000))
  testRunning.value = false
  if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
  stopStoragePoll()

  try { uni.setStorageSync('vo2max_stopping', Date.now()) } catch (e) {}

  if(sendCommand&&(getBleState().sportModeConfirmed!==false||getBleState().sportPrimaryStartSent))try { await sendBle(buildStopSportMode()) } catch (e) {}
  await new Promise(r => setTimeout(r, 500))

  const sid = getSessionId()
  const summaryPromise = sid ? summarizeSession(sid) : Promise.resolve(null)
  try { await stopSession() } catch (e) {}
  _testSessionId = ''; _ownsTestDevice = false
  const summary = await summaryPromise

  uni.$emit('sport-stopped', { skip0x5C: true })

  if (summary) {
    if (summary.hrMax > hrMax.value) hrMax.value = summary.hrMax
    if (summary.steps > liveSteps.value) liveSteps.value = summary.steps
    if (summary.calories > liveCalories.value) liveCalories.value = summary.calories
    if (summary.distance > liveDistance.value) liveDistance.value = summary.distance
    if (summary.duration > testElapsed.value) testElapsed.value = summary.duration
    if (summary.hrAvg > 0) hrAvg.value = summary.hrAvg
    if (summary.isSportMode === true) isSportModeRef.value = true
  }
  if (_disposed) return
  applyDefaultsFromSession()
  stepIndex.value = 2

  loadHrThresholds().catch(() => {})

  const m = Math.floor(testElapsed.value / 60)
  const s = testElapsed.value % 60
  const timeStr = m > 0 ? `${m}分钟${s}秒` : `${s}秒`
  speak(`测试结束，用时${timeStr}，${liveSteps.value}步`, { vibrate: 'long' })

  setTimeout(() => {
    if (!_disposed && vo2Result.value != null && stepIndex.value === 2) {
      uni.showToast({ title: '请核对参数，并点击【保存结果】', icon: 'none', duration: 4000 })
    }
  }, 1000)

  setTimeout(() => {
    uni.$emit('ble-resume-background-sync')
  }, 2000)
}

const checkVoiceCues = () => {
  const t = currentTest.value
  if (!t || !t.voiceCues) return
  if (t.voiceCues[0]?.at != null) {
    for (const cue of t.voiceCues) {
      if (!voiceFired.has('t' + cue.at) && testElapsed.value >= cue.at) {
        voiceFired.add('t' + cue.at)
        speak(cue.text, { vibrate: 'short' })
      }
    }
  }
  if (t.voiceCues[0]?.atDistance != null) {
    const distM = liveDistance.value * 1000
    for (const cue of t.voiceCues) {
      if (!voiceFired.has('d' + cue.atDistance) && distM >= cue.atDistance) {
        voiceFired.add('d' + cue.atDistance)
        speak(cue.text, { vibrate: 'short' })
      }
    }
  }
}

const notifyRest = () => {
  const t = currentTest.value
  if (t?.restVoice) speak(t.restVoice, { vibrate: 'long' })
}

const applyDefaultsFromSession = () => {
  const t = currentTest.value
  if (!t) return

  const hasHrRestInput = (t.inputs || []).some(m => m.key === 'HRrest')
  if (hasHrRestInput && hrRest.value > 0) {
    measurements.value.HRrest = hrRest.value
  }

  if (t.id === 'cooper_12min' || t.id === 'six_mwt') {
    if (liveDistance.value > 0) measurements.value.D = Math.round(liveDistance.value * 1000)
  }
  if (t.id === 'run_2km') {
    const durSec = testElapsed.value || 0
    const distKm = liveDistance.value || 0
    if (durSec > 0 && distKm > 0) {
      measurements.value.V = Number((distKm / (durSec / 3600)).toFixed(2))
    }
    if (hrAvg.value > 0) measurements.value.HR_V = hrAvg.value
  }
}

const onMeasurementInput = (key, e) => {
  invalidateCalculatedResult()
  const n = parseFloat(e.detail.value)
  measurements.value[key] = Number.isFinite(n) ? n : null
  if (key === 'HRrest') {
    hrRest.value = measurements.value[key] || 0
    hrRestSource.value = hrRest.value > 0 ? 'manual' : 'none'
    hrRestEvidence.value = null
    loadHrThresholds().catch(() => {})
    const override = readOwnOverride()
    override.hrRest = measurements.value[key]
    const userCtx = uni.getStorageSync('userInfo') || {}
  override.ctxKey = `${userCtx._id || userCtx.userId || 'anonymous'}|${(userCtx.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()}|${userCtx.activeProfileId || ''}`
  uni.setStorageSync('vo2max_manual_override', override)
  }
}

const onVo2maxInput = (e) => {
  invalidateCalculatedResult()
  const n = parseFloat(e.detail.value)
  manualVo2max.value = Number.isFinite(n) && n > 0 ? n : null
  const override = readOwnOverride()
  override.vo2max = manualVo2max.value
  const userCtx = uni.getStorageSync('userInfo') || {}
  override.ctxKey = `${userCtx._id || userCtx.userId || 'anonymous'}|${(userCtx.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()}|${userCtx.activeProfileId || ''}`
  uni.setStorageSync('vo2max_manual_override', override)
}

const calcResult = () => {
  invalidateCalculatedResult()
  if (!currentTest.value || _resultContextKey !== getContextKey()) return

  if (hrRestSource.value === 'sleep' && hrRest.value > 0) {
    const hasHrRestInput = (currentTest.value.inputs || []).some(m => m.key === 'HRrest')
    if (hasHrRestInput) {
      measurements.value.HRrest = hrRest.value
    }
  }

  if (currentTest.value.id === 'run_2km') {
    measurements.value.isSportMode = isSportModeRef.value === true
  }

  const calculation = evaluateVo2max(currentTest.value.id, profile.value, measurements.value)
  const v = calculation.value
  calcFailure.value = calculation.reason

  if (v != null && Number.isFinite(v) && v > 0) {
    vo2Result.value = v
    vo2Source.value = 'test'
    advice.value = getVo2Advice(v, profile.value)
    if (manualVo2max.value != null && manualVo2max.value > 0) {
      uni.showToast({ title: '测试计算成功，已采用测试结果（忽略手动值）', icon: 'none', duration: 2500 })
    }
    return
  }

  if (manualVo2max.value != null && manualVo2max.value > 0) {
    vo2Result.value = manualVo2max.value
    vo2Source.value = 'manual'
    advice.value = getVo2Advice(manualVo2max.value, profile.value)
    return
  }

  if (profile.value.vo2max && profile.value.vo2max > 0) {
    vo2Result.value = profile.value.vo2max
    vo2Source.value = 'profile'
    advice.value = getVo2Advice(profile.value.vo2max, profile.value)
    uni.showToast({ title: '本次未能推算，已使用个人档案中的 VO₂max', icon: 'none', duration: 2500 })
    return
  }

  return uni.showToast({ title: calculation.reason, icon: 'none', duration: 3500 })
}

const saveResult = async () => {
  if (_disposed || saving.value || vo2Result.value == null || !currentTest.value) return
  if (_resultContextKey !== getContextKey()) {
    return uni.showToast({ title: '用户或手环已切换，请重新测试', icon: 'none' })
  }
  const user = uni.getStorageSync('userInfo') || {}
  const uid = user._id || 'anonymous'
  const pid = user.activeProfileId || ''
  const mac = String(user.boundDeviceMac || uni.getStorageSync('firmwareMac') || '').toUpperCase()
  if (!uid || uid === 'anonymous' || !pid || !mac) {
    return uni.showToast({ title: '未绑定手环或未建档', icon: 'none' })
  }

  const hasHrRestInput = (currentTest.value.inputs || []).some(m => m.key === 'HRrest')

  const finalHrRest = hrRestSource.value === 'sleep'
    ? hrRest.value
    : (hasHrRestInput && measurements.value.HRrest != null && Number(measurements.value.HRrest) > 0
        ? Number(measurements.value.HRrest)
        : hrRest.value)

  let finalHrRestSource = hrRestSource.value
  if (hrRestSource.value === 'sleep') {
    finalHrRestSource = 'sleep'
  } else if (hrRestSource.value === 'profile' && finalHrRest !== hrRest.value) {
    finalHrRestSource = 'manual'
  } else if (hrRestSource.value === 'none' && finalHrRest > 0) {
    finalHrRestSource = 'manual'
  }

  const confirmedHrAvg = currentTest.value.id === 'run_2km'
    ? Number(measurements.value.HR_V ?? hrAvg.value) || 0
    : Number(hrAvg.value) || 0
  let hrValid, hrRatio, hrr
  if (currentTest.value.id === 'run_2km') {
    const age = Number(profile.value.age) || 0
    const HRmax = 208 - 0.7 * age
    const rest = Number(finalHrRest) || 0
    const hrV = confirmedHrAvg
    if (HRmax > rest && rest > 0 && hrV > 0) {
      hrRatio = Number((hrV / HRmax).toFixed(4))
      hrr = Number(((hrV - rest) / (HRmax - rest)).toFixed(4))
      if (isSportModeRef.value === true) {
        hrValid = hrV > rest
      } else {
        hrValid = hrRatio >= 0.7 || hrr >= 0.5
      }
    } else {
      hrRatio = 0
      hrr = 0
      hrValid = false
    }
  }

  // A timeout can follow a committed write. Keep one timestamp for the same
  // result on retry, and use the measurement end time for recorded workouts.
  const signature=JSON.stringify([uid,pid,mac,currentTest.value.id,testStartedAt,vo2Result.value,vo2Source.value,measurements.value,profile.value,finalHrRest,confirmedHrAvg])
  if(!_saveIdentity||_saveIdentity.signature!==signature)_saveIdentity={signature,ts:testStartedAt>0?testStartedAt+testElapsed.value*1000:Date.now()}
  saving.value = true
  try {
    const res = await callCloudFunction({
      name: 'saveVo2maxTest',
      data: {
        userId: uid, firmwareMac: mac, profileId: pid,
        profile: { ...profile.value },
        testId: currentTest.value.id, testName: currentTest.value.name, testFormula: currentTest.value.formula,
        measurements: { ...measurements.value, deviceHrAvg:Number(hrAvg.value)||0 },
        liveData: {
          elapsed: testElapsed.value, hrMax: hrMax.value,
          sportStartAt: testStartedAt,
          sportEndAt: testStartedAt + testElapsed.value * 1000,
          hrRest: finalHrRest,
          hrRestSource: finalHrRestSource,
          hrAvg: confirmedHrAvg, steps: liveSteps.value,
          calories: liveCalories.value, distance: liveDistance.value,
          isSportMode: isSportModeRef.value === true,
          hrValid, hrRatio, hrr,
          hrVt1: hrThresholds.value?.hrVt1 || undefined,
          hrVt2: hrThresholds.value?.hrVt2 || undefined,
          hrMaxFromFormula: hrThresholds.value?.hrMax || undefined
        },
        vo2max: vo2Result.value,
        vo2Source: vo2Source.value,
        adviceLevel: advice.value.level,
        ts: _saveIdentity.ts
      }
    })
    const r = (res && res.result) || {}
    if (r.code === 2) {
      return uni.showToast({ title: r.msg || '心率未达标，本次推算未保存', icon: 'none', duration: 3500 })
    }

    if (r.code !== 0) throw new Error(r.msg || '保存失败')

    // 保存成功后清除缓存，确保 MPA 立即使用新参数
    invalidateMetParamsCache()
    uni.$emit('vo2max-saved',{recordId:r.id,metParams:r.metParams||null})
    try { uni.removeStorageSync('vo2max_manual_override') } catch(e) {}

    uni.showToast({ title: '已保存', icon: 'success' })
    loadHistory()
    if (currentTest.value.id === 'run_2km') {
      _lastMonthlyLoadAt = 0
      loadMonthlyVo2max(true).catch(() => {})
    }
  } catch (e) {
    reportError('vo2max.save', e)
    uni.showToast({ title: '保存失败', icon: 'none' })
  } finally {
    saving.value = false
  }
}

const resetAll = () => {
  _saveIdentity=null
  resetLiveState()
  measurements.value = {}
  selectedTestId.value = ''
  currentTest.value = null
  manualVo2max.value = null
  vo2Source.value = ''
  stepIndex.value = 0
  loadHrThresholds().catch(() => {})
}

const backToSelectTest = () => {
  hrRestSource.value = 'none'
  hrRest.value = 0
  measurements.value = {}
  stepIndex.value = 0
  loadHrThresholds().catch(() => {})
}

// 接收 18 优先、09 增量兜底后的会话数据。
const onBleRealtime = (data) => {
  if (!testRunning.value || !data || !['sport','sport-fallback'].includes(data.source)) return
  if(typeof data.isSportMode==='boolean')isSportModeRef.value=data.isSportMode

  if (data.hr != null) {
    const h = Number(data.hr)
    if (!Number.isNaN(h) && h > 0 && h <= 250) {
      _lastHrFrameAt = Date.now()
      liveHr.value = h
      if (h > hrMax.value) hrMax.value = h
      pushHrSample(h)
    }
  }

  if (['sport','sport-fallback'].includes(data.source)) {
    _lastSportFrameAt = Date.now()
    if (data.sportSteps != null) liveSteps.value = Number(data.sportSteps) || 0
    if (data.sportCalories != null) liveCalories.value = Number(data.sportCalories) || 0
    if (data.sportDistance != null) liveDistance.value = Number(data.sportDistance) || 0
  }
  checkVoiceCues()
}

const onSportStartOk = (info) => {
  if (_pendingStartWaiter) {
    _pendingStartWaiter.resolve({ ok: true, devStartTs: info?.devStartTs || Date.now() })
    _pendingStartWaiter = null
  }
}

const onSportStartFailed = (info) => {
  if (_pendingStartWaiter) {
    _pendingStartWaiter.resolve({ ok: false, reason: info?.reason })
    _pendingStartWaiter = null
  }
  if (!testRunning.value) return
  uni.showToast({ title: '手环未开启运动模式', icon: 'none', duration: 2500 })
}

const onSportStoppedExternal = () => {
  if (testRunning.value) { stopTest().catch(() => {}) }
}
let _inactivePromptOpen=false
const onSportInactiveWarning=({level})=>{
  if(!testRunning.value||_inactivePromptOpen)return
  _inactivePromptOpen=true
  uni.showModal({title:'是否结束测试',content:`手环提示运动已持续${level===2?20:10}分钟且步数不足80步，是否结束本次测试？`,confirmText:'结束测试',cancelText:'继续测试',
    success:r=>{if(r.confirm)stopTest().catch(()=>{})},complete:()=>{_inactivePromptOpen=false}})
}
const onSportAutoStopped=({reason})=>{
  if(!testRunning.value)return
  stopTest({sendCommand:false}).then(()=>{
    if(!_disposed)uni.showModal({title:'测试已结束',content:reason===2?'手环检测到长时间步数不足，已自动结束测试。':'手环已结束本次测试。',showCancel:false})
  }).catch(e=>reportError('vo2max.autoStop',e))
}

const avgPaceText = computed(() => {
  const t = currentTest.value
  if (!t) return ''
  let secPerKm = 0
  if (t.id === 'cooper_12min') {
    const D = Number(measurements.value.D) || 0
    if (D > 0 && testElapsed.value > 0) secPerKm = testElapsed.value / (D / 1000)
  } else if (t.id === 'run_2km') {
    const vKph = Number(measurements.value.V) || 0
    if (vKph > 0) secPerKm = 3600 / vKph
  } else if (t.id === 'six_mwt') {
    const D = Number(measurements.value.D) || 0
    if (D > 0 && testElapsed.value > 0) secPerKm = testElapsed.value / (D / 1000)
  }
  if (!secPerKm || !Number.isFinite(secPerKm)) return ''
  const m = Math.floor(secPerKm / 60)
  const s = Math.round(secPerKm % 60)
  return `${m}'${String(s).padStart(2, '0')}"/km`
})

const progressPct = computed(() => {
  const dur = currentTest.value?.duration
  if (!dur) return 0
  return Math.min(100, Math.round(testElapsed.value / dur * 100))
})

const hrValidClass = computed(() => {
  if (currentTest.value?.id !== 'run_2km') return ''
  const age = Number(profile.value.age) || 0
  const HRmax = 208 - 0.7 * age
  const rest = Number(measurements.value.HRrest ?? hrRest.value) || 0
  const hrV = Number(measurements.value.HR_V ?? hrAvg.value) || 0
  if (HRmax <= rest || rest <= 0 || hrV <= 0) return 'warn'
  if (isSportModeRef.value === true) return hrV > rest ? 'ok' : 'warn'
  const hrRatio = hrV / HRmax
  const hrr = (hrV - rest) / (HRmax - rest)
  return (hrRatio >= 0.7 || hrr >= 0.5) ? 'ok' : 'warn'
})

const hrValidText = computed(() => {
  if (currentTest.value?.id !== 'run_2km') return ''
  const age = Number(profile.value.age) || 0
  const HRmax = 208 - 0.7 * age
  const rest = Number(measurements.value.HRrest ?? hrRest.value) || 0
  const hrV = Number(measurements.value.HR_V ?? hrAvg.value) || 0
  if (HRmax <= rest || rest <= 0 || hrV <= 0) return '心率数据不完整，无法校验有效性'
  if (isSportModeRef.value === true) {
    return hrV > rest ? '运动模式已开启，心率有效' : '运动模式已开启，但心率不高于静息心率'
  }
  const hrRatio = (hrV / HRmax * 100).toFixed(1)
  const hrr = ((hrV - rest) / (HRmax - rest) * 100).toFixed(1)
  if (hrRatio >= 70 || hrr >= 50) return `未开启运动模式，HR_V=${hrV}（${hrRatio}% HRmax，HRR=${hrr}%）达标`
  return `未开启运动模式，HR_V=${hrV}（${hrRatio}% HRmax，HRR=${hrr}%）未达标，本次推算无效`
})

const monthlyExcludeTip = computed(() => {
  if (currentTest.value?.id !== 'run_2km') return ''
  if (isSportModeRef.value !== true) {
    return '本次运动模式未开启，结果可保存，但不会纳入月度修正（月度修正只取运动模式成功的记录）。'
  }
  if (testElapsed.value < 600) {
    return `本次时长 ${testElapsed.value} 秒 < 10 分钟，结果可保存，但不会纳入月度修正。`
  }
  return ''
})

onShow(async () => {
  if(!testRunning.value&&!testStarting.value&&stepIndex.value!==2&&hrRestSource.value==='sleep'&&hrRestEvidence.value?.monthKey!==getRestMonthKey()){
    hrRest.value=0;hrRestSource.value='none';hrRestEvidence.value=null;hrThresholds.value=null;_lastEstimateHrRestAt=0
  }
  await loadProfile()
  checkBleReady()
  loadHistory()
  loadHrThresholds().catch(() => {})
  if (stepIndex.value === 0) {
    if (selectedTestId.value && !availableTests.value.find(t => t.id === selectedTestId.value)) {
      selectedTestId.value = ''
      currentTest.value = null
    }
  }
  if (currentTest.value?.id === 'run_2km') {
    loadMonthlyVo2max(true).catch(() => {})
  }
})

onMounted(() => {
  uni.$on('ble-realtime', onBleRealtime)
  uni.$on('ble-connected', checkBleReady)
  uni.$on('sport-start-ok', onSportStartOk)
  uni.$on('sport-start-failed', onSportStartFailed)
  uni.$on('sport-stopped-external', onSportStoppedExternal)
  uni.$on('sport-inactive-warning', onSportInactiveWarning)
  uni.$on('sport-auto-stopped', onSportAutoStopped)
  uni.$on('sleep-sync-done', onSleepSyncDone)
  uni.$on('sleep-raw-rebuilt', onSleepSyncDone)
  uni.$on('hr-sync-done', onSleepSyncDone)
  uni.$on('step-full-history-sync-done', onSleepSyncDone)
})

const cleanup = () => {
  if (_disposed) return
  _disposed = true
  ++_runToken
  if (_pendingStartWaiter) {
    _pendingStartWaiter.resolve({ ok: false, reason: 'page_unloaded' })
    _pendingStartWaiter = null
  }
  uni.$off('ble-realtime', onBleRealtime)
  uni.$off('ble-connected', checkBleReady)
  uni.$off('sport-start-ok', onSportStartOk)
  uni.$off('sport-start-failed', onSportStartFailed)
  uni.$off('sport-stopped-external', onSportStoppedExternal)
  uni.$off('sport-inactive-warning', onSportInactiveWarning)
  uni.$off('sport-auto-stopped', onSportAutoStopped)
  uni.$off('sleep-sync-done', onSleepSyncDone)
  uni.$off('sleep-raw-rebuilt', onSleepSyncDone)
  uni.$off('hr-sync-done', onSleepSyncDone)
  uni.$off('step-full-history-sync-done', onSleepSyncDone)
  if (_restRefreshTimer) { clearTimeout(_restRefreshTimer); _restRefreshTimer = null }
  if (testRunning.value || testStarting.value) {
    try { uni.setStorageSync('vo2max_stopping', Date.now()) } catch (e) {}
    if (_ownsTestDevice) {
      try { sendBle(buildStopSportMode()).catch(() => {}) } catch (e) {}
      try { uni.$emit('sport-stopped', { skip0x5C: true }) } catch (e) {}
    }
    if (_testSessionId && getSessionId() === _testSessionId) {
      try { stopSession().catch(() => {}) } catch (e) {}
    }
    _testSessionId = ''; _ownsTestDevice = false
    setTimeout(() => {
      uni.$emit('ble-resume-background-sync')
    }, 2000)
  }
  if (durationTimer) { clearInterval(durationTimer); durationTimer = null }
  testRunning.value = false
  testStarting.value = false
  stopStoragePoll()
  stopVoice()
}
onUnload(cleanup)
onUnmounted(cleanup)

const formatDuration = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0))
  const m = Math.floor(s / 60)
  const ss = s % 60
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

const goBack = () => uni.navigateBack()
</script>

<style scoped lang="scss">
.vo2-page { width: 100%; height: 100vh; overflow: hidden; background: #0a0f14; display: flex; flex-direction: column; }
.nav-bar { display: flex; align-items: center; justify-content: space-between; padding: 0 24rpx; height: 88rpx; margin-top: env(safe-area-inset-top); }
.nav-left, .nav-right { width: 80rpx; height: 80rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { flex: 1; text-align: center; font-size: 32rpx; font-weight: 600; color: #ffffff; }

.step-bar { display: flex; align-items: center; justify-content: space-between; padding: 20rpx 40rpx 10rpx; }
.step-item { display: flex; flex-direction: column; align-items: center; flex: 1; gap: 6rpx; }
.step-dot { width: 44rpx; height: 44rpx; border-radius: 50%; background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.5); display: flex; align-items: center; justify-content: center; font-size: 22rpx; }
.step-item.active .step-dot { background: #00C853; color: #ffffff; }
.step-item.current .step-dot { box-shadow: 0 0 0 6rpx rgba(0,200,83,0.2); }
.step-name { font-size: 20rpx; color: rgba(255,255,255,0.5); }
.step-item.active .step-name { color: #ffffff; }

.content { flex: 1; height: 0; width: 100%; box-sizing: border-box; padding: 20rpx 30rpx 80rpx; }
.section-title { font-size: 32rpx; font-weight: 700; color: #ffffff; margin: 20rpx 0 24rpx; }
.section-sub-title { font-size: 26rpx; color: #00C853; margin: 30rpx 0 16rpx; }

.profile-summary { background: rgba(0,200,83,0.08); border: 1rpx solid rgba(0,200,83,0.25); border-radius: 12rpx; padding: 16rpx 20rpx; margin-bottom: 16rpx; }
.profile-summary.warn { background: rgba(255,180,80,0.08); border-color: rgba(255,180,80,0.3); }
.profile-text { font-size: 24rpx; color: rgba(255,255,255,0.85); }

.hr-threshold-card { box-sizing: border-box; background: rgba(0,200,255,0.05); border: 1rpx solid rgba(0,200,255,0.25); border-radius: 16rpx; padding: 24rpx; margin-bottom: 20rpx; }
.hr-threshold-card.compact { padding: 20rpx 24rpx; }
.threshold-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16rpx; gap: 12rpx; flex-wrap: wrap; }
.threshold-title { font-size: 26rpx; color: #00E5FF; font-weight: 600; }
.threshold-actions { display: flex; align-items: center; gap: 12rpx; flex-shrink: 0; }
.threshold-source { font-size: 20rpx; color: rgba(255,255,255,0.5); }
.refresh-btn { padding: 6rpx 18rpx; background: rgba(0,200,255,0.15); border: 1rpx solid rgba(0,200,255,0.4); border-radius: 24rpx; }
.refresh-btn:active { background: rgba(0,200,255,0.3); }
.refresh-text { font-size: 20rpx; color: #00E5FF; }
.threshold-grid { display: flex; gap: 12rpx; margin-bottom: 16rpx; }
.threshold-item { flex: 1; background: rgba(0,0,0,0.25); border-radius: 12rpx; padding: 16rpx 12rpx; display: flex; flex-direction: column; align-items: center; gap: 6rpx; }
.threshold-item.vt1 { border: 1rpx solid rgba(0,200,255,0.35); }
.threshold-item.vt2 { border: 1rpx solid rgba(255,140,0,0.35); }
.threshold-label { font-size: 20rpx; color: rgba(255,255,255,0.65); text-align: center; }
.threshold-value { font-size: 40rpx; font-weight: 800; color: #ffffff; line-height: 1.1; }
.threshold-item.vt1 .threshold-value { color: #00E5FF; }
.threshold-item.vt2 .threshold-value { color: #FFB04D; }
.threshold-unit { font-size: 18rpx; color: rgba(255,255,255,0.5); }
.threshold-zones { background: rgba(0,0,0,0.2); border-radius: 12rpx; padding: 14rpx 20rpx; margin-bottom: 12rpx; display: flex; flex-direction: column; gap: 6rpx; }
.zone-line { font-size: 22rpx; color: rgba(255,255,255,0.8); line-height: 1.5; }
.threshold-warning { display: block; font-size: 20rpx; color: #ff8080; line-height: 1.5; margin-bottom: 8rpx; }
.threshold-formula { display: block; font-size: 18rpx; color: rgba(255,255,255,0.45); line-height: 1.5; }
.hr-threshold-empty { box-sizing: border-box; background: rgba(255,180,80,0.08); border: 1rpx solid rgba(255,180,80,0.3); border-radius: 12rpx; padding: 16rpx 20rpx; margin-bottom: 16rpx; text-align: center; }
.hr-threshold-empty .empty-text { font-size: 22rpx; color: rgba(255,180,80,0.9); }

.ble-warning { background: rgba(255,180,80,0.12); border: 1rpx solid rgba(255,180,80,0.4); border-radius: 12rpx; padding: 16rpx 20rpx; margin-bottom: 16rpx; }
.ble-warning-text { font-size: 22rpx; color: rgba(255,180,80,0.95); line-height: 1.5; }

.empty-tip { padding: 60rpx 20rpx; text-align: center; color: rgba(255,255,255,0.5); font-size: 26rpx; }

.test-card { box-sizing: border-box; background: rgba(255,255,255,0.04); border-radius: 20rpx; padding: 26rpx; margin-bottom: 20rpx; border: 2rpx solid transparent; }
.test-card.selected { border-color: #00C853; background: rgba(0,200,83,0.08); }
.test-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8rpx; }
.test-name { font-size: 30rpx; font-weight: 700; color: #ffffff; }
.test-age-badge { font-size: 20rpx; color: #00C853; background: rgba(0,200,83,0.15); padding: 4rpx 14rpx; border-radius: 20rpx; }
.test-sub { font-size: 22rpx; color: rgba(255,255,255,0.5); display: block; margin-bottom: 12rpx; }
.test-target { display: flex; margin-bottom: 10rpx; }
.test-target-label { font-size: 22rpx; color: rgba(255,255,255,0.5); }
.test-target-value { font-size: 22rpx; color: #ffffff; flex: 1; }

.guide-block { background: rgba(0,0,0,0.25); border-radius: 12rpx; padding: 16rpx 20rpx; margin: 14rpx 0; }
.guide-title { font-size: 22rpx; color: #00C853; display: block; margin-bottom: 8rpx; }
.guide-item { display: flex; margin-top: 6rpx; }
.guide-dot { font-size: 22rpx; color: #00C853; min-width: 32rpx; }
.guide-text { font-size: 22rpx; color: rgba(255,255,255,0.85); flex: 1; line-height: 1.5; }

.test-note { display: block; margin-top: 14rpx; font-size: 20rpx; color: rgba(255,180,80,0.8); line-height: 1.5; }

.btn-row { display: flex; gap: 20rpx; margin-top: 30rpx; }
.btn { flex: 1; height: 92rpx; border-radius: 46rpx; display: flex; align-items: center; justify-content: center; font-size: 28rpx; font-weight: 600; }
.btn.primary { background: #00C853; color: #ffffff; }
.btn.primary.disabled { opacity: 0.4; }
.btn.ghost { background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.8); }
.btn.danger { background: #ff4d4f; color: #ffffff; }

.live-panel { box-sizing: border-box; width: 100%; overflow: hidden; background: rgba(255,255,255,0.04); border-radius: 20rpx; padding: 20rpx 36rpx; }
.live-row { display: flex; align-items: center; justify-content: space-between; gap: 24rpx; padding: 14rpx 0; border-bottom: 1rpx solid rgba(255,255,255,0.06); }
.live-row:last-child { border-bottom: none; }
.live-label { flex: 0 0 auto; max-width: 55%; font-size: 26rpx; color: rgba(255,255,255,0.6); line-height: 1.4; }
.live-value { flex: 1 1 auto; min-width: 0; text-align: right; font-size: 28rpx; color: #ffffff; font-weight: 600; line-height: 1.4; word-break: break-word; }
.live-value.hr { color: #ff4d6d; }
.muted { color: rgba(255,255,255,0.4); font-size: 22rpx; }

.progress-bar { margin-top: 20rpx; height: 12rpx; background: rgba(255,255,255,0.08); border-radius: 6rpx; overflow: hidden; }
.progress-fill { height: 100%; background: linear-gradient(90deg, #00C853, #7CFF9E); transition: width 0.3s; }

.rest-hint { margin-top: 16rpx; padding: 12rpx 20rpx; background: rgba(255,180,80,0.08); border: 1rpx solid rgba(255,180,80,0.25); border-radius: 12rpx; }
.rest-hint-text { font-size: 22rpx; color: rgba(255,180,80,0.9); line-height: 1.5; }

.ref-card { box-sizing: border-box; margin-top: 30rpx; background: rgba(0,200,83,0.05); border: 1rpx solid rgba(0,200,83,0.2); border-radius: 20rpx; padding: 24rpx; }
.ref-title { font-size: 26rpx; color: #00C853; font-weight: 600; margin-bottom: 12rpx; }
.ref-formula { display: block; font-size: 22rpx; color: rgba(255,255,255,0.85); font-family: monospace; margin-bottom: 6rpx; }
.ref-note { display: block; margin-top: 12rpx; font-size: 20rpx; color: rgba(255,180,80,0.8); line-height: 1.5; }

.result-summary { box-sizing: border-box; background: rgba(255,255,255,0.04); border-radius: 20rpx; padding: 20rpx 26rpx; margin-bottom: 20rpx; }
.result-row { display: flex; justify-content: space-between; gap: 20rpx; padding: 10rpx 0; font-size: 26rpx; color: rgba(255,255,255,0.75); }
.result-row > text:first-child { flex: 0 0 auto; }
.result-row > text:last-child { flex: 1 1 auto; min-width: 0; text-align: right; color: #ffffff; font-weight: 600; word-break: break-word; }

.field { box-sizing: border-box; background: rgba(255,255,255,0.04); border-radius: 16rpx; padding: 20rpx 24rpx; margin-bottom: 20rpx; }
.field-label { font-size: 26rpx; color: rgba(255,255,255,0.7); }
.input-row { display: flex; align-items: center; margin-top: 12rpx; gap: 12rpx; }
.field-input { flex: 1; min-width: 0; height: 72rpx; background: rgba(0,0,0,0.4); border-radius: 12rpx; padding: 0 20rpx; color: #ffffff; font-size: 30rpx; }
.field-input.disabled { opacity: 0.55; }
.field-unit { font-size: 26rpx; color: rgba(255,255,255,0.6); width: 80rpx; text-align: right; }
.hex-preview { font-size: 20rpx; color: rgba(0,200,83,0.75); margin-top: 10rpx; line-height: 1.5; display: block; }
.field-tip { font-size: 20rpx; color: rgba(255,180,80,0.85); margin-bottom: 12rpx; display: block; line-height: 1.5; }

.priority-hint { background: rgba(0,0,0,0.25); border-radius: 12rpx; padding: 14rpx 20rpx; margin-bottom: 12rpx; }
.priority-line { display: block; font-size: 20rpx; color: rgba(255,255,255,0.7); line-height: 1.6; }

.result-card { box-sizing: border-box; margin-top: 30rpx; background: linear-gradient(135deg, #0A1C1A 0%, #020504 100%); border: 1rpx solid rgba(0,200,83,0.3); border-radius: 24rpx; padding: 40rpx 30rpx; text-align: center; }
.result-label { font-size: 26rpx; color: rgba(255,255,255,0.6); }
.result-value { display: block; font-size: 96rpx; font-weight: 800; color: #00C853; line-height: 1.1; margin-top: 10rpx; }
.result-unit { font-size: 24rpx; color: rgba(255,255,255,0.6); }

.advice-block { margin-top: 24rpx; padding: 18rpx 20rpx; background: rgba(0,200,83,0.08); border-radius: 12rpx; text-align: left; }
.advice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8rpx; gap: 12rpx; }
.advice-level { font-size: 24rpx; color: #00C853; font-weight: 700; }
.advice-text { font-size: 22rpx; color: rgba(255,255,255,0.85); line-height: 1.6; }

.result-formula { margin-top: 20rpx; text-align: left; }
.result-formula-label { font-size: 22rpx; color: #00C853; }
.result-formula-value { display: block; font-size: 22rpx; color: rgba(255,255,255,0.85); font-family: monospace; margin-top: 6rpx; }
.result-actions { display: flex; gap: 20rpx; margin-top: 30rpx; }

.warn-tip { margin-top: 20rpx; padding: 16rpx 20rpx; background: rgba(255,77,79,0.1); border: 1rpx solid rgba(255,77,79,0.4); border-radius: 12rpx; }
.warn-text { font-size: 22rpx; color: #ff8080; line-height: 1.6; }

.hr-valid-tip { margin-top: 20rpx; padding: 16rpx 20rpx; border-radius: 12rpx; }
.hr-valid-tip.ok { background: rgba(0,200,83,0.1); border: 1rpx solid rgba(0,200,83,0.4); }
.hr-valid-tip.ok text { font-size: 22rpx; color: #52c41a; line-height: 1.6; }
.hr-valid-tip.warn { background: rgba(255,77,79,0.1); border: 1rpx solid rgba(255,77,79,0.4); }
.hr-valid-tip.warn text { font-size: 22rpx; color: #ff8080; line-height: 1.6; }

.monthly-card { box-sizing: border-box; background: rgba(0,200,83,0.06); border: 1rpx solid rgba(0,200,83,0.25); border-radius: 16rpx; padding: 24rpx; margin-bottom: 20rpx; }
.monthly-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16rpx; }
.monthly-title { font-size: 26rpx; color: #00C853; font-weight: 600; }
.monthly-loading { font-size: 20rpx; color: rgba(255,255,255,0.5); }
.monthly-body { display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
.monthly-badge { width: 100%; background: rgba(255,180,80,0.1); border: 1rpx solid rgba(255,180,80,0.35); border-radius: 10rpx; padding: 10rpx 16rpx; margin-bottom: 8rpx; display: flex; flex-direction: column; gap: 4rpx; }
.badge-text { font-size: 22rpx; color: #ffb450; font-weight: 600; }
.badge-desc { font-size: 18rpx; color: rgba(255,180,80,0.85); line-height: 1.4; }
.monthly-value { font-size: 64rpx; font-weight: 800; color: #00C853; line-height: 1.1; }
.monthly-unit { font-size: 20rpx; color: rgba(255,255,255,0.6); }
.monthly-desc { font-size: 20rpx; color: rgba(255,255,255,0.7); text-align: center; margin-top: 8rpx; line-height: 1.5; }
.monthly-records { width: 100%; margin-top: 16rpx; display: flex; flex-direction: column; gap: 8rpx; }
.monthly-record { display: flex; justify-content: space-between; padding: 8rpx 12rpx; background: rgba(0,0,0,0.2); border-radius: 8rpx; font-size: 20rpx; color: rgba(255,255,255,0.8); }
.record-date { flex: 0 0 auto; }
.record-hr { flex: 1; text-align: center; color: rgba(255,255,255,0.6); }
.record-vo2 { flex: 0 0 auto; color: #00C853; font-weight: 600; }
.monthly-actions { margin-top: 16rpx; display: flex; justify-content: center; }
.btn-mini { padding: 12rpx 32rpx; background: rgba(0,200,83,0.2); border: 1rpx solid rgba(0,200,83,0.4); border-radius: 32rpx; }
.btn-mini text { font-size: 22rpx; color: #00C853; }
.monthly-empty { padding: 20rpx 0; text-align: center; }
.monthly-empty-text { font-size: 22rpx; color: rgba(255,180,80,0.85); line-height: 1.5; }

.history-section { margin-top: 40rpx; margin-bottom: 40rpx; }
.history-card { box-sizing: border-box; background: rgba(255,255,255,0.04); border-radius: 16rpx; padding: 20rpx 26rpx; margin-bottom: 16rpx; display: flex; justify-content: space-between; align-items: center; }
.history-left { display: flex; flex-direction: column; gap: 6rpx; min-width: 0; }
.history-name { font-size: 26rpx; color: #ffffff; font-weight: 600; }
.history-date { font-size: 22rpx; color: rgba(255,255,255,0.5); }
.history-right { display: flex; flex-direction: column; align-items: flex-end; gap: 6rpx; flex-shrink: 0; }
.history-val { font-size: 32rpx; font-weight: 700; color: #00C853; font-family: monospace; }
.history-tags { display: flex; gap: 6rpx; }
.history-level { font-size: 20rpx; padding: 2rpx 10rpx; border-radius: 8rpx; }
.level-excellent { background: rgba(82,196,26,0.2); color: #52c41a; }
.level-good { background: rgba(0,200,83,0.2); color: #00C853; }
.level-normal { background: rgba(250,173,20,0.2); color: #faad14; }
.level-low { background: rgba(250,140,22,0.2); color: #fa8c16; }
.level-poor { background: rgba(255,77,79,0.2); color: #ff4d4f; }

.source-badge { font-size: 20rpx; padding: 2rpx 10rpx; border-radius: 8rpx; }
.source-tag { font-size: 20rpx; padding: 2rpx 10rpx; border-radius: 8rpx; }
.source-test { background: rgba(24,144,255,0.2); color: #1890ff; }
.source-manual { background: rgba(250,173,20,0.2); color: #faad14; }
.source-profile { background: rgba(150,150,150,0.2); color: #b0b0b0; }
</style>