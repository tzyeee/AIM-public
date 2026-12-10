'use strict'

const db = uniCloud.database()
const COLLECTION = 'sync_log'
const STATUSES = ['success', 'partial', 'failed', 'cancelled']
const crypto = require('crypto')

async function saveCursor(identity, lastTs, endTime, recordsCount) {
  const col = db.collection('sync_state')
  const id = crypto.createHash('sha256').update(JSON.stringify(['sync_state',identity.userId,identity.profileId,identity.firmwareMac,identity.source])).digest('hex').slice(0,32)
  for(let attempt=0;attempt<8;attempt++){
    const result=await col.where(identity).limit(2).get(), rows=result.data||[]
    if(rows.length>1)throw Error('duplicate sync cursor records')
    const old=rows[0],now=Date.now()
    const doc={...identity,deviceMac:identity.firmwareMac,lastTs:Math.max(lastTs,Number(old?.lastTs)||0),
      syncStatus:'done',lastSyncAt:Math.max(endTime,Number(old?.lastSyncAt)||0),
      lastRecordsCount:!old||endTime>=Number(old.lastSyncAt||0)?recordsCount:old.lastRecordsCount||0,updatedAt:now}
    if(old){
      const revision=old.mergeRevision,expected=revision===undefined?db.command.exists(false):revision
      if(revision!=null&&(!Number.isSafeInteger(revision)||revision<0))throw Error('invalid sync cursor revision')
      const changed=await col.where({...identity,_id:old._id,mergeRevision:expected}).update({...doc,mergeRevision:(revision||0)+1})
      if(changed.updated===1)return
    }else{
      try{await col.add({...doc,_id:id,mergeRevision:1,createdAt:now});return}
      catch(e){const current=await col.doc(id).get();if(!(current.data||[]).length)throw e}
    }
  }
  throw Error('CONCURRENT_WRITE_RETRY: sync cursor is busy')
}

function normalizeMac(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(raw)) return ''
  return raw.replace(/[:-]/g, '').match(/.{2}/g).join(':')
}

function validTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000
}

exports.main = async (event = {}) => {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return { code: 400, msg: 'invalid event' }
  const { userId, profileId } = event
  if (typeof userId !== 'string' || !userId || userId === 'anonymous' ||
      typeof profileId !== 'string' || !profileId) return { code: 400, msg: 'missing identity' }

  const firmwareMac = normalizeMac(event.firmwareMac || event.deviceMac)
  if (!firmwareMac) return { code: 400, msg: 'invalid firmwareMac/deviceMac' }
  if (event.firmwareMac && event.deviceMac &&
      normalizeMac(event.firmwareMac) !== normalizeMac(event.deviceMac)) {
    return { code: 400, msg: 'firmwareMac and deviceMac do not match' }
  }
  if (typeof event.taskName !== 'string' || !event.taskName.trim()) return { code: 400, msg: 'missing taskName' }
  if (!STATUSES.includes(event.status)) return { code: 400, msg: 'missing or invalid status' }
  if (typeof event.endFlag !== 'boolean') return { code: 400, msg: 'endFlag must be boolean' }
  if (event.startTime == null || event.endTime == null) return { code: 400, msg: 'missing startTime/endTime' }
  const startTime = Number(event.startTime), endTime = Number(event.endTime)
  if (!validTimestamp(startTime) || !validTimestamp(endTime) || endTime < startTime) {
    return { code: 400, msg: 'invalid startTime/endTime' }
  }
  if (event.recordsCount == null) return { code: 400, msg: 'missing recordsCount' }
  const recordsCount = Number(event.recordsCount)
  if (!Number.isSafeInteger(recordsCount) || recordsCount < 0) return { code: 400, msg: 'invalid recordsCount' }

  const errorMessage = event.errorMessage == null ? '' : String(event.errorMessage).slice(0, 2000)
  let status = event.status
  // 保留失败线索，不把不完整或带错误的任务记成成功。
  if (status === 'success' && (!event.endFlag || errorMessage.trim())) status = 'partial'

  const doc = {
    userId,
    profileId,
    deviceMac: firmwareMac,
    firmwareMac,
    taskName: event.taskName.trim().slice(0, 100),
    startTime,
    endTime,
    durationMs: endTime - startTime,
    status,
    recordsCount,
    endFlag: event.endFlag,
    errorMessage,
    // 正常结束但没有读取到记录，与“参数缺失被填成 0”区分。
    emptyResult: status === 'success' && recordsCount === 0,
    createdAt: Date.now()
  }
  try {
    const result = await db.collection(COLLECTION).add(doc)
    let cursorSaved = false
    const source = String(event.source || '')
    if (status === 'success' && /^0x(?:51|52|53|54|6B|5C)$/.test(source)) {
      const lastTs = Number(event.lastTs || 0)
      if (!Number.isSafeInteger(lastTs) || lastTs < 0 || lastTs > Date.now() + 86400000) return {code:400,msg:'invalid history cursor',id:result.id}
      const key = {userId,firmwareMac,profileId,source}
      await saveCursor(key,lastTs,endTime,recordsCount)
      cursorSaved=true
    }
    return { code: 0, id: result.id, status, emptyResult: doc.emptyResult, cursorSaved }
  } catch (e) {
    // 不打印完整请求，避免附带的令牌或个人信息进入日志。
    console.error('[syncLogWrite]', e.message || 'write failed')
    return { code: 500, msg: '同步日志写入失败' }
  }
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})