'use strict'
const db=uniCloud.database(),_=db.command
exports.main=async(event={})=>{
  const {action,userId,firmwareMac,profileId}=event
  const start=Number(event.startTs||0),end=Number(event.endTs||Date.now()+86400000)
  if(!userId||userId==='anonymous'||!firmwareMac||!profileId)return {code:400,msg:'missing identity',data:[]}
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>end)return {code:400,msg:'invalid range',data:[]}
  const identity={userId,firmwareMac:String(firmwareMac).toUpperCase(),profileId}
  try {
    if(action==='history'){
      const rows=[];let offset=0
      for(;;){
        const res=await db.collection('sleep_sessions').where({...identity,startTs:_.lte(end),endTs:_.gte(start)}).orderBy('startTs','asc').skip(offset).limit(500).get()
        rows.push(...res.data);if(res.data.length<500)break;offset+=res.data.length
      }
      // The summary is rebuilt from minute timestamps. Never concatenate raw 53/6B
      // arrays: overlapping blocks and repeated transmissions would double the night.
      return {code:0,data:rows.map(d=>({...d,qualities:d.arraySleepQuality||[]}))}
    }
    if(action==='minute'){
      const rows=[];let after=start-1
      for(;;){
        const res=await db.collection('sleep_minute').where({...identity,ts:_.gt(after).and(_.lte(end))}).orderBy('ts','asc').limit(500).get()
        rows.push(...res.data);if(res.data.length<500)break;after=res.data[res.data.length-1].ts
      }
      const map=new Map()
      for(const d of rows){const p=map.get(d.ts);if(!p||(d.stageSource==='history'&&p.stageSource!=='history')||(d.stageSource===p.stageSource&&d.updatedAt>p.updatedAt))map.set(d.ts,d)}
      return {code:0,data:[...map.values()].sort((a,b)=>a.ts-b.ts)}
    }
    return {code:400,msg:'unknown action',data:[]}
  }catch(e){return {code:500,msg:e.message,data:[]}}
}

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, {})