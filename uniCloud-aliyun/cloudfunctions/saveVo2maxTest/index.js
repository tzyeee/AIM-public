'use strict'
const { getOwnerLabels } = require('aim-owner-labels')
const crypto = require('crypto')
const db = uniCloud.database()
const coll = db.collection('vo2max_tests')

const VALID_LEVELS = ['优秀', '良好', '一般', '偏低', '较差']
const VALID_TEST_IDS = ['run_2km', 'cooper_12min', 'six_mwt']
const VALID_HR_REST_SOURCES = ['sleep', 'profile', 'none', 'manual']
const VALID_VO2_SOURCES = ['test', 'manual', 'profile']

function localDateKey(ts) {
  const t = Number(ts) || Date.now()
  const d = new Date(t + 8 * 3600 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}
function toNum(v, def = 0) { const n = Number(v); return Number.isFinite(n) ? n : def }
function normalizeProfile(p) {
  if (!p || typeof p !== 'object') return { sex: 0, age: 0, height: 0, weight: 0 }
  return {
    sex: Math.round(toNum(p.sex, 0)),
    age: Math.round(toNum(p.age, 0)),
    height: toNum(p.height, 0),
    weight: toNum(p.weight, 0),
    hrRest: p.hrRest != null ? toNum(p.hrRest, 0) : null,
    vo2max: p.vo2max != null ? toNum(p.vo2max, 0) : null
  }
}
function normalizeLiveData(l) {
  if (!l || typeof l !== 'object') return {}
  // ★ 新增 hrVt1 / hrVt2（hrMax 原有）
  const numKeys = ['elapsed', 'hrMax', 'hrRest', 'hrAvg', 'steps', 'calories', 'distance', 'hrRatio', 'hrr', 'hrVt1', 'hrVt2', 'hrMaxFromFormula', 'sportStartAt', 'sportEndAt']
  const out = {}
  for (const k of numKeys) { if (l[k] != null) out[k] = toNum(l[k], 0) }
  if (l.hrRestSource != null) {
    const s = String(l.hrRestSource)
    out.hrRestSource = VALID_HR_REST_SOURCES.includes(s) ? s : 'none'
  }
  if (l.isSportMode != null) out.isSportMode = l.isSportMode === true
  if (l.hrValid != null) out.hrValid = l.hrValid === true
  return out
}
function normalizeMeasurements(m) {
  if (!m || typeof m !== 'object') return {}
  const out = {}
  for (const k of Object.keys(m)) {
    if (k === 'isSportMode') continue
    const n = Number(m[k]); if (Number.isFinite(n)) out[k] = n
  }
  return out
}
function normalizeVo2Source(v) {
  const s = String(v || '').trim()
  return VALID_VO2_SOURCES.includes(s) ? s : ''
}

exports.main = async (event) => {
  const { userId, firmwareMac, profileId } = event || {}
  if (!userId || userId === 'anonymous') return { code: 1, msg: 'missing userId' }
  if (!firmwareMac || !profileId) return { code: 1, msg: 'missing firmwareMac or profileId' }

  const testId = String(event.testId || '')
  if (!VALID_TEST_IDS.includes(testId)) return { code: 1, msg: 'invalid testId' }

  const ts = toNum(event.ts, Date.now())
  let adviceLevel = String(event.adviceLevel || '').trim()
  if (!VALID_LEVELS.includes(adviceLevel)) adviceLevel = ''
  const vo2max = toNum(event.vo2max, 0)
  if (vo2max <= 0 || vo2max > 150) return { code: 1, msg: 'invalid vo2max' }

  const liveData = normalizeLiveData(event.liveData)
  const profileNorm = normalizeProfile(event.profile)
  const vo2Source = normalizeVo2Source(event.vo2Source)
  const fallbackValue = vo2Source === 'manual' || vo2Source === 'profile'
  if (fallbackValue) liveData.hrValid = false

  if (testId === 'run_2km' && !fallbackValue) {
    const HRmax = 208 - 0.7 * (Number(profileNorm.age) || 0)
    const HRrest = Number(liveData.hrRest) || Number(profileNorm.hrRest) || 0
    const HR_V = Number(liveData.hrAvg) || 0
    if (HRmax > HRrest && HRrest > 0 && HR_V > HRrest) {
      const hrRatio = HR_V / HRmax
      const hrr = (HR_V - HRrest) / (HRmax - HRrest)
      if (liveData.isSportMode !== true && !(hrRatio >= 0.7 || hrr >= 0.5)) {
        return { code: 2, msg: '心率未达到有效门槛（HR_V < 70% HRmax 且 HRR < 50%），本次推算不保存' }
      }
    } else {
      return { code: 2, msg: '安静心率缺失或运动平均心率不高于安静心率，无法校验有效性' }
    }
  }

  let labels
  try { labels = await getOwnerLabels(db, {userId, firmwareMac, profileId}) } catch (e) { return {code:403,msg:e.message} }
  const doc = {
    ...labels,
    userId: String(userId),
    firmwareMac: String(firmwareMac).toUpperCase(),
    profileId: String(profileId),
    profile: profileNorm,
    testId,
    testName: String(event.testName || ''),
    testFormula: String(event.testFormula || ''),
    measurements: normalizeMeasurements(event.measurements),
    liveData,
    vo2max: Number(vo2max.toFixed(2)),
    vo2Source,
    adviceLevel,
    ts,
    dateKey: localDateKey(ts),
    savedAt: Date.now(),
    createdAt: Date.now()
  }

  // Freeze the exact parameter set used by this explicitly saved result.
  // A future sleep estimate or an unsaved edit must not change old MET values.
  const age=Number(profileNorm.age),rest=Number(liveData.hrRest)||Number(doc.measurements.HRrest)||0
  if(age>0&&age<=120&&rest>=20&&rest<=200){
    const HRmax=208-0.7*age,HR_VT1=4.866+0.405*HRmax+0.542*rest,HR_VT2=-2.606+0.773*HRmax+0.254*rest
    if(rest<HR_VT1&&HR_VT1<HR_VT2&&HR_VT2<HRmax){
      doc.metParams={version:1,age,hrRest:rest,vo2max:doc.vo2max,HRmax,HR_VT1,HR_VT2}
      doc.liveData.hrMaxFromFormula=HRmax
      doc.liveData.hrVt1=HR_VT1
      doc.liveData.hrVt2=HR_VT2
    }
  }

  try {
    const id = crypto.createHash('sha256').update(JSON.stringify([doc.userId,doc.profileId,doc.firmwareMac,doc.testId,doc.ts])).digest('hex').slice(0,32)
    try { await coll.add({ ...doc, _id: id }) }
    catch (error) {
      const existing = await coll.doc(id).get(), saved = (existing.data || [])[0]
      if (!saved || saved.userId !== doc.userId || saved.profileId !== doc.profileId || saved.firmwareMac !== doc.firmwareMac || saved.testId !== doc.testId || saved.ts !== doc.ts) throw error
      return { code: 0, id, metParams: saved.metParams || null, alreadySaved: true }
    }
    return { code: 0, id, metParams: doc.metParams || null }
  } catch (e) {
    return { code: 1, msg: (e && (e.errMsg || e.message)) || String(e) }
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { write: true })