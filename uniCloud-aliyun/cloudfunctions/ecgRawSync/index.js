'use strict'
const db = uniCloud.database()
const COLLECTION = 'ecg_raw'

async function upsertOne(doc, userId, deviceMac, profileId) {
  const col = db.collection(COLLECTION)
  const exist = await col.where({
    userId, deviceMac, profileId,
    sessionId: doc.sessionId,
    sequence: doc.sequence
  }).limit(1).get()

  const now = Date.now()
  if (exist.data && exist.data.length) {
    const old = exist.data[0]
    const oldLen = Array.isArray(old.samples) ? old.samples.length : 0
    const newLen = Array.isArray(doc.samples) ? doc.samples.length : 0
    if (newLen <= oldLen) return 'unchanged'
    await col.doc(old._id).update({ ...doc, updatedAt: now })
    return 'merged'
  }
  await col.add({ ...doc, createdAt: now, updatedAt: now })
  return 'added'
}

exports.main = async (event) => {
  const { docs, query } = event || {}
  if (!query || !query.userId || query.userId === 'anonymous' || !query.deviceMac) {
    return { code: 401, msg: 'invalid query' }
  }
  if (!Array.isArray(docs) || !docs.length) return { code: 400, msg: 'no docs' }

  let added = 0, merged = 0, unchanged = 0, errors = 0
  const errSample = []
  for (const d of docs) {
    try {
      if (!d.sessionId) { errors++; continue }
      if (!Number.isFinite(Number(d.ts))) { errors++; continue }
      if (!Array.isArray(d.samples) || !d.samples.length) { errors++; continue }
      const doc = { ...d, userId: query.userId, deviceMac: query.deviceMac,
        firmwareMac: query.firmwareMac, profileId: query.profileId }
      const r = await upsertOne(doc, query.userId, query.deviceMac, query.profileId)
      if (r === 'added') added++
      else if (r === 'merged') merged++
      else unchanged++
    } catch (e) {
      errors++
      if (errSample.length < 5) errSample.push({ seq: d.sequence, msg: e.message })
    }
  }
  return { code: 0, msg: 'batch done', added, merged, unchanged, errors, errSample }
}
// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { location: 'query', write: true })