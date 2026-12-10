import { fetchHrDetailHistory, fetchStepMinute } from './cloudQuery.js'
import { processDailyData, loadMergedSportRecords, emptyMetStats, addMetStats } from './metHelper.js'

export const MET_DAY = 86400000
export const metDateKey = (ts=Date.now()) => new Date(ts+8*3600000).toISOString().slice(0,10)
export const dayStart = key => new Date(key+'T00:00:00+08:00').getTime()
export function mondayKey(key=metDateKey()) {
  const start=dayStart(key),day=new Date(start+8*3600000).getUTCDay()||7
  return metDateKey(start-(day-1)*MET_DAY)
}
export function metContext() {
  const u=uni.getStorageSync('userInfo')||{}
  return {uid:u._id||u.userId||'anonymous',pid:u.activeProfileId||'',mac:String(u.boundDeviceMac||uni.getStorageSync('firmwareMac')||'').toUpperCase()}
}
export const metContextKey = c => `${c.uid}|${c.pid}|${c.mac}`
const inRange = (rows,a,b) => (rows||[]).filter(r=>Number(r.ts)>=a&&Number(r.ts)<=b)

export async function loadMetDay(ctx,key,params) {
  if(!params?.ready)throw new Error('MET_PARAMS_NOT_SAVED')
  const start=dayStart(key),end=Math.min(start+MET_DAY-1,Date.now())
  if(!Number.isFinite(start)||end<start)throw new Error('INVALID_MET_DAY')
  const [hr,steps,sports]=await Promise.all([
    fetchHrDetailHistory(start,end,1000,ctx.uid,ctx.mac,ctx.pid),
    fetchStepMinute(start,end,5000),loadMergedSportRecords(start,end,ctx)
  ])
  return processDailyData(inRange(hr,start,end),inRange(steps,start,end),params,sports)
}

export async function loadMetWeek(ctx,key,params) {
  if(!params?.ready)throw new Error('MET_PARAMS_NOT_SAVED')
  const start=dayStart(mondayKey(key)),end=Math.min(start+7*MET_DAY-1,Date.now())
  const days=Array.from({length:7},(_,i)=>({dateKey:metDateKey(start+i*MET_DAY),start:start+i*MET_DAY,end:Math.min(start+(i+1)*MET_DAY-1,end)}))
  const [hr,sports,...steps]=await Promise.all([
    fetchHrDetailHistory(start,end,1000,ctx.uid,ctx.mac,ctx.pid),
    loadMergedSportRecords(start,end,ctx),
    ...days.map(d=>d.start>end?Promise.resolve([]):fetchStepMinute(d.start,d.end,5000))
  ])
  const total={standard:emptyMetStats(),custom:emptyMetStats()}
  let observedDays=0,validHrMinutes=0,classifiedMinutes=0,missingStepMinutes=0
  const rows=days.map((d,i)=>{
    const result=processDailyData(inRange(hr,d.start,d.end),inRange(steps[i],d.start,d.end),params,sports)
    if(result.coverage.validHrMinutes)observedDays++
    validHrMinutes+=result.coverage.validHrMinutes
    classifiedMinutes+=result.coverage.classifiedMinutes
    missingStepMinutes+=result.coverage.missingStepMinutes
    for(const mode of ['standard','custom'])addMetStats(total[mode],result.dayStats[mode])
    return {...d,...result.dayStats,coverage:result.coverage}
  })
  return {rows,total,observedDays,validHrMinutes,classifiedMinutes,missingStepMinutes}
}