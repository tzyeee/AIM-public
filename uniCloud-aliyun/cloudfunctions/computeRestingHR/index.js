'use strict'

const db = uniCloud.database(), _ = db.command
const MIN = 60000, DAY = 86400000
const ALGORITHM = 'wake-month-v10'
const MAX_WINDOW_MIN = 5
const dateKey = ts => new Date(ts + 8 * 3600000).toISOString().slice(0,10)
const monthKey = ts => dateKey(ts).slice(0,7)
const asleep = q => [1,2,3].includes(Number(q))
const knownAwake = q => q != null && Number.isInteger(Number(q)) && Number(q)>=0 && Number(q)<255 && !asleep(q)

async function readAll(name, query, field = 'ts') {
  const rows = []
  for (let offset = 0; offset < 5000; offset += 500) {
    const r = await db.collection(name).where(query).orderBy(field,'asc').skip(offset).limit(500).get()
    rows.push(...(r.data || []))
    if ((r.data || []).length < 500) return rows
  }
  throw Error('resting HR evidence exceeds query limit')
}

function sleepWindow(seg) {
  const start = Number(seg.startTs), end = Number(seg.endTs)
  const q = Array.isArray(seg.arraySleepQuality) ? seg.arraySleepQuality : []
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || !q.length ||
      Math.abs(q.length * MIN - (end - start)) > MIN) return {reason:'sleep stage timeline is incomplete'}
  let last = -1
  for (let i = q.length - 1; i >= 0; i--) if (asleep(q[i])) { last = i; break }
  if (last < 0) return {reason:'no recorded sleeping stage'}
  const wakeTs = start + (last + 1) * MIN
  let n = 0
  while (n < MAX_WINDOW_MIN && last + 1 + n < q.length && knownAwake(q[last + 1 + n])) n++
  // Sleep histories often stop at the last sleeping minute. That boundary is
  // still a useful wake anchor; it is not evidence of being in bed for15min.
  if(last+1<q.length&&!knownAwake(q[last+1]))return {reason:'unknown stage at the wake boundary'}
  return {wakeTs,endTs:wakeTs+(n||MAX_WINDOW_MIN)*MIN,awakeMinutes:n,
    wakeAnchor:n?'recorded-awake':'end-of-recorded-sleep',reason:''}
}

function sportWindow(row) {
  const live = row.liveData || {}
  const start = Number(live.sportStartAt ?? row.startAt ?? row.startTs)
  const duration = Number(live.elapsed ?? row.durationSec ?? row.duration) || 0
  const end = Number(live.sportEndAt ?? row.endAt ?? row.endTs) || start + duration * 1000
  return Number.isFinite(start) && end > start ? {start,end} : null
}

async function computeOne(identity, seg) {
  const window = sleepWindow(seg)
  if (window.reason) return {}
  const {wakeTs} = window, limitEnd = window.endTs
  const [hrs, steps, detail, ordinary, tests, rawHr] = await Promise.all([
    readAll('hr_minute',{...identity,ts:_.gte(wakeTs).and(_.lt(limitEnd))}),
    readAll('step_minute',{...identity,ts:_.gte(wakeTs).and(_.lt(limitEnd))}),
    readAll('sleep_raw',{...identity,source:'detail',startTs:_.gte(wakeTs-120*MIN).and(_.lt(limitEnd))},'startTs'),
    readAll('sport_records',{...identity,startAt:_.gte(wakeTs-DAY).and(_.lt(limitEnd))},'startAt'),
    readAll('vo2max_tests',{...identity,ts:_.gte(wakeTs-DAY).and(_.lt(limitEnd+DAY))}),
    readAll('hr_raw_0x54',{...identity,ts:_.gte(wakeTs-75000).and(_.lt(limitEnd))})
  ])
  const stepMap = new Map(), stepFirstMap = new Map(), activityMap = new Map()
  for (const r of steps) {
    const ts = Math.floor(Number(r.ts)/MIN)*MIN, value = Number(r.steps)
    if (Number.isFinite(value) && value >= 0) stepMap.set(ts,Math.max(stepMap.get(ts)||0,value))
    if(value>0){
      const first=Number(r.firstStepTs),at=Number.isSafeInteger(first)&&first>=ts&&first<ts+MIN?first:ts
      stepFirstMap.set(ts,Math.min(stepFirstMap.get(ts)??Infinity,at))
    }
  }
  for (const r of detail) {
    const activity = r.activityData || [], levels = r.sleepLevels || []
    for (let i=0;i<Math.min(activity.length,levels.length);i++) {
      if (!Number.isInteger(activity[i]) || activity[i]<0 || activity[i]>15) continue
      const ts = Math.floor(Number(r.startTs)/MIN)*MIN+i*MIN
      activityMap.set(ts,Math.max(activityMap.get(ts)||0,activity[i]))
    }
  }
  const sport = [...ordinary,...tests].map(sportWindow).filter(Boolean)
  let endTs = wakeTs
  let inferredStillness = false
  for (let ts=wakeTs;ts<limitEnd;ts+=MIN) {
    const step = stepMap.get(ts), activity = activityMap.get(ts)
    const inSport = sport.some(s=>s.start<ts+MIN && s.end>ts)
    let reason = ''
    if (inSport || step > 0 || activity > 0) {
      reason = 'movement or exercise begins'
      const starts=sport.filter(s=>s.start<ts+MIN&&s.end>ts).map(s=>Math.max(ts,s.start))
      if(step>0)starts.push(stepFirstMap.get(ts)??ts)
      if(activity>0)starts.push(ts)
      const stopAt=Math.min(...starts)
      endTs=Math.max(endTs,Math.min(limitEnd,stopAt))
    }
    else if (step !== 0 && activity !== 0) {
      // Missing motion data do not establish stillness. Restrict this estimate
      // to actual observations in the FIRST wake minute, never later walking HR.
      if(ts===wakeTs)inferredStillness=true
      else reason = 'motion unknown beyond the first wake minute'
    }
    if (reason) break
    endTs=ts+MIN
    if(inferredStillness)break
  }
  if (endTs<=wakeTs) {
    return {}
  }
  const points = new Map()
  const put=(at,hr,weight=1,source='minute')=>{
    if(Number.isSafeInteger(at)&&Number.isFinite(hr)&&hr>=30&&hr<=250&&at>=wakeTs&&at<endTs)points.set(at,{hr,weight,source})
  }
  // Raw54 is available even while long-running minute aggregation is pending.
  for(const row of rawHr){
    const base=Number(row.ts),values=row.arrayDynamicHR
    if(!Number.isSafeInteger(base)||!Array.isArray(values)||values.length>15||(row.intervalSec!=null&&Number(row.intervalSec)!==5))continue
    for(let i=0;i<values.length;i++){
      const hr=Number(values[i]);if(Number.isInteger(hr))put(base+i*5000,hr,1,'0x54')
    }
  }
  for (const row of hrs) {
    const base = Number(row.ts)
    if (Array.isArray(row.samples) && Array.isArray(row.offsets) && row.samples.length===row.offsets.length) {
      for (let i=0;i<row.samples.length;i++) {
        const hr=Number(row.samples[i]),second=Number(row.offsets[i]),at=base+second*1000
        if (row.offsets[i]!=null&&Number.isInteger(second)&&second>=0&&second<60&&Number.isInteger(hr)) put(at,hr,1,'minute-sample')
      }
    } else if (base>=wakeTs && base+MIN<=endTs && Number(row.sampleCount)>0 && Number(row.hrAvg)>=30 && Number(row.hrAvg)<=250) {
      if(![...points.keys()].some(at=>at>=base&&at<base+MIN))put(base,Number(row.hrAvg),Number(row.sampleCount),'minute-average')
    }
  }
  const sorted=[...points].sort((a,b)=>a[0]-b[0]),validMinutes=new Set(sorted.map(([ts])=>Math.floor(ts/MIN)))
  if (!sorted.length || sorted[0][0]>=wakeTs+MIN) {
    return {}
  }
  // Mean of qualified observations, never the lowest later HR.
  const observations=sorted.reduce((sum,p)=>sum+p[1].weight,0)
  const hr=Math.round(sorted.reduce((sum,p)=>sum+p[1].hr*p[1].weight,0)/observations)
  return {result:{dateKey:dateKey(wakeTs),wakeTs,windowStartTs:wakeTs,windowEndTs:endTs,
    hr,sampleCount:observations,hrMinutes:validMinutes.size,usedMin:(endTs-wakeTs)/MIN,
    firstHrTs:sorted[0][0],lastHrTs:sorted[sorted.length-1][0],shortWindow:validMinutes.size<3,
    evidence:inferredStillness?'wake-first-minute-estimate':'recorded-awake-and-still',
    wakeAnchor:window.wakeAnchor,bedPositionConfirmed:false,algorithm:ALGORITHM}}
}

exports.main = async (event={}) => {
  const {userId,profileId}=event,firmwareMac=String(event.firmwareMac||'').toUpperCase()
  if (!userId || userId==='anonymous' || !profileId || !/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(firmwareMac)) return {code:401,msg:'missing identity',data:null}
  const identity={userId,firmwareMac,profileId},now=Date.now()
  const month=monthKey(now),monthStartTs=Date.parse(month+'-01T00:00:00+08:00')
  try {
    // One valid morning anywhere in this calendar month is sufficient. Three
    // qualified morning means are preferred; never average later exercise HR.
    const rows=await readAll('sleep_sessions',{...identity,endTs:_.gte(monthStartTs).and(_.lte(now))},'endTs')
    const byDay=new Map()
    for(const row of rows){
      const q=row.arraySleepQuality||[],sleepMin=q.filter(asleep).length
      if(Number(row.isNap)===1 || sleepMin<90)continue
      const key=dateKey(Number(row.endTs)),old=byDay.get(key)
      if(!old || sleepMin>(old.arraySleepQuality||[]).filter(asleep).length)byDay.set(key,row)
    }
    const dailyResults=[]
    for(const key of [...byDay.keys()].sort().reverse()){
      const r=await computeOne(identity,byDay.get(key))
      if(r.result)dailyResults.push(r.result)
      if(dailyResults.length===3)break
    }
    if(!dailyResults.length)return {code:0,msg:'本月未找到可用的醒后静止区间，请手动输入确认的静息心率。',data:null}
    return {code:0,msg:'ok',data:{hr:Math.round(dailyResults.reduce((n,r)=>n+r.hr,0)/dailyResults.length),
      daysAvailable:dailyResults.length,daysRequested:3,minimumDays:1,isFullSample:dailyResults.length===3,
      period:'month',monthKey:month,selection:'latest-three-valid-mornings',dailyResults,algorithm:ALGORITHM,
      evidence:dailyResults.some(r=>r.evidence==='wake-first-minute-estimate')?'wake-first-minute-estimate':'recorded-awake-and-still',bedPositionConfirmed:false,computedAt:now}}
  }catch(e){return {code:500,msg:e.message||'resting HR query failed',data:null}}
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})