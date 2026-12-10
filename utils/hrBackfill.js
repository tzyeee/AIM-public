import { callCloudFunction } from './cloudCall.js'

const active = new Map()
let chain = Promise.resolve()

// Deduplicate and serialize this client's aggregation requests. Cloud revision
// checks also merge overlapping writes from other clients and realtime uploads.
export function repairHrMinutes(ctx, startTs, endTs) {
  const key = `${ctx.uid}|${ctx.mac}|${ctx.pid}|${startTs}|${endTs}`
  if (active.has(key)) return active.get(key)
  const task = chain.catch(() => {}).then(() => repair(ctx, startTs, endTs))
  active.set(key, task)
  chain = task.catch(() => {})
  task.finally(() => active.delete(key)).catch(() => {})
  return task
}

async function repair(ctx, startTs, endTs) {
  let cursorTs = 0, total = 0, pageSize = 16, conflicts = 0
  for (let page = 0; page < 5000; page++) {
    let r
    try {
      const res = await callCloudFunction({
        name: 'backfillHrMinute',
        data: { userId:ctx.uid, firmwareMac:ctx.mac, profileId:ctx.pid, startTs, endTs, pageSize, cursorTs }
      })
      r = res.result || {}
      if (r.code !== 0) {
        const error = new Error(r.msg || '心率回填失败')
        error.retryable = r.retryable === true
        throw error
      }
    } catch (e) {
      if (/CONCURRENT_WRITE_RETRY/.test(e.message || '') && conflicts < 3) {
        conflicts++
        await new Promise(resolve => setTimeout(resolve, conflicts * 100))
        continue
      }
      if (/timeout|超时/i.test(e.message || e.errMsg || '') && pageSize > 4) {
        pageSize = Math.max(4, Math.floor(pageSize / 2))

        continue
      }
      throw e
    }
    conflicts = 0
    total += Number(r.rawCount) || 0

    if (!r.hasMore) return total
    if (!Number.isFinite(r.cursorTs) || r.cursorTs <= cursorTs) throw new Error('心率回填游标未推进')
    cursorTs = r.cursorTs
  }
  throw new Error('心率回填超过分页上限')
}