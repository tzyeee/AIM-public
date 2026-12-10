import { callCloudFunction } from './cloudCall.js'
// utils/metHelper.js

export const calcAgeFromBirthDate = (birthDate) => {
  if (!birthDate) return null
  const bd = new Date(birthDate)
  if (isNaN(bd.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - bd.getFullYear()
  const m = now.getMonth() - bd.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < bd.getDate())) age--
  return age > 0 && age <= 120 ? age : null
}

export const calcMetThresholds = (age, hrRest, vo2max, saved = {}) => {
  const a = Number(age), rest = Number(hrRest), vmax = Number(vo2max)
  if (!Number.isFinite(a) || a <= 0 || a > 120 || !Number.isFinite(rest) || rest < 20 || rest > 200 || !Number.isFinite(vmax) || vmax <= 0 || vmax > 150) return null
  const METmax = vmax / 3.5
  const HRmax = saved.HRmax != null ? Number(saved.HRmax) : 208 - 0.7 * a
  const HR_VT1 = saved.HR_VT1 != null ? Number(saved.HR_VT1) : 4.866 + (0.405 * HRmax) + (0.542 * rest)
  const HR_VT2 = saved.HR_VT2 != null ? Number(saved.HR_VT2) : -2.606 + (0.773 * HRmax) + (0.254 * rest)
  const MET_VT1 = 0.42 * METmax
  const MET_VT2 = 0.77 * METmax
  if (![HRmax,HR_VT1,HR_VT2].every(Number.isFinite) || !(rest < HR_VT1 && HR_VT1 < HR_VT2 && HR_VT2 < HRmax) || MET_VT1 <= 1.5) return null
  return { METmax, HRmax, hrRest: rest, HR_VT1, HR_VT2, MET_VT1, MET_VT2 }
}

export const calcMinuteMET = (hr, th) => {
  hr = Number(hr)
  if (!th || !Number.isFinite(hr) || hr < 20 || hr > 250) return null
  const { HRmax, hrRest, HR_VT1, HR_VT2, METmax, MET_VT1, MET_VT2 } = th
  if (hr <= HR_VT1) {
    if (HR_VT1 === hrRest) return 1.0
    return 1 + (MET_VT1 - 1) * (hr - hrRest) / (HR_VT1 - hrRest)
  } else if (hr > HR_VT1 && hr <= HR_VT2) {
    return MET_VT1 + (MET_VT2 - MET_VT1) * (hr - HR_VT1) / (HR_VT2 - HR_VT1)
  } else {
    return MET_VT2 + (METmax - MET_VT2) * (hr - HR_VT2) / (HRmax - HR_VT2)
  }
}

export const classifyIntensity = (met, steps, type, th) => {
  if (!th || met == null || steps == null || !Number.isFinite(met) || !Number.isFinite(steps) || met < 0 || steps < 0) return null
  if (met < 1.5 || steps < 30) return 'sb'
  const mT1 = type === 'standard' ? 3 : th.MET_VT1
  const mT2 = type === 'standard' ? 6 : th.MET_VT2
  if (met < mT1) return 'low'
  if (met < mT2) return 'moderate'
  return 'vigorous'
}

const PARAM_CACHE_TTL = 30 * 1000
let _paramCache = { data: null, at: 0, ctxKey: '' }

export const getEffectiveMetParams = async (ctx, force = false) => {
  const ctxKey = `${ctx.uid}|${ctx.mac}|${ctx.pid}`
  const now = Date.now()
  if (!force && _paramCache.data && _paramCache.ctxKey === ctxKey && now - _paramCache.at < PARAM_CACHE_TTL) {
    return _paramCache.data
  }
  
  const blocked = reason => ({ready:false,reason,age:null,hrRest:null,vo2max:null})
  if (!ctx.uid || ctx.uid==='anonymous' || !ctx.mac || !ctx.pid) return blocked('请先登录、建档并绑定手环。')
  // Only a server-persisted test record unlocks MET. Neither personalInfo nor
  // the unsaved VO2 page override is an effective downstream parameter source.
  const response = await callCloudFunction({name:'getVo2maxHistory',data:{userId:ctx.uid,firmwareMac:ctx.mac,profileId:ctx.pid,limit:1}})
  const r=response.result||{}
  if (r.code!==0) throw new Error(r.msg||'读取已保存的最大摄氧量失败')
  const recent=Array.isArray(r.data)?r.data[0]:null
  if (!recent) return blocked('请先在「最大摄氧量测试」计算并点击「保存结果」，再查看 MET 分析。')
  const snap=recent.metParams||{}
  const age=Number(snap.age??recent.profile?.age)
  const hrRest=Number(snap.hrRest??recent.liveData?.hrRest??recent.measurements?.HRrest)
  const vo2max=Number(recent.vo2max)
  const saved={
    HRmax:snap.HRmax??recent.liveData?.hrMaxFromFormula,
    HR_VT1:snap.HR_VT1??recent.liveData?.hrVt1,
    HR_VT2:snap.HR_VT2??recent.liveData?.hrVt2
  }
  const thresholds=calcMetThresholds(age,hrRest,vo2max,saved)
  if (!thresholds) return blocked('已保存结果的年龄、静息心率或心率阈值不完整，请在最大摄氧量页面确认参数后重新保存。')
  const result={ready:true,reason:'',age,hrRest,vo2max,...thresholds,recordId:recent._id,savedAt:recent.savedAt||recent.createdAt||recent.ts,vo2Source:recent.vo2Source||'test'}
  _paramCache = { data: result, at: now, ctxKey }
  return result
}

export const invalidateMetParamsCache = () => {
  _paramCache = { data: null, at: 0, ctxKey: '' }
}

export const metChartOptions = (th, type) => {
  const ticks=type==='standard'?[0,1.5,3,6]:[0,1.5,th.MET_VT1,th.MET_VT2]
  return {yAxis:{min:0,tickValues:ticks,title:'MET'},xAxis:{tickIndices:[0,360,720,1080,1439]},extra:{markLine:{data:ticks.slice(1).map((value,i)=>({value,color:['#777777','#bf8300','#d93025'][i]}))}}}
}

export const loadMergedSportRecords = async (startTs, endTs, ctx) => {
  let cloudList = []
  try {
    const res = await callCloudFunction({
      name: 'getSportRecords',
      data: { userId: ctx.uid, firmwareMac: ctx.mac, profileId: ctx.pid, startTs, endTs, limit: 500 }
    })
    if (res.result && res.result.code === 0) cloudList = res.result.data || []
  } catch (e) {
    console.warn('[metHelper] 云端运动记录拉取失败', e)
  }
  let localList = []
  try {
    const localKey = `sport_records_${ctx.uid}_${ctx.pid}_${ctx.mac}`
    const raw = uni.getStorageSync(localKey) || []
    localList = Array.isArray(raw) ? raw : []
  } catch (e) {}
  const localInRange = localList.filter(r => {
    const s = Number(r.startAt) || 0
    const end=Number(r.endAt)||s+(Number(r.duration)||0)*1000
    return s <= endTs && end >= startTs
  })
  const seen = new Set()
  cloudList.forEach(r => {
    if (r.sessionId) seen.add(r.sessionId)
    if (r.localSessionId) seen.add(r.localSessionId)
  })
  const merged = cloudList.map(r => ({
    sessionId: r.sessionId || '', startAt: Number(r.startAt) || 0,
    endAt: Number(r.endAt) || 0, isSportMode: r.isSportMode === true,
    source: r.source || 'cloud'
  }))
  for (const r of localInRange) {
    const sid = r.sessionId || ''
    if (sid && seen.has(sid)) continue
    merged.push({
      sessionId: sid, startAt: Number(r.startAt) || 0,
      endAt: Number(r.endAt) || Number(r.startAt) + (Number(r.duration) || 0) * 1000,
      isSportMode: r.isSportMode === true, source: 'local-only'
    })
  }
  // Tests use the same sport session pipeline. Explicit saved test windows also
  // cover a pending sport-record upload; union membership prevents double count.
  try {
    const res=await callCloudFunction({name:'getVo2maxHistory',data:{userId:ctx.uid,firmwareMac:ctx.mac,profileId:ctx.pid,startTs:startTs-86400000,endTs:endTs+86400000,limit:200}})
    if(res.result?.code===0)for(const r of res.result.data||[]){
      const d=r.liveData||{},b=Number(d.sportEndAt),a=Number(d.sportStartAt)
      if(d.isSportMode===true&&a>0&&b>a&&a<=endTs&&b>=startTs)merged.push({sessionId:r._id,startAt:a,endAt:b,isSportMode:true,source:'vo2-test'})
    }
  } catch(e){console.warn('[metHelper] 测试运动时段读取失败',e)}
  return merged
}

export const emptyMetStats = () => ({
  sb:0,low:0,moderate:0,vigorous:0,unclassified:0,
  steps:{sb:0,low:0,moderate:0,vigorous:0},
  totalMetMin:0,modMetMin:0,vigMetMin:0,sportMetMin:0,
  sport:{moderate:0,vigorous:0},nonSport:{moderate:0,vigorous:0}
})

function indexOfMinute(item) {
  if (Number.isFinite(Number(item.ts)) && Number(item.ts)>0) {
    const d=new Date(Number(item.ts)+8*3600000)
    return d.getUTCHours()*60+d.getUTCMinutes()
  }
  if (Number.isInteger(item.hour)&&Number.isInteger(item.minute)) return item.hour*60+item.minute
  const hh=Number(String(item.time||'').slice(11,13)),mm=Number(String(item.time||'').slice(14,16))
  return String(item.time||'').length>=16&&Number.isInteger(hh)&&Number.isInteger(mm)?hh*60+mm:-1
}

export const processDailyData = (hrData, stepData, th, sports = []) => {
  const standard=emptyMetStats(),custom=emptyMetStats()
  const chartStandardData=new Array(1440).fill(null),chartCustomData=new Array(1440).fill(null)
  const stepMap=new Map(),hrs=new Map()
  for (const s of stepData||[]) {
    const idx=indexOfMinute(s),n=Number(s.steps)
    if(idx>=0&&idx<1440&&s.steps!=null&&Number.isFinite(n)&&n>=0)stepMap.set(idx,n)
  }
  for (const h of hrData||[]) {
    const idx=indexOfMinute(h),hr=Number(h.hr)
    if(idx>=0&&idx<1440&&Number.isFinite(hr)&&hr>=20&&hr<=250)hrs.set(idx,{...h,hr})
  }
  let validHrMinutes=0,classifiedMinutes=0,missingStepMinutes=0
  if(th)for(const [idx,item] of hrs){
    const hr=item.hr,met=calcMinuteMET(hr,th)
    if(!Number.isFinite(met)||met<0)continue
    const steps=stepMap.has(idx)?stepMap.get(idx):null
    const ts=Number(item.ts)||new Date(String(item.time).replace(' ','T')+'+08:00').getTime()
    // A short workout can start and finish within one minute. Attribute that
    // observed minute by interval overlap; union membership counts it once.
    const inSport=sports.some(s=>s.isSportMode===true&&s.startAt<ts+60000&&s.endAt>ts)
    validHrMinutes++
    if(steps==null)missingStepMinutes++;else classifiedMinutes++
    for(const [type,stats,chart] of [['standard',standard,chartStandardData],['custom',custom,chartCustomData]]){
      const level=classifyIntensity(met,steps,type,th)
      chart[idx]={met,level,hr,steps,inSport}
      stats.totalMetMin+=met
      if(inSport)stats.sportMetMin+=met
      if(!level){stats.unclassified++;continue}
      stats[level]++;stats.steps[level]+=steps
      if(level==='moderate'||level==='vigorous'){
        stats[inSport?'sport':'nonSport'][level]++
        stats[level==='moderate'?'modMetMin':'vigMetMin']+=met
      }
    }
  }
  const dayStats={standard,custom,totalMetMin:standard.totalMetMin,
    stdModMetMin:standard.modMetMin,stdVigMetMin:standard.vigMetMin,sportMetMin:standard.sportMetMin,
    sportModMetMin:0,sportVigMetMin:0,nonSportModMetMin:0,nonSportVigMetMin:0}
  for(const point of chartStandardData){
    if(!point||!['moderate','vigorous'].includes(point.level))continue
    const key=(point.inSport?'sport':'nonSport')+(point.level==='moderate'?'ModMetMin':'VigMetMin')
    dayStats[key]+=point.met
  }
  return {dayStats,chartStandardData,chartCustomData,coverage:{validHrMinutes,classifiedMinutes,missingStepMinutes}}
}

export function addMetStats(total, day) {
  for(const key of ['sb','low','moderate','vigorous','unclassified','totalMetMin','modMetMin','vigMetMin','sportMetMin'])total[key]+=Number(day[key])||0
  for(const level of ['sb','low','moderate','vigorous'])total.steps[level]+=Number(day.steps[level])||0
  for(const source of ['sport','nonSport'])for(const level of ['moderate','vigorous'])total[source][level]+=Number(day[source][level])||0
  return total
}