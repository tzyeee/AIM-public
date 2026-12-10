'use strict'
const { getOwnerLabels, mergeDocument, decodeDeviceTime } = require('aim-owner-labels')
const crypto = require('crypto')
const db = uniCloud.database()
const dbCmd = db.command
const recordsColl = db.collection('sport_records')
const cursorColl = db.collection('sync_state')
const SESSIONS = 'sessions'
const CURSOR_SOURCE = '0x5C'

const SPORT_NAMES = ['跑步','骑行','羽毛球','足球','网球','瑜伽','冥想','跳舞','篮球','步行','自由锻炼','板球','徒步','健美操','乒乓球','跳绳','仰卧起坐','排球']
function sportNameFromCode(code) { return SPORT_NAMES[code] || '运动' }
function calcSpeed(speedMin, speedSec) {
  const total = (speedMin || 0) * 60 + (speedSec || 0)
  return total <= 0 ? 0 : Number((3600 / total).toFixed(2))
}

function mergeMeasured(old, incoming) {
  const out={...incoming}
  for(const key of ['steps','distance','calories','duration'])out[key]=Math.max(0,Number(old[key])||0,Number(incoming[key])||0)
  out.endAt=Math.max(Number(old.endAt)||0,Number(incoming.endAt)||0)
  if(['0x5C','local+0x5C'].includes(incoming.source))out.mode=old.mode||incoming.mode
  out.hrAvg=Number(old.hrAvg)>0?Number(old.hrAvg):Number(incoming.hrAvg)||0
  out.hrMax=Math.max(Number(old.hrMax)||0,Number(incoming.hrMax)||0)
  const minima=[old.hrMin,incoming.hrMin].map(Number).filter(n=>n>0)
  out.hrMin=minima.length?Math.min(...minima):0
  if(!(Number(incoming.speed)>0))out.speed=Number(old.speed)||0
  if(!(Number(incoming.mets)>0))out.mets=Number(old.mets)||0
  out.isSportMode=old.isSportMode===true||incoming.isSportMode===true
  return out
}
async function saveRecord(incoming, id) {
  const { userId, firmwareMac, profileId } = incoming
  return mergeDocument(db, { collection: 'sport_records',
    query: { _id: id, userId, firmwareMac, profileId }, id,
    merge: old => {
      if (!old) return incoming
      const next = mergeMeasured(old, incoming)
      const oldDevice = old.dataId1 != null || ['0x5C', 'local+0x5C'].includes(old.source)
      const newDevice = incoming.source === '0x5C' || incoming.source === 'local+0x5C'
      const localSessionId = old.localSessionId || incoming.localSessionId || (!oldDevice ? old.sessionId : '') || ''
      next.sessionId = newDevice ? (incoming.sessionId || old.sessionId) : (old.sessionId || incoming.sessionId)
      next.localSessionId = localSessionId
      if (oldDevice || newDevice) next.source = localSessionId ? 'local+0x5C' : '0x5C'
      return next
    }
  })
}
function matchingDuration(candidates, doc) {
  const matches=candidates.filter(row=>Math.abs((Number(row.duration)||0)-doc.duration)<=Math.max(5,Math.min(15,doc.duration*.15)))
  // Two nearby same-mode sessions are ambiguous; preserve both instead of
  // assigning one session's real steps to the other.
  return matches.length===1?matches[0]:null
}

async function resolveUid(event) {
  const token = event.token || event.uniIdToken || ''
  if (!token) return { ok: false, reason: 'no token' }
  const r = await db.collection(SESSIONS)
    .where({ token, expireAt: dbCmd.gt(Date.now()), revoked: dbCmd.neq(true) })
    .limit(1).get()
  if (!r.data.length) return { ok: false, reason: 'invalid token' }
  const sessionUid = r.data[0].userId
  if (event.userId && event.userId !== sessionUid) return { ok: false, reason: 'userId mismatch' }
  return { ok: true, uid: sessionUid }
}

exports.main = async (event) => {
  const { action, firmwareMac, profileId, records, cursor, record } = event || {}
  try {
    const auth = await resolveUid(event)
    if (!auth.ok) return { code: 401, msg: auth.reason || 'unauthorized' }

    const uid = auth.uid
    if (!uid || !firmwareMac || !profileId) return { code: 1, msg: 'missing userId or firmwareMac or profileId' }
    if (uid === 'anonymous') return { code: 1, msg: 'anonymous not allowed' }

    const labels = await getOwnerLabels(db, {userId: uid, firmwareMac, profileId})

    if (action === 'syncLocalRecord') {
      if (!record) return { code: 1, msg: 'missing record' }
      const localSessionId = record.sessionId || `sp_${record.startAt}`
      const doc = {
        ...labels,
        userId:uid, firmwareMac, profileId,
        sport: record.sport || '跑步',
        sportCode: record.sportCode != null ? record.sportCode : 0,
        mode: record.mode || 'gps',
        duration: Number(record.duration) || 0,
        steps: Number(record.steps) || 0,
        distance: Number(record.distance) || 0,
        calories: Number(record.calories) || 0,
        speed: Number(record.speed) || 0,
        mets: Number(record.mets) || 0,
        hrAvg: Number(record.hrAvg) || 0,
        hrMax: Number(record.hrMax) || 0,
        hrMin: Number(record.hrMin) || 0,
        startAt: record.startAt || Date.now(),
        endAt: record.endAt || Date.now(),
        endReason: record.endReason != null ? record.endReason : null,
        status: record.status || 'finished',
        autoEnded: !!record.autoEnded,
        isSportMode: record.isSportMode === true,
        gapCount: Number(record.gapCount) || 0,
        timezoneOffset: 480,
        source: record.source || 'local',
        updatedAt: Date.now(),
        localSessionId
      }

      let exist = await recordsColl.where({ userId: uid, firmwareMac, profileId, sessionId: localSessionId }).limit(1).get()
      if(!exist.data?.length)exist=await recordsColl.where({userId:uid,firmwareMac,profileId,localSessionId}).limit(1).get()
      if (!exist.data || !exist.data.length) {
        const t = doc.startAt
        exist = await recordsColl.where({
          userId: uid, firmwareMac, profileId,
          sportCode: doc.sportCode,
          source: dbCmd.in(['0x5C','local+0x5C']),
          startAt: dbCmd.gte(t - 30000).and(dbCmd.lte(t + 30000))
        }).limit(8).get()
        const matched=matchingDuration(exist.data||[],doc)
        exist={data:matched?[matched]:[]}
      }

      if (exist.data && exist.data.length) {
        const old = exist.data[0]
        const updateDoc = mergeMeasured(old, doc)
        if (old.source === '0x5C' || old.source === 'local+0x5C' || old.dataId1 != null) {
          updateDoc.sessionId = old.sessionId
          updateDoc.localSessionId = old.localSessionId || localSessionId
          updateDoc.source = old.source === '0x5C' ? 'local+0x5C' : (old.source || 'local+0x5C')
          if (old.isSportMode === true) updateDoc.isSportMode = true
        } else {
          updateDoc.sessionId = old.sessionId || localSessionId
        }
        await saveRecord(updateDoc, old._id)
      } else {
        doc.sessionId = localSessionId
        doc._id = crypto.createHash('sha256').update(JSON.stringify([uid,firmwareMac,profileId,localSessionId])).digest('hex').slice(0,32)
        doc.createdAt = Date.now()
        await saveRecord(doc, doc._id)
      }
      return { code: 0, success: true }
    }

    if (action === 'syncPage') {
      if (!Array.isArray(records) || !records.length) return { code: 0, added: 0, updated: 0, failed: 0 }
      let added = 0, updated = 0, failed = 0, recovered = 0
      const recoveries=[]
      for (const r of records) {
        // Device IDs are positions in a rotating history. Timestamp+mode,
        // rather than ID alone, identifies an exercise across later reads.
        const deviceSessionId = `sp5C_${firmwareMac}_${Number(r.recordTs)}_${Number(r.exerciseType)||0}`
        const doc = {
        ...labels,
          userId: uid, firmwareMac, profileId,
          sport: sportNameFromCode(r.exerciseType), sportCode: Number(r.exerciseType) || 0,
          mode: 'indoor', duration: Number(r.durationSec) || 0, steps: Number(r.steps) || 0,
          distance: Number(r.distance) || 0, calories: Number(r.calories) || 0,
          speed: calcSpeed(r.speedMin, r.speedSec), mets: Number(r.mets) || 0,
          hrAvg: Number(r.hr) || 0, hrMax: Number(r.hr) || 0, hrMin: Number(r.hr) || 0,
          startAt: Number(r.recordTs) || 0, endAt: (Number(r.recordTs) || 0) + (Number(r.durationSec) || 0) * 1000,
          recordTs: Number(r.recordTs) || 0, dataId1: Number(r.dataId1) || 0, dataId2: Number(r.dataId2) || 0,
          speedMin: Number(r.speedMin) || 0, speedSec: Number(r.speedSec) || 0,
          status: 'finished', autoEnded: false, isSportMode: true, source: '0x5C',
          rawFrameHex:typeof r.rawFrameHex==='string'?r.rawFrameHex:'',
          timezoneOffset: 480, updatedAt: Date.now()
        }
        try {
          if(!Number.isSafeInteger(doc.startAt)||doc.startAt<Date.UTC(2020,0,1)||doc.startAt>Date.now()+86400000||!Number.isInteger(doc.sportCode)||doc.sportCode<0||doc.sportCode>17)throw Error('invalid device exercise identity')
          if(doc.rawFrameHex){
            const parts=doc.rawFrameHex.trim().split(/\s+/)
            if(![25,26,30].includes(parts.length)||parts[0].toLowerCase()!=='5c'||decodeDeviceTime(parts.slice(3,9).join(' '))!==doc.startAt)throw Error('DEVICE_TIME_MISMATCH: exercise timestamp differs from wire')
          }
          const byId = await recordsColl.where({ userId: uid, firmwareMac, profileId, sportCode:doc.sportCode, recordTs:doc.recordTs }).limit(1).get()
          if (byId.data && byId.data.length) {
            const old=byId.data[0],localSessionId=old.localSessionId||''
            await saveRecord({ ...doc, sessionId:old.sessionId||deviceSessionId,localSessionId,source:localSessionId?'local+0x5C':'0x5C' }, old._id)
            if(doc.steps>(Number(old.steps)||0)){recovered++;if(recoveries.length<20)recoveries.push({localSessionId,startAt:doc.startAt,stepsBefore:Number(old.steps)||0,stepsAfter:doc.steps,source:'0x5C'})}
            updated++; continue
          }
          const winStart = doc.startAt - 30000, winEnd = doc.startAt + 30000
          const byTime = await recordsColl.where({ userId: uid, firmwareMac, profileId, sportCode: doc.sportCode, startAt: dbCmd.gte(winStart).and(dbCmd.lte(winEnd)), source: dbCmd.neq('0x5C').and(dbCmd.neq('local+0x5C')) }).limit(8).get()
          const local=matchingDuration(byTime.data||[],doc)
          if (local) {
            const merged=mergeMeasured(local,doc)
            await saveRecord({ ...doc, sessionId: deviceSessionId, localSessionId: local.localSessionId || local.sessionId || '', source: 'local+0x5C' }, local._id)
            if(merged.steps>(Number(local.steps)||0)){
              recovered++
              if(recoveries.length<20)recoveries.push({localSessionId:local.sessionId,startAt:doc.startAt,stepsBefore:Number(local.steps)||0,stepsAfter:merged.steps,source:'0x5C'})
            }
            updated++; continue
          }
          doc.sessionId = deviceSessionId
          doc.localSessionId = ''
          doc._id=crypto.createHash('sha256').update(JSON.stringify([uid,firmwareMac,profileId,doc.startAt,doc.sportCode])).digest('hex').slice(0,32)
          await saveRecord(doc, doc._id)
          added++
        } catch (e) { failed++ }
      }
      if (cursor && failed === 0) await upsertCursor(uid, firmwareMac, profileId, cursor, added + updated)
      return { code: failed?207:0, added, updated, failed, recovered, recoveries }
    }

    if (action === 'getCursor') {
      const res = await cursorColl.where({ userId: uid, firmwareMac, profileId, source: CURSOR_SOURCE }).limit(1).get()
      return { code: 0, data: (res.data && res.data[0]) || null }
    }
    if (action === 'updateCursor') {
      if (!cursor) return { code: 1, msg: 'missing cursor' }
      await upsertCursor(uid, firmwareMac, profileId, cursor, 0)
      return { code: 0 }
    }
    if (action === 'resetCursor') {
      const res = await cursorColl.where({ userId: uid, firmwareMac, profileId, source: CURSOR_SOURCE }).limit(1).get()
      if (res.data && res.data.length) await cursorColl.doc(res.data[0]._id).remove()
      return { code: 0 }
    }
    return { code: 1, msg: 'unknown action: ' + action }
  } catch (e) { return { code: 1, msg: e.message || String(e) } }
}

async function upsertCursor(userId, firmwareMac, profileId, cursor, deltaCount) {
  const recordTs = Number(cursor.lastRecordTs) || 0
  const id1 = Number(cursor.lastDataId1) || 0, id2 = Number(cursor.lastDataId2) || 0
  if (!Number.isSafeInteger(recordTs) || recordTs < 0 || recordTs > Date.now() + 86400000 ||
      !Number.isInteger(id1) || id1 < 0 || id1 > 255 || !Number.isInteger(id2) || id2 < 0 || id2 > 255) throw Error('invalid sport cursor')
  const identity = { userId, firmwareMac, profileId, source: CURSOR_SOURCE }
  const id = crypto.createHash('sha256').update(JSON.stringify(['sync_state',userId,profileId,firmwareMac,CURSOR_SOURCE])).digest('hex').slice(0,32)
  await mergeDocument(db, { collection: 'sync_state', query: identity, id,
    merge: old => {
      const previousTs = Number(old?.lastTs) || 0
      if (old && recordTs < previousTs) return null
      return { ...identity, lastTs: Math.max(previousTs, recordTs),
        cursor: JSON.stringify({ id1, id2, recordTs }),
        syncStatus: old?.syncStatus === 'done' && recordTs === previousTs ? 'done' : cursor.syncStatus || 'running',
        totalSynced: (Number(old?.totalSynced) || 0) + (recordTs > previousTs ? deltaCount : 0),
        lastSyncAt: Date.now(), updatedAt: Date.now() }
    }
  })
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { write: event => event.action !== 'getCursor' })