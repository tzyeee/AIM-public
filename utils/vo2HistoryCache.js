import { callCloud } from './cloudCall.js'

const requests=new Map()
const generations=new Map()
function context(){
  const u=uni.getStorageSync('userInfo')||{}
  const userId=u._id||u.userId||'',profileId=u.activeProfileId||'',firmwareMac=String(u.boundDeviceMac||'').toUpperCase()
  return {userId,profileId,firmwareMac,key:`vo2_history_v13_${userId}_${profileId}_${firmwareMac}`}
}
export function getCachedVo2History(){
  const c=context()
  if(!c.userId||!c.profileId||!c.firmwareMac)return []
  const saved=uni.getStorageSync(c.key)
  return saved&&Array.isArray(saved.records)?saved.records:[]
}
export function invalidateVo2History(){
  const c=context()
  generations.set(c.key,(generations.get(c.key)||0)+1)
  requests.delete(c.key)
  uni.removeStorageSync(c.key)
}
// VO2 test history is saved by the app in cloud, not by a bracelet opcode.
// Prefetch it independently of the serialized BLE command/page queue.
export function refreshVo2maxHistory(force=false){
  const c=context()
  if(!c.userId||c.userId==='anonymous'||!c.profileId||!c.firmwareMac)return Promise.resolve([])
  if(requests.has(c.key))return requests.get(c.key)
  const generation=generations.get(c.key)||0
  const cached=uni.getStorageSync(c.key)
  if(!force&&cached&&Date.now()-Number(cached.at)<60000&&Array.isArray(cached.records))return Promise.resolve(cached.records)
  const task=(async()=>{
    const response=await callCloud('getVo2maxHistory',{userId:c.userId,profileId:c.profileId,firmwareMac:c.firmwareMac,limit:30})
    const r=response.result||{}
    if(r.code!==0)throw Error(r.msg||'VO2_HISTORY_QUERY_FAILED')
    if(context().key!==c.key)return []
    if((generations.get(c.key)||0)!==generation)return getCachedVo2History()
    const records=Array.isArray(r.data)?r.data:[]
    uni.setStorageSync(c.key,{at:Date.now(),records})
    return records
  })().catch(error=>{
    if(context().key!==c.key)return []
    throw error
  }).finally(()=>{if(requests.get(c.key)===task)requests.delete(c.key)})
  requests.set(c.key,task)
  return task
}