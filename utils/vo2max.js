export const SEX_FEMALE = 0
export const SEX_MALE = 1

export const VO2MAX_TESTS = [
  {
    id: 'run_2km',
    name: '2 公里跑测试',
    subtitle: '2-km Run Test (METmax 推算)',
    ageMin: 16,
    ageMax: 59,
    target:
      '成人（16–59 岁，适合能够完成近最大强度跑的人群）。未选择运动模式时，心率需达到 HR_V ≥ 70% HRmax 或 HRR ≥ 50% 才作为有效推算；月度修正需单次运动 ≥10 分钟，取当月平均 HR_V 最高的 3 次记录推算后取平均。',
    guide: [
      '在最短时间内完成 2 公里，尽量接近自己的最大强度。',
      '请合理分配体力，不要一开始跑得过快。',
      '请选择平坦、安全的跑步场地，测试前进行简单热身。',
      '未选择运动模式时，只有 HR_V ≥ 70% HRmax 或心率储备 HRR ≥ 50%，本次推算才作为有效数据。',
      '月度修正时每次运动需持续 10 分钟以上。',
      '每月选取一个月内平均 HR_V 最高的三次运动记录，分别推算 VO₂max 后取平均值，每月修正一次。'
    ],
    startVoice: '目标距离为2公里，请按照自己能够维持的较快速度完成。3、2、1，开始。',
    voiceCues: [
      { atDistance: 500,  text: '已完成500米。' },
      { atDistance: 1000, text: '已完成1公里，一半完成。' },
      { atDistance: 1500, text: '还有500米。' },
      { atDistance: 1800, text: '最后200米。' }
    ],
    endVoice: '2公里完成，测试结束。请减速慢走恢复。',
    metrics: ['完成时间', '平均配速', '运动平均心率', '最大心率', '估算VO₂max'],
    formula: 'VO₂max = 0.2 × V(m/min) × (HRmax − HRrest) / (HR_V − HRrest) + 3.5',
    formula2:
      'V(m/min) = V(km/h) × 1000 / 60；HRmax = 208 − 0.7 × 年龄；HRR = (HR_V − HRrest) / (HRmax − HRrest) × 100%',
    variables: [
      { key: 'V',      label: '运动时平均速度', unit: 'km/h' },
      { key: 'HR_V',   label: '运动时平均心率', unit: 'bpm' },
      { key: 'HRrest', label: '安静心率',       unit: 'bpm' },
      { key: 'HRmax',  label: '最大心率（公式推算 208 − 0.7×年龄）', unit: 'bpm' }
    ],
    note:
      'HRmax = 208 − 0.7 × 年龄；HRrest 取醒来到首次起床活动前的短时心率均值，当月至少 1 次可用，优先 3 次取均值，每月修正。输出单位为 mL·kg⁻¹·min⁻¹。' +
      '有效性要求：未选择运动模式时，HR_V ≥ 70% HRmax 或 HRR ≥ 50%；每次运动 ≥10 分钟；' +
      '每月取平均 HR_V 最高的三次记录分别推算 VO₂max 后取平均，每月修正一次。',
    inputs: [
      { key: 'V',      label: '运动时平均速度', unit: 'km/h', type: 'float', default: 10 },
      { key: 'HR_V',   label: '运动时平均心率', unit: 'bpm',  type: 'int',   default: 160 },
      { key: 'HRrest', label: '安静心率',       unit: 'bpm',  type: 'int',   default: 60 }
    ],
    calc: (p, m) => {
      const V_kph = Number(m.V) || 0
      const HR_V  = Number(m.HR_V) || 0
      const HRrest = Number(m.HRrest) || 0
      const age = Number(p.age) || 0
      const HRmax = 208 - 0.7 * age

      if (V_kph <= 0 || HR_V <= 0 || HRrest <= 0) return null
      if (HR_V <= HRrest) return null
      if (HRmax <= HRrest) return null

      if (m.isSportMode !== true) {
        const hrRatio = HR_V / HRmax
        const hrr = (HR_V - HRrest) / (HRmax - HRrest)
        if (!(hrRatio >= 0.7 || hrr >= 0.5)) return null
      }

      const V_mpm = (V_kph * 1000) / 60
      return 0.2 * V_mpm * ((HRmax - HRrest) / (HR_V - HRrest)) + 3.5
    }
  },
  {
    id: 'cooper_12min',
    name: 'Cooper 12 分钟跑',
    subtitle: 'Cooper 12-min Run',
    ageMin: 18,
    ageMax: 59,
    target: '成人（18–59 岁，适合能够完成近最大跑测试的人群）',
    guide: [
      '在12分钟内尽可能完成更远的距离。',
      '请合理分配体力，不要一开始跑得过快。',
      '请选择平坦、安全的跑步场地，测试前进行简单热身。'
    ],
    startVoice: '12分钟内请尽可能完成更远的距离，保持适合自己的节奏，不要一开始冲得过快。3、2、1，开始。',
    voiceCues: [
      { at: 180, text: '已完成3分钟，请保持自己的节奏。' },
      { at: 360, text: '已经完成一半，还有6分钟。' },
      { at: 540, text: '还有3分钟。' },
      { at: 660, text: '最后1分钟。' },
      { at: 710, text: '最后10秒。' }
    ],
    endVoice: '时间到，测试完成。请减速慢走，不要立即停下。',
    metrics: ['12 min 总距离', '平均配速', '平均心率', '最高心率', '估算VO₂max'],
    formula: 'VO₂max ≈ (D − 504.9) / 44.73',
    variables: [{ key: 'D', label: '12 min 内完成距离', unit: 'm' }],
    note:
      'D=12 min 内完成距离（m）；输出单位为 mL·kg⁻¹·min⁻¹。原始验证对象为美国空军男性，因此用于女性、普通成年人或不同体适能人群时属于外部应用，不应表述为“成人通用公式”。',
    inputs: [{ key: 'D', label: '12 min 内完成距离', unit: 'm', type: 'float', default: 2000 }],
    calc: (p, m) => ((Number(m.D) || 0) - 504.9) / 44.73,
    duration: 720
  },
  {
    id: 'six_mwt',
    name: '6 分钟步行测试',
    subtitle: '6-min Walk Test (6MWT)',
    ageMin: 60,
    ageMax: 80,
    target: '健康老年人（60–80 岁）',
    guide: [
      '请保持步行，不要跑步，在6分钟内尽可能多走一些距离。',
      '如果感觉累，可以放慢速度、停下或休息，但计时不会停止。',
      '请选择平坦、安全、无明显障碍物的步行场地。'
    ],
    startVoice: '请按照自己能够坚持6分钟的较快步行速度行走，不需要跑步。如果中途需要休息，可以停下来，感觉可以后再继续。3、2、1，开始。',
    voiceCues: [
      { at: 60,  text: '已完成1分钟，还有5分钟。' },
      { at: 120, text: '还有4分钟，请继续。' },
      { at: 180, text: '已经完成一半。' },
      { at: 240, text: '还有2分钟。' },
      { at: 300, text: '最后1分钟。' }
    ],
    restVoice: '可以休息，计时仍在继续，感觉可以后请继续步行。',
    endVoice: '时间到，测试完成，请停下休息。',
    metrics: ['6 min 步行距离', '平均心率', '最高心率', '估算VO₂max'],
    formula: 'VO₂max = 59.44 − 3.83×Sex − 0.56×Age − 0.48×BMI + 0.04×D',
    variables: [
      { key: 'Sex', label: '性别常量（男=1、女=2）', unit: '' },
      { key: 'Age', label: '年龄', unit: '岁' },
      { key: 'BMI', label: '体质指数 = 体重 kg / 身高 m²', unit: 'kg/m²' },
      { key: 'D',   label: '6 min 步行距离', unit: 'm' }
    ],
    note: 'Sex: 男=1、女=2；Age=年龄（岁）；BMI=kg/m²；D=6 min 步行距离（m）；输出单位为 mL·kg⁻¹·min⁻¹。该公式针对表面健康的 60–80 岁老年人建立。',
    inputs: [{ key: 'D', label: '6 min 步行距离', unit: 'm', type: 'float', default: 400 }],
    calc: (p, m) => {
      const sexCode = Number(p.sex) === SEX_MALE ? 1 : 2
      const age = Number(p.age) || 0
      const weight = Number(p.weight) || 0
      const height_m = (Number(p.height) || 0) / 100
      const bmi = height_m > 0 ? weight / (height_m * height_m) : 0
      const D = Number(m.D) || 0
      return 59.44 - 3.83 * sexCode - 0.56 * age - 0.48 * bmi + 0.04 * D
    },
    duration: 360
  }
]

export function isRun2kmHrValid(HR_V, HRrest, age, isSportMode = false) {
  const hrV = Number(HR_V) || 0
  const rest = Number(HRrest) || 0
  const a = Number(age) || 0
  const HRmax = 208 - 0.7 * a
  if (hrV <= 0 || rest <= 0 || HRmax <= rest) {
    return { valid: false, HRmax, hrRatio: 0, hrr: 0 }
  }
  const hrRatio = hrV / HRmax
  const hrr = (hrV - rest) / (HRmax - rest)
  if (isSportMode === true) return { valid: hrV > rest, HRmax, hrRatio, hrr }
  return { valid: hrRatio >= 0.7 || hrr >= 0.5, HRmax, hrRatio, hrr }
}

/**
 * 计算心率阈值（第一/第二通气阈）
 *
 * HRmax = 208 − 0.7 × 年龄
 * HR_VT1 = 4.866 + 0.405 × HRmax + 0.542 × HRrest
 * HR_VT2 = -2.606 + 0.773 × HRmax + 0.254 × HRrest
 *
 * @param {number} age 年龄（岁）
 * @param {number} hrRest 静息心率（bpm）
 * @returns {{ hrMax, hrRest, hrVt1, hrVt2, zones, valid, warning } | null}
 */
export function calcHrThresholds(age, hrRest) {
  const a = Number(age) || 0
  const rest = Number(hrRest) || 0
  if (a <= 0 || rest <= 0) return null

  const hrMaxRaw = 208 - 0.7 * a
  if (hrMaxRaw <= 0) return null

  const vt1Raw = 4.866 + 0.405 * hrMaxRaw + 0.542 * rest
  const vt2Raw = -2.606 + 0.773 * hrMaxRaw + 0.254 * rest

  // Keep calculation precision; only presentation formats two decimal places.
  const hrMax = hrMaxRaw
  const hrVt1 = vt1Raw
  const hrVt2 = vt2Raw

  let valid = true
  let warning = ''
  if (hrVt1 <= rest) {
    valid = false
    warning = '静息心率偏高，HR_VT1 计算值低于静息心率，建议核实静息心率'
  } else if (hrVt2 <= hrVt1) {
    valid = false
    warning = 'HR_VT2 计算值低于 HR_VT1，公式结果异常，建议核实参数'
  } else if (hrVt2 > hrMax) {
    warning = 'HR_VT2 计算值高于最大心率，公式为外推值，仅供参考'
  }

  return {
    hrMax,
    hrRest: rest,
    hrVt1,
    hrVt2,
    valid,
    warning,
    zones: {
      recovery: `≤ ${hrVt1.toFixed(2)}`,
      aerobic: `${hrVt1.toFixed(2)} ~ ${hrVt2.toFixed(2)}`,
      anaerobic: `${hrVt2.toFixed(2)} ~ ${hrMax.toFixed(2)}`
    }
  }
}

function _isSameMonth(ts, month) {
  if (!month) return true
  if (!ts) return false
  const d = new Date(Number(ts))
  if (!Number.isFinite(d.getTime())) return false
  const [y, mm] = String(month).split('-').map(Number)
  if (!y || !mm) return true
  return d.getFullYear() === y && d.getMonth() + 1 === mm
}

export function calcRun2kmMonthlyVo2max(records, profile, options = {}) {
  const { month = '', minDurationSec = 600, requiredCount = 3 } = options
  const list = Array.isArray(records) ? records : []
  const validList = []

  for (const r of list) {
    if (r.testId !== 'run_2km') continue
    if (r.vo2max == null || Number(r.vo2max) <= 0) continue

    const elapsed = Number(r.liveData?.elapsed) || 0
    if (elapsed < minDurationSec) continue

    const ts = Number(r.ts) || 0
    if (!_isSameMonth(ts, month)) continue

    const hrAvg = Number(r.liveData?.hrAvg) || 0
    const isSportMode = r.liveData?.isSportMode === true
    const hrValid = r.liveData?.hrValid === true
    if (!isSportMode || !hrValid || r.vo2Source === 'manual' || r.vo2Source === 'profile') continue

    validList.push({
      _id: r._id,
      testId: r.testId,
      vo2max: Number(r.vo2max),
      ts,
      dateKey: r.dateKey || '',
      elapsed,
      hrAvg,
      isSportMode,
      hrValid
    })
  }

  validList.sort((a, b) => b.hrAvg - a.hrAvg)
  const top = validList.slice(0, requiredCount)

  if (top.length < requiredCount) {
    return {
      vo2max: null,
      count: top.length,
      requiredCount,
      records: top,
      reason: `有效记录不足 ${requiredCount} 次（当前 ${top.length} 次）`,
      month
    }
  }

  const avg = top.reduce((sum, item) => sum + item.vo2max, 0) / top.length
  return {
    vo2max: Number(avg.toFixed(2)),
    count: top.length,
    requiredCount,
    records: top,
    month
  }
}

export function filterTests(profile) {
  const age = Number(profile.age) || 0
  const sex = Number(profile.sex)
  return VO2MAX_TESTS.filter(t => {
    if (age < t.ageMin || age > t.ageMax) return false
    if (t.sexRequired != null && t.sexRequired !== sex) return false
    return true
  })
}

export function calcVo2max(testId, profile, measurements) {
  const t = VO2MAX_TESTS.find(x => x.id === testId)
  if (!t) return null
  const v = t.calc(profile, measurements)
  return Number.isFinite(v) ? Number(v.toFixed(2)) : null
}

export function evaluateVo2max(testId, profile, measurements) {
  const t = VO2MAX_TESTS.find(x => x.id === testId)
  const fail = (code, reason) => ({ value:null, code, reason })
  if (!t) return fail('UNKNOWN_TEST', '请先选择测试项目')
  const m = measurements || {}, p = profile || {}
  for (const input of t.inputs || []) {
    if (!Number.isFinite(Number(m[input.key])) || Number(m[input.key]) <= 0) {
      return fail('MISSING_' + input.key, `请填写已确认的${input.label}（${input.unit}）`)
    }
  }
  if (testId === 'run_2km') {
    const hrV = Number(m.HR_V), rest = Number(m.HRrest), age = Number(p.age)
    if (!Number.isFinite(age) || age <= 0) return fail('MISSING_AGE', '请在个人档案填写年龄')
    const max = 208 - 0.7 * age
    if (hrV <= rest) return fail('HR_NOT_ABOVE_REST', `运动平均心率 ${hrV} bpm 必须高于安静心率 ${rest} bpm，当前无法推算；请核对测量值`)
    if (max <= rest) return fail('INVALID_REST', '安静心率须低于年龄公式推算的最大心率，请核对测量值')
    if (!isRun2kmHrValid(hrV, rest, age, m.isSportMode === true).valid) return fail('HR_INTENSITY_LOW', '未开启运动模式，心率未达到 70% HRmax 或 50% HRR，本次推算无效')
  }
  if (testId === 'six_mwt' && !(Number(p.age)>0 && Number(p.height)>0 && Number(p.weight)>0)) return fail('MISSING_PROFILE', '请在个人档案补全年龄、身高和体重')
  const value = calcVo2max(testId, p, m)
  if (value > 150) return fail('RESULT_OUT_OF_RANGE', '当前参数推算值超过可保存范围，请核对速度、运动心率和安静心率')
  return value > 0 ? { value, code:'OK', reason:'' } : fail('INVALID_RESULT', '当前测量值无法得到有效结果，请核对距离、速度和测试数据')
}

export function toHex(v) {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return '0x0'
  const intPart = Math.floor(n)
  const hasFrac = Math.abs(n - intPart) > 0.000001
  const hex = '0x' + intPart.toString(16).toUpperCase()
  return hasFrac ? `${hex} (近似，原值 ${n})` : hex
}

export function hexToDec(s) {
  const t = String(s || '').replace(/^0x/i, '').split(' ')[0].trim()
  if (!t) return null
  const n = parseInt(t, 16)
  return Number.isFinite(n) ? n : null
}

export function getVo2Advice(vo2, profile) {
  if (vo2 == null || !Number.isFinite(vo2)) {
    return { level: '--', advice: '数据不足，暂无法评估。' }
  }
  const age = Number(profile.age) || 30
  const sex = Number(profile.sex)
  const ageAdj = Math.max(0, Math.floor((age - 30) / 10)) * 3
  const sexAdj = sex === SEX_FEMALE ? 5 : 0
  const v = vo2 - ageAdj - sexAdj

  if (v >= 50) return { level: '优秀', advice: '心肺耐力非常出色，建议保持规律的有氧+力量训练，并注意恢复与睡眠。' }
  if (v >= 43) return { level: '良好', advice: '心肺耐力良好。可加入间歇训练进一步提升，每周至少 150 分钟中等强度有氧运动。' }
  if (v >= 36) return { level: '一般', advice: '心肺耐力中等。建议每周 3–5 次、每次 30 分钟以上的快走或慢跑，循序渐进增加强度。' }
  if (v >= 30) return { level: '偏低', advice: '心肺耐力偏低。建议从快走、骑行等低强度有氧开始，逐步增加时长与强度。' }
  return { level: '较差', advice: '心肺耐力较差。建议在医生指导下进行低强度运动，避免剧烈活动，注重长期坚持。' }
}