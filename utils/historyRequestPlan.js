// One plan per phone. Requests for already scheduled streams are coalesced;
// an explicit repair only repeats the streams it actually needs.
export function createHistoryRequestPlan(order) {
  const pending = new Map(), active = new Map()
  return {
    request(commands = order, force = false) {
      for (const cmd of commands) {
        if (!order.includes(cmd)) continue
        if (active.has(cmd) && (!force || active.get(cmd))) continue
        pending.set(cmd, force || pending.get(cmd) === true)
      }
    },
    take() {
      active.clear()
      for (const cmd of order) if (pending.has(cmd)) { active.set(cmd, pending.get(cmd)); pending.delete(cmd) }
      return new Map(active)
    },
    finish() { active.clear() },
    clear() { pending.clear(); active.clear() },
    get pending() { return pending.size > 0 }
  }
}