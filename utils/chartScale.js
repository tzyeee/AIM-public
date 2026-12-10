// Include reference lines in the domain and use distinct, readable numeric ticks.
export function chartScale(values, configured = {}, marks = []) {
  const requested=Array.isArray(configured.tickValues)?configured.tickValues.map(Number).filter(Number.isFinite):[]
  const nums = [...values, ...requested, ...marks.map(m => m.value)].filter(v => v != null && Number.isFinite(Number(v))).map(Number)
  let lo = nums.length ? Math.min(...nums) : 0
  let hi = nums.length ? Math.max(...nums) : 1
  if (Number.isFinite(configured.min)) lo = Math.min(lo, configured.min)
  if (Number.isFinite(configured.max)) hi = Math.max(hi, configured.max)
  if (lo >= 0 && lo < 10) lo = 0
  if (hi <= lo) { lo = Math.max(0, lo - 1); hi += 1 }
  if (requested.length) {
    const ticks=[...new Set(requested)].sort((a,b)=>a-b)
    if(lo<ticks[0])ticks.unshift(lo)
    if(hi>ticks[ticks.length-1])ticks.push(Number(hi.toFixed(2)))
    return {lo,hi,ticks,decimals:2}
  }
  const raw = (hi - lo) / 5
  const power = 10 ** Math.floor(Math.log10(raw))
  const ratio = raw / power
  let step = (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * power
  if (configured.integer === true) step = Math.max(1, step)
  lo = Math.floor(lo / step) * step
  hi = Math.ceil(hi / step) * step
  const decimals = Math.max(0, -Math.floor(Math.log10(step)))
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => Number((lo + i * step).toFixed(decimals)))
  return { lo, hi, ticks, decimals }
}