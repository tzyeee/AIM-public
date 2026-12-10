'use strict'
const db = uniCloud.database()
const dbCmd = db.command

const SESSIONS = 'sessions'

// ★ 2026-01-01 是数据起点：
//   - ts < 2026-01-01：全部删除（用户明确不要旧数据）
//   - ts > 现在+1天：删除（未来时间戳是异常数据）
//   - 2026-01-01 <= ts <= 现在+1天：全部保留
const MIN_VALID_TS = new Date(2026, 0, 1).getTime()
const MAX_VALID_TS = Date.now() + 24 * 3600 * 1000

// 每张表真正的时间字段映射
const TABLE_TIME_FIELD = {
  hr_minute: 'ts',
  hr_raw_0x54: 'ts',
  step_minute: 'ts',
  step_segment: 'startTs',
  sport_records: 'startAt',
  sport_live: 'ts',
  sport_gps_point: 'ts',
  sleep_sessions: 'startTs',
  sleep_raw: 'startTs',
  sleep_minute: 'ts',
  vo2max_tests: 'ts',
  temperature_history: 'ts',
  hrv_records: 'ts',
  spo2_records: 'ts',
  ppi_records: 'ts',
  ecg_raw: 'ts'
}

async function verifyToken(token, userId) {
  if (!token) return null
  const r = await db.collection(SESSIONS)
    .where({ token, expireAt: dbCmd.gt(Date.now()), revoked: dbCmd.neq(true) })
    .limit(1).get()
  if (!r.data.length) return null
  const s = r.data[0]
  if (userId && s.userId !== userId) return null
  return s
}

exports.main = async (event) => {
  const { userId, token, tables } = event || {}

  const s = await verifyToken(token, userId)
  if (!s) return { code: 401, msg: '登录已失效或无权操作' }
  const finalUserId = s.userId

  const tablesToClean = Array.isArray(tables) && tables.length
    ? tables.filter(t => TABLE_TIME_FIELD[t])
    : Object.keys(TABLE_TIME_FIELD)

  const results = []
  for (const table of tablesToClean) {
    const timeField = TABLE_TIME_FIELD[table]
    try {
      const removed = await cleanupInvalidData(table, timeField, finalUserId)
      results.push({ table, ok: true, removed })
    } catch (e) {
      console.error(`cleanup ${table} 失败`, e)
      results.push({ table, ok: false, error: e.message || String(e) })
    }
  }

  return { code: 0, strategy: 'keep-2026-to-now', results }
}

async function cleanupInvalidData(table, timeField, userId) {
  const PAGE = 100
  const MAX_LOOP = 50
  let removed = 0

  for (let i = 0; i < MAX_LOOP; i++) {
    // ★ 删除条件（OR）：
    //   1. ts < 2026-01-01  → 2026 年前的所有数据（用户不要）
    //   2. ts > 现在 + 1 天 → 未来时间戳（异常数据）
    const res = await db.collection(table)
      .where(dbCmd.and([
        { userId },
        dbCmd.or([
          { [timeField]: dbCmd.lt(MIN_VALID_TS) },
          { [timeField]: dbCmd.gt(MAX_VALID_TS) }
        ])
      ]))
      .limit(PAGE)
      .field({ _id: true })
      .get()
      .catch(() => null)

    const list = (res && res.data) || []
    if (!list.length) break

    const ids = list.map(x => x._id)
    const delRes = await db.collection(table)
      .where({ _id: dbCmd.in(ids) })
      .remove()
      .catch(() => null)

    const delCount = (delRes && delRes.deleted) || 0
    removed += delCount

    if (list.length < PAGE) break
    if (delCount === 0) break
  }

  return removed
}