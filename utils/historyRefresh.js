// Repeated page-upload events produce at most one chart query at a time.
// Events during a query request one later refresh instead of another full read.
export function createHistoryRefresh(refresh, { delayMs = 500, minIntervalMs = 4000, canRun = () => true, onError = () => {} } = {}) {
  let pending = false, timer = null, running = null, lastStarted = -Infinity, generation = 0
  function schedule(immediate = false) {
    if (!pending || running || timer !== null || !canRun()) return
    const mine = generation
    const delay = Math.max(immediate ? 0 : delayMs, minIntervalMs - (Date.now() - lastStarted))
    timer = setTimeout(() => {
      timer = null
      if (mine !== generation || !pending || !canRun()) return
      pending = false; lastStarted = Date.now()
      running = Promise.resolve().then(refresh).catch(onError).finally(() => {
        running = null
        // A hide/show cycle can request new data while an old fetch is still
        // finishing. cancel() cleared old work; any new pending work must run.
        if (pending) schedule()
      })
    }, Math.max(0, delay))
  }
  return {
    request({ immediate = false } = {}) {
      pending = true
      if (immediate && timer !== null) { clearTimeout(timer); timer = null }
      schedule(immediate)
    },
    cancel() { generation++; pending = false; if (timer !== null) clearTimeout(timer); timer = null }
  }
}