'use strict'
const { getOwnerLabels } = require('aim-owner-labels')
const crypto = require('crypto')
const db = uniCloud.database(), _ = db.command
const MIN = 60000, GAP = 30 * MIN
const dateKey = ts => new Date(ts + 8 * 3600000).toISOString().slice(0, 10)
const normalizeMac = v => /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(String(v || '').toUpperCase()) ? v.toUpperCase() : ''
const stage = q => q === 1 ? 'deep' : q === 2 ? 'light' : q === 3 ? 'rem' : q === 255 ? 'unknown' : 'awake'
const rank = m => m&&m.quality!=null&&Number(m.quality)!==255?(m.stageSource==='history'?2:1):0
const prefer = (a,b) => !a||rank(b)>rank(a)||(rank(b)===rank(a)&&Number(b.updatedAt||0)>Number(a.updatedAt||0))?b:a
function decodeRawSleep(hex,source) {
  if(!hex)return null
  if(typeof hex!=='string'||!/^\s*[\da-f]{2}(?:\s+[\da-f]{2})*\s*$/i.test(hex))throw Error('invalid raw sleep hex')
  const a=hex.trim().split(/\s+/).map(v=>parseInt(v,16)),cmd=source==='history'?0x53:0x6B
  if(a[0]!==cmd||!(a.length===130||cmd===0x6B&&a.length===131)||a[9]>120)throw Error('invalid raw sleep frame')
  if(a.length===131&&a.slice(0,130).reduce((n,v)=>n+v,0)%256!==a[130])throw Error('invalid raw sleep checksum')
  const bcd=v=>{if((v&15)>9||(v>>4)>9)throw Error('invalid raw sleep date');return(v>>4)*10+(v&15)}
  const [y,mo,day,h,m,s]=a.slice(3,9).map(bcd),utc=Date.UTC(2000+y,mo-1,day,h,m,s),d=new Date(utc)
  if(mo<1||mo>12||day<1||day>31||h>23||m>59||s>59||d.getUTCMonth()!==mo-1||d.getUTCDate()!==day)throw Error('invalid raw sleep date')
  const unpack=values=>values.flatMap(v=>[v>>4,v&15]).slice(0,a[9])
  return {startTs:utc-8*3600000,q:cmd===0x53?a.slice(10,10+a[9]):unpack(a.slice(10,70)),
    activity:cmd===0x6B?unpack(a.slice(70,130)):[],wireBytes:a.length,checksumMode:a.length===131?'sum8-verified':'none'}
}

function normalize(r) {
  const source = r && r.source === 'detail' ? 'detail' : 'history'
  // Reparse retained wire bytes on repair, rather than trusting arrays produced
  // by an older decoder. Never turn padding or checksum bytes into minutes.
  const rawFrameHex=typeof r?.rawFrameHex==='string'?r.rawFrameHex:''
  const wire=decodeRawSleep(rawFrameHex,source)
  const ts = wire?wire.startTs:Number(r && r.startTs)
  if (!Number.isSafeInteger(ts) || ts < Date.UTC(2020, 0, 1) || ts > Date.now() + 86400000) throw Error('invalid sleep timestamp')
  const q = wire?wire.q:source === 'history' ? r.qualities : r.sleepLevels
  if (!Array.isArray(q) || !q.length || q.length > 120 || q.some(x => !Number.isInteger(x) || x < 0 || x > 255)) throw Error('invalid sleep block')
  const activity = wire?wire.activity:Array.isArray(r.activityData) ? r.activityData : []
  if (activity.length && (activity.length !== q.length || activity.some(x => !Number.isInteger(x) || x < 0 || x > 15))) throw Error('invalid activity block')
  return { source, rawStartTs: ts, startTs: Math.floor(ts / MIN) * MIN, q, activity, rawFrameHex:rawFrameHex.slice(0,400), dataId:r.dataId,
    wireBytes:wire?.wireBytes||0,checksumMode:wire?.checksumMode||'legacy-arrays-no-wire' }
}
async function readMinutes(identity, start, end) {
  const all = []; let after = start - 1
  for (;;) {
    const res = await db.collection('sleep_minute').where({ ...identity, ts: _.gt(after).and(_.lte(end)) }).orderBy('ts', 'asc').limit(500).get()
    const batch = res.data || []
    all.push(...batch)
    if (batch.length < 500) break
    const next = batch[batch.length - 1].ts
    if (next <= after) throw Error('sleep cursor did not advance')
    after = next
  }
  return all
}
const stableId = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32)

// Bulk optimistic updates preserve 53 priority even if two phones upload the
// same sleep minute concurrently. No network-spanning lock or BLE wait exists.
async function mergeSleepBlock(identity, r, blockId, labels, now) {
  let inserted=0,updated=0
  for(let attempt=0;attempt<8;attempt++){
    const old=await readMinutes(identity,r.startTs,r.startTs+(r.q.length-1)*MIN),existing=new Map()
    for(const m of old)existing.set(m.ts,prefer(existing.get(m.ts),m))
    const adds=[],groups=new Map()
    for(let i=0;i<r.q.length;i++){
      const ts=r.startTs+i*MIN,prev=existing.get(ts)
      const useHistory=prev&&prev.stageSource==='history'&&Number(prev.quality)!==255&&r.source!=='history'
      const quality=useHistory?prev.quality:([1,2,3].includes(r.q[i])?r.q[i]:4)
      const patch={...labels,quality,stage:stage(quality),stageSource:useHistory?'history':r.source,
        activity:r.source==='detail'?(r.activity[i]??prev?.activity??0):(prev?.activity??0)}
      if(prev){
        if(!Object.keys(patch).some(key=>prev[key]!==patch[key]))continue
        const revision=prev.mergeRevision
        if(revision!=null&&(!Number.isSafeInteger(revision)||revision<0))throw Error('invalid sleep minute revision')
        const key=JSON.stringify([patch,revision===undefined?'missing':revision])
        if(!groups.has(key))groups.set(key,{patch,revision,ids:[]})
        groups.get(key).ids.push(prev._id)
      }else{
        const time=new Date(ts+8*3600000)
        adds.push({...identity,...patch,_id:stableId(['sleep_minute',identity,ts]),sessionId:blockId,ts,
          tsDateKey:dateKey(ts),sessionDateKey:dateKey(ts),hour:time.getUTCHours(),minute:time.getUTCMinutes(),
          isInterpolated:false,mergeRevision:1,createdAt:now,updatedAt:now})
      }
    }
    let conflict=false
    for(const {patch,revision,ids} of groups.values())for(let i=0;i<ids.length;i+=100){
      const chunk=ids.slice(i,i+100),expected=revision===undefined?_.exists(false):revision
      const result=await db.collection('sleep_minute').where({...identity,_id:_.in(chunk),mergeRevision:expected})
        .update({...patch,mergeRevision:(revision||0)+1,updatedAt:now})
      updated+=Number(result.updated)||0
      if(result.updated!==chunk.length)conflict=true
    }
    for(let i=0;i<adds.length;i+=100){
      const chunk=adds.slice(i,i+100)
      try{await db.collection('sleep_minute').add(chunk);inserted+=chunk.length}
      catch(e){
        const found=await db.collection('sleep_minute').where({...identity,_id:_.in(chunk.map(doc=>doc._id))}).limit(100).get()
        if(!(found.data||[]).length)throw e
        conflict=true
      }
    }
    if(!conflict)return {inserted,updated}
  }
  throw Error('CONCURRENT_WRITE_RETRY: sleep minute merge is busy; retry the same block')
}
async function rebuild(identity, lo, hi, now, labels) {
  const all = await readMinutes(identity, lo - 18 * 3600000, hi + 18 * 3600000)
  const map = new Map()
  for (const original of all) {
    const m={...original,ts:Math.floor(Number(original.ts)/MIN)*MIN}
    const prev = map.get(m.ts)
    map.set(m.ts,prefer(prev,m))
  }
  const sorted = [...map.values()].sort((a,b) => a.ts-b.ts), groups = []
  for (const m of sorted) {
    const last = groups[groups.length-1]
    if (!last || m.ts - last[last.length-1].ts - MIN > GAP) groups.push([m])
    else last.push(m)
  }
  let count = 0
  for (const group of groups) {
    const startTs = group[0].ts, endTs = group[group.length-1].ts + MIN
    if (endTs <= lo || startTs > hi) continue
    const sessionId = `sleep_v3_${identity.userId}_${identity.profileId}_${identity.firmwareMac}_${startTs}`
    const totalMin = Math.round((endTs-startTs)/MIN), qualities = new Array(totalMin).fill(255), stageSources=new Array(totalMin).fill('unknown')
    for (const m of group) {
      const i=Math.round((m.ts-startTs)/MIN)
      qualities[i]=Number.isInteger(m.quality)?m.quality:255
      if(qualities[i]!==255)stageSources[i]=m.stageSource==='history'?'history':'detail'
    }
    const n = q => qualities.filter(x=>x===q).length
    const deepMin=n(1),lightMin=n(2),remMin=n(3),unknownMin=n(255),sleepMin=deepMin+lightMin+remMin
    const firstSleep = qualities.findIndex(q=>q>=1&&q<=3)
    const doc = { ...identity, ...labels, sessionId, startTs, endTs, dateKey:dateKey(endTs-1),
      totalMin,sleepMin,deepMin,lightMin,remMin,unknownMin,awakeMin:totalMin-sleepMin-unknownMin,
      efficiency:totalMin?Math.round(sleepMin/totalMin*100):0,fallAsleepMin:firstSleep<0?0:firstSleep,
      isNap:sleepMin>0&&sleepMin<60?1:0,napCount:0,sources:[...new Set(group.map(m=>m.stageSource))],
      arraySleepQuality:qualities,arrayStageSource:stageSources,decoderVersion:'sleep-priority-v9',updatedAt:now,
      evidenceVersion:group.reduce((n,m)=>n+(Number(m.mergeRevision)||0),0) }
    const existing = await db.collection('sleep_sessions').where({...identity,sessionId}).limit(2).get()
    if (existing.data.length) {
      if(Number(existing.data[0].evidenceVersion)>doc.evidenceVersion)continue
      await db.collection('sleep_sessions').where({_id:existing.data[0]._id,evidenceVersion:existing.data[0].evidenceVersion===undefined?_.exists(false):existing.data[0].evidenceVersion}).update(doc)
    } else {
      const id=stableId(['sleep_sessions',identity,sessionId])
      try{await db.collection('sleep_sessions').add({...doc,_id:id,createdAt:now})}
      catch(e){
        const current=await db.collection('sleep_sessions').doc(id).get()
        if(!(current.data||[]).length)throw e
        if(Number(current.data[0].evidenceVersion)<=doc.evidenceVersion)await db.collection('sleep_sessions').where({_id:id,evidenceVersion:current.data[0].evidenceVersion}).update(doc)
      }
    }
    // Replace only legacy/shorter overlapping summaries in this identity and range.
    // Never overwrite one two-hour raw block with a different block.
    await db.collection('sleep_sessions').where({...identity,startTs:_.gte(startTs).and(_.lt(endTs)),endTs:_.gt(startTs).and(_.lte(endTs)),sessionId:_.neq(sessionId)}).remove()
    for(let i=0;i<group.length;i+=100) {
      await db.collection('sleep_minute').where({...identity,_id:_.in(group.slice(i,i+100).map(m=>m._id))}).update({sessionId,sessionDateKey:doc.dateKey,updatedAt:now})
    }
    count++
  }
  return count
}
exports.main = async (event={}) => {
  const {userId,profileId} = event, firmwareMac = normalizeMac(event.firmwareMac)
  if (!userId || userId==='anonymous' || !profileId || !firmwareMac) return {code:400,msg:'missing sleep identity'}
  const identity={userId,firmwareMac,profileId}, now=Date.now(),rebuilding=event.action==='rebuildFromRaw'
  let records=event.records, invalidRaw=0, rangeStart=0,rangeEnd=0
  if(rebuilding){
    rangeStart=Number(event.startTs);rangeEnd=Number(event.endTs)
    if(!Number.isSafeInteger(rangeStart)||!Number.isSafeInteger(rangeEnd)||rangeStart<Date.UTC(2020,0,1)||rangeEnd<rangeStart||rangeEnd-rangeStart>2*86400000||rangeEnd>now+86400000)return {code:400,msg:'invalid sleep repair range'}
    records=[]
    try{
      for(let skip=0;skip<2000;skip+=500){
        const res=await db.collection('sleep_raw').where({...identity,startTs:_.gte(rangeStart-120*MIN).and(_.lte(rangeEnd))}).orderBy('startTs','asc').skip(skip).limit(500).get()
        for(const r of res.data||[]){
          const source=r.source==='history'||r.protocolCmd==='0x53'?'history':r.source==='detail'||r.protocolCmd==='0x6B'?'detail':''
          if(!source){invalidRaw++;continue}
          const item={...r,source,startTs:r.rawStartTs||r.startTs,qualities:r.arraySleepQuality?.length?r.arraySleepQuality:r.qualities,sleepLevels:r.sleepLevels,activityData:r.activityData}
          try{normalize(item);records.push(item)}catch(e){invalidRaw++}
        }
        if((res.data||[]).length<500)break
        if(skip===1500)throw Error('sleep raw repair exceeds query limit')
      }
    }catch(e){return {code:500,msg:e.message}}
  }
  if (!Array.isArray(records) || (!rebuilding&&records.length>50)) return {code:400,msg:'invalid sleep records'}
  let parsed
  try {parsed=records.map(normalize)} catch(e){return {code:400,msg:e.message}}
  if (!parsed.length&&!rebuilding) return {code:0,sessions:0}
  let labels
  try { labels = await getOwnerLabels(db, identity) } catch (e) { return {code:403,msg:e.message} }
  let rawInserted=0,rawUpdated=0,minuteInserted=0,minuteUpdated=0
  try {
    for (const r of parsed) {
      const blockId=`sleep_block_${userId}_${profileId}_${firmwareMac}_${r.startTs}`
      const rawKey={...identity,startTs:r.startTs,source:r.source}
      const raw={...rawKey,...labels,sessionId:blockId,rawStartTs:r.rawStartTs,len:r.q.length,
        arraySleepQuality:r.source==='history'?r.q:[],sleepLevels:r.source==='detail'?r.q:[],activityData:r.activity,
        decoderVersion:'sleep-wire-v11',receivedAt:now,updatedAt:now,
        protocolCmd:r.source==='history'?'0x53':'0x6B',rawFrameHex:r.rawFrameHex,dataId:r.dataId??null}
      const found=rebuilding?{data:[]}:await db.collection('sleep_raw').where(rawKey).limit(2).get()
      if(found.data.length) {
        const old=found.data[0],field=r.source==='history'?'arraySleepQuality':'sleepLevels'
        if(!r.wireBytes && Array.isArray(old[field]) && old[field].length>r.q.length) {
          r.q=r.q.concat(old[field].slice(r.q.length,120));raw[field]=r.q;raw.len=r.q.length
          if(r.source==='detail'){r.activity=r.activity.concat((old.activityData||[]).slice(r.activity.length,r.q.length));raw.activityData=r.activity}
        }
      }
      if(!rebuilding){
        if(found.data.length){await db.collection('sleep_raw').doc(found.data[0]._id).update(raw);rawUpdated++}
        else {
          const id=stableId(['sleep_raw',identity,r.startTs,r.source])
          try{await db.collection('sleep_raw').add({...raw,_id:id,createdAt:now});rawInserted++}
          catch(e){const check=await db.collection('sleep_raw').doc(id).get();if(!(check.data||[]).length)throw e;await db.collection('sleep_raw').doc(id).update(raw);rawUpdated++}
        }
      }
      const merged=await mergeSleepBlock(identity,r,blockId,labels,now)
      minuteInserted+=merged.inserted;minuteUpdated+=merged.updated
    }
    const lo=rebuilding?rangeStart:Math.min(...parsed.map(r=>r.startTs)),hi=rebuilding?rangeEnd:Math.max(...parsed.map(r=>r.startTs+r.q.length*MIN))
    const sessions=await rebuild(identity,lo,hi,now,labels)
    return {code:0,rawInserted,rawUpdated,minuteInserted,minuteUpdated,sessions,rawCount:parsed.length,invalidRaw,
      repairedFromRaw:rebuilding,sourcePolicy:'0x53 stage first;0x6B activity always;0x6B stage fills missing53 only',decoderVersion:'sleep-priority-v9'}
  } catch(e) {return {code:500,msg:e.message,rawInserted,rawUpdated,minuteInserted,minuteUpdated}}
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { write: event => event.action !== 'rebuildFromRaw' })