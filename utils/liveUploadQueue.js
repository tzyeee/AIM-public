// One journal per account/wearer/band. Store measurements, never auth tokens.
// Snapshots are cumulative within a minute; replay uses max steps and HR
// second/source identities rather than adding an already acknowledged delta.
export function createLiveUploadQueue({key, uploadSteps, uploadHr, isCurrent, storage}) {
  // The caller owns the uni-app runtime. A bundled module cannot assume a
  // global `uni` object exists in the WeChat JavaScript service environment.
  if(!storage||['getStorageSync','setStorageSync','removeStorageSync'].some(name=>typeof storage[name]!=='function'))throw Error('LIVE_UPLOAD_STORAGE_REQUIRED')
  const saved=storage.getStorageSync(key)
  if(saved&&(saved.version!==1||!Array.isArray(saved.steps)||!Array.isArray(saved.hrs)))throw Error('INVALID_LIVE_JOURNAL')
  const steps=new Map((saved?.steps||[]).map(b=>[`${b.ts}_${b.source}`,b]))
  const hrs=new Map((saved?.hrs||[]).map(b=>[b.ts,b]))
  let task=null
  const persist=()=>{
    if(steps.size||hrs.size)storage.setStorageSync(key,{version:1,steps:[...steps.values()],hrs:[...hrs.values()]})
    else storage.removeStorageSync(key)
  }
  function checkpoint(stepRows=[],hrRows=[]) {
    for(const row of stepRows){
      const id=`${row.ts}_${row.source}`,old=steps.get(id)
      const first=[old?.firstStepTs,row.firstStepTs].filter(Number.isFinite)
      const next={...row,steps:Math.max(Number(old?.steps)||0,Number(row.steps)||0),firstStepTs:first.length?Math.min(...first):row.ts}
      if(!old||JSON.stringify(old)!==JSON.stringify(next))steps.set(id,next)
    }
    for(const row of hrRows){
      const old=hrs.get(row.ts),samples=new Map()
      for(const sample of [...(old?.samples||[]),...(row.samples||[])])samples.set(`${sample.sec}|${sample.src||''}`,{...sample})
      const next={ts:row.ts,samples:[...samples.values()].sort((a,b)=>a.sec-b.sec||String(a.src).localeCompare(String(b.src)))}
      if(!old||JSON.stringify(old)!==JSON.stringify(next))hrs.set(row.ts,next)
    }
    // A storage failure propagates before the caller removes any live bucket.
    persist()
  }
  function flush() {
    if(task)return task
    task=(async()=>{
      // Bound one flush; the next realtime minute/foreground retry continues.
      for(let pass=0;pass<10&&isCurrent();pass++){
        const s=[...steps.values()].sort((a,b)=>a.ts-b.ts).slice(0,50)
        const h=[...hrs.values()].sort((a,b)=>a.ts-b.ts).slice(0,100)
        if(!s.length&&!h.length)break
        if(s.length){
          await uploadSteps(s)
          for(const row of s)if(steps.get(`${row.ts}_${row.source}`)===row)steps.delete(`${row.ts}_${row.source}`)
          persist()
        }
        if(!isCurrent())break
        if(h.length){
          await uploadHr(h)
          for(const row of h)if(hrs.get(row.ts)===row)hrs.delete(row.ts)
          persist()
        }
      }
    })().finally(()=>{task=null})
    return task
  }
  return {checkpoint,flush,get size(){return steps.size+hrs.size}}
}