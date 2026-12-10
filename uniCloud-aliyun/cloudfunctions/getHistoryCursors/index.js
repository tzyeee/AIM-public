'use strict'
const db = uniCloud.database()
const { withOwnerAuth } = require('aim-account-auth')
const SOURCES = ['0x51', '0x52', '0x53', '0x54', '0x6B', '0x5C']
exports.main = withOwnerAuth(db, async ({ userId, profileId, firmwareMac }) => {
  const response = await db.collection('sync_state').where({ userId, profileId, firmwareMac }).limit(20).get()
  const data = []
  for (const row of response.data || []) {
    if (!SOURCES.includes(row.source)) continue
    const lastTs = Number(row.lastTs)
    if (Number.isSafeInteger(lastTs) && lastTs > 0 && lastTs <= Date.now() + 86400000) data.push({ source: row.source, lastTs })
  }
  return { code: 0, data }
})