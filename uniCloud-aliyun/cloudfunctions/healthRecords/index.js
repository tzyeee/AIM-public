'use strict'
const db = uniCloud.database()
const { withOwnerAuth, normalizeMac } = require('aim-account-auth')
const { mergeDocument, getOwnerLabels } = require('aim-owner-labels')
const TABLES = { hrv: 'hrv_records', spo2: 'spo2_records', temperature: 'temperature_history', ppi: 'ppi_records' }

async function main(event) {
  const collection = TABLES[event.kind]
  if (!collection) return { code: 400, msg: '不支持的数据类型', data: [] }
  const { userId, profileId, firmwareMac } = event
  const identity = { userId, profileId, firmwareMac }
  if (event.action === 'query') {
    const start = Number(event.startTs), end = Number(event.endTs)
    const offset = Number(event.offset || 0), size = Number(event.pageSize || 500)
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start ||
        !Number.isSafeInteger(offset) || offset < 0 || offset > 100000 || !Number.isInteger(size) || size < 1 || size > 1000) {
      return { code: 400, msg: '查询范围或分页参数不正确', data: [] }
    }
    const phase = event.phase || 'canonical'
    if (!['canonical', 'legacy'].includes(phase)) return { code: 400, msg: '分页阶段不正确', data: [] }
    let includeLegacy = false
    if (event.legacy === true) {
      const profiles = await db.collection('profiles').where({ userId }).limit(2).get()
      includeLegacy = (profiles.data || []).length === 1 && profiles.data[0]._id === profileId
    }
    if (phase === 'legacy' && !includeLegacy) return { code: 0, data: [], hasMore: false }
    const where = phase === 'legacy'
      ? { userId, deviceMac: firmwareMac, profileId: db.command.exists(false), ts: db.command.gte(start).and(db.command.lte(end)) }
      : { ...identity, ts: db.command.gte(start).and(db.command.lte(end)) }
    if (event.kind === 'spo2' && event.validOnly === true) where.isValid = true
    if (event.kind === 'spo2' && event.manualOnly === true) where.source = db.command.in(['0x28', '0x67'])
    const response = await db.collection(collection).where(where).orderBy('ts', event.descending === true ? 'desc' : 'asc')
      .orderBy('_id', event.descending === true ? 'desc' : 'asc').skip(offset).limit(size).get()
    const rows = response.data || []
    const more = rows.length === size, nextLegacy = !more && phase === 'canonical' && includeLegacy
    // Paginate legacy records too. A single-page fallback would silently hide
    // older readings on accounts with more than1000 historical measurements.
    const data = phase === 'legacy' ? rows.filter(row => normalizeMac(row.deviceMac) === firmwareMac).map(row => ({ ...row, ...identity })) : rows
    return { code: 0, data, hasMore: more || nextLegacy, nextOffset: nextLegacy ? 0 : offset + rows.length,
      nextPhase: nextLegacy ? 'legacy' : phase }
  }
  if (event.action !== 'upsert' || !['temperature', 'ppi'].includes(event.kind)) return { code: 400, msg: '不支持此操作' }
  const record = event.record || {}, ts = Number(record.ts)
  if (!Number.isSafeInteger(ts) || ts < Date.UTC(2020, 0, 1) || ts > Date.now() + 86400000) return { code: 400, msg: '记录时间不正确' }
  const labels = await getOwnerLabels(db, identity), d = new Date(ts + 8 * 3600000)
  const doc = { ...identity, ...labels, deviceMac: firmwareMac, ts, dateKey: d.toISOString().slice(0, 10), updatedAt: Date.now() }
  if (event.kind === 'temperature') {
    const temperature = Number(record.temperature)
    if (!Number.isFinite(temperature) || temperature <= 0 || temperature > 60) return { code: 400, msg: '体温数据不正确' }
    Object.assign(doc, { temperature, temperatureRaw: Math.round(Number(record.temperatureRaw) || 0), source: '0x62' })
  } else {
    if (!Array.isArray(record.samples) || record.samples.length > 512 || record.samples.some(v => !Number.isInteger(v) || v < 0 || v > 65535)) return { code: 400, msg: 'PPI 数据不正确' }
    Object.assign(doc, { samples: record.samples, source: '0x63' })
    for (const key of ['dataNo', 'cc', 'idSeq', 'groupId', 'groupTotal']) doc[key] = Math.max(0, Math.round(Number(record[key]) || 0))
  }
  for (const key of ['dataId1', 'dataId2']) doc[key] = Math.max(0, Math.round(Number(record[key]) || 0))
  const query = { ...identity, ts, source: doc.source }
  if (event.kind === 'ppi') Object.assign(query, { dataNo: doc.dataNo, idSeq: doc.idSeq })
  const result = await mergeDocument(db, { collection, query,
    merge: old => old && event.kind === 'ppi' && (old.samples || []).length > doc.samples.length ? null : doc })
  return { code: 0, id: result.id }
}

exports.main = withOwnerAuth(db, main, { write: event => event.action === 'upsert' })