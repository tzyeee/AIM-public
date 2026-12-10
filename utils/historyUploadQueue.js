// BLE reads stay serial. This queue overlaps cloud work with the next BLE
// page, journals received pages before upload, and bounds memory/disk growth.
export function createHistoryUploadQueue({ key, upload, isCurrent, maxPending = 3, storage }) {
  // Use the caller's storage adapter; WeChat does not expose uni as a global
  // in every compiled module. Validate before reading or changing a journal.
  if(!storage||['getStorageSync','setStorageSync','removeStorageSync'].some(name=>typeof storage[name]!=='function'))throw Error('HISTORY_UPLOAD_STORAGE_REQUIRED')
  const saved = storage.getStorageSync(key)
  if(saved&&(saved.version!==1||!Array.isArray(saved.entries)))throw Error('INVALID_PENDING_HISTORY_JOURNAL')
  const entries = saved && Array.isArray(saved.entries) ? saved.entries : []
  let serial = 0, tail = Promise.resolve(), failure = null
  const pending = []
  const persist = () => {
    if (pending.length) storage.setStorageSync(key, { version: 1, entries: pending.map(job => ({ id: job.id, packets: job.packets })) })
    else storage.removeStorageSync(key)
  }
  function schedule(entry, alreadySaved = false) {
    const job = { id: entry.id || `${Date.now()}-${++serial}`, packets: entry.packets.map(a => Array.from(a)) }
    pending.push(job)
    try { if (!alreadySaved) persist() }
    catch (e) { pending.pop(); throw e }
    const task = tail.then(async () => {
      if (failure) throw failure
      if (!isCurrent()) throw Error('HISTORY_UPLOAD_CONTEXT_CHANGED')
      const count = await upload(job.packets.map(a => Uint8Array.from(a)))
      // A reconnect may already have restored this journal. An old network
      // completion must not overwrite the new generation's pending pages.
      if (!isCurrent()) throw Error('HISTORY_UPLOAD_CONTEXT_CHANGED')
      const index = pending.indexOf(job)
      pending.splice(index, 1)
      try { persist() } catch (e) { pending.splice(index, 0, job); throw e }
      return count
    }).catch(e => { failure = e; throw e })
    job.task = task
    task.catch(() => {})
    tail = task
    return task
  }
  // Do not discard a corrupted journal or claim its cursor was uploaded.
  if (entries.length > 8 || entries.some(entry => !entry || !Array.isArray(entry.packets) ||
      entry.packets.length > 1000 || entry.packets.some(a => !Array.isArray(a) || a.length > 512 || a.some(b => !Number.isInteger(b) || b < 0 || b > 255)))) {
    throw Error('INVALID_PENDING_HISTORY_JOURNAL')
  }
  for (const entry of entries) schedule(entry, true)
  return {
    enqueue(packets) { return schedule({ packets }) },
    async capacity() {
      if (failure) throw failure
      while (pending.length >= maxPending) await pending[0].task
    },
    async drain() {
      for (;;) {
        const current = tail
        await current
        if (current === tail) return
      }
    },
    get size() { return pending.length }
  }
}